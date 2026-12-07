#Requires -Version 7.0
<#
.SYNOPSIS
    Make sure the Application Gateway hostname and listener certificate are in
    the azd environment before provisioning.
.DESCRIPTION
    Called by the azd preprovision hook (azd_preprovision.ps1) when
    ENABLE_APP_GATEWAY is true. Idempotent; values are saved with
    `azd env set` so main.parameters.json can pass them to Bicep.

    Hostname
      APP_GATEWAY_HOSTNAME   your own domain, CNAMEd to the gateway's FQDN.
      Otherwise              <APP_GATEWAY_DNS_LABEL>.<AZURE_LOCATION>.cloudapp.azure.com.
                             The label is derived once (AZURE_SOLUTION_SUFFIX,
                             else AZURE_ENV_NAME plus a random suffix) and saved.

    Certificate (saved as APP_GATEWAY_CERT_PFX_BASE64 + APP_GATEWAY_CERT_PASSWORD)
      APP_GATEWAY_CERT_PFX_PATH set    that PFX (with APP_GATEWAY_CERT_PASSWORD)
                                       is loaded and saved. Use a publicly
                                       trusted certificate for production: the
                                       Microsoft 365 agent only works with one.
      Your own PFX already saved       left as is (APP_GATEWAY_CERT_SELF_SIGNED
                                       is not true); warns when it expires soon.
      Otherwise                        a self-signed certificate for the
                                       hostname is generated, and regenerated
                                       when the hostname changes or it expires
                                       within 30 days.

    Secrets are never printed.
#>

$ErrorActionPreference = "Stop"

$RenewWithinDays = 30
$SelfSignedValidityDays = 365
$PasswordAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"

function Test-Flag([string]$Value) {
    return [bool]$Value -and ($Value.Trim().ToLower() -in @("1", "true", "yes"))
}

function Set-AzdValue([string]$Name, [string]$Value) {
    $arguments = @("env", "set", $Name, $Value)
    if ($env:AZURE_ENV_NAME) {
        $arguments += @("--environment", $env:AZURE_ENV_NAME)
    }
    $global:LASTEXITCODE = 0
    azd @arguments | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "azd env set $Name failed (exit code $LASTEXITCODE)."
    }
    Set-Item -Path "env:$Name" -Value $Value
}

function New-Secret([int]$Length) {
    $chars = for ($i = 0; $i -lt $Length; $i++) {
        $PasswordAlphabet[[System.Security.Cryptography.RandomNumberGenerator]::GetInt32($PasswordAlphabet.Length)]
    }
    return -join $chars
}

function Get-DnsLabel {
    if ($env:APP_GATEWAY_DNS_LABEL) {
        $label = $env:APP_GATEWAY_DNS_LABEL.Trim().ToLower()
    } else {
        if ($env:AZURE_SOLUTION_SUFFIX) {
            $label = $env:AZURE_SOLUTION_SUFFIX.ToLower() -replace "[^a-z0-9-]", ""
        } else {
            $base = ([string]$env:AZURE_ENV_NAME).ToLower() -replace "[^a-z0-9]", ""
            if (-not $base) { $base = "cwyd" }
            $suffix = (New-Secret 5).ToLower() -replace "[^a-z0-9]", "x"
            $label = "$base$suffix"
        }
        if ($label -notmatch "^[a-z]") { $label = "cwyd$label" }
        $label = $label.Substring(0, [Math]::Min(63, $label.Length)).TrimEnd("-")
        Set-AzdValue "APP_GATEWAY_DNS_LABEL" $label
        Write-Host "  Saved APP_GATEWAY_DNS_LABEL=$label"
    }
    if ($label -notmatch "^[a-z][a-z0-9-]{1,61}[a-z0-9]$") {
        throw "APP_GATEWAY_DNS_LABEL '$label' is not a valid DNS label (3-63 lowercase letters, digits or hyphens, starting with a letter)."
    }
    return $label
}

function Get-PublicHostName {
    if ($env:APP_GATEWAY_HOSTNAME) {
        return $env:APP_GATEWAY_HOSTNAME.Trim().ToLower().TrimEnd(".")
    }
    if (-not $env:AZURE_LOCATION) {
        throw "AZURE_LOCATION is not set. Run 'azd env set AZURE_LOCATION <region>' (the region of the non-AI resources) and try again."
    }
    $label = Get-DnsLabel
    return "$label.$($env:AZURE_LOCATION.Trim().ToLower()).cloudapp.azure.com"
}

function Import-Pfx([byte[]]$Bytes, [string]$Password) {
    # Ephemeral keys keep the private key out of the user's key store; macOS
    # does not support them, so fall back to the default there.
    $flags = [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::EphemeralKeySet
    if ($IsMacOS) {
        $flags = [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::DefaultKeySet
    }
    $loader = "System.Security.Cryptography.X509Certificates.X509CertificateLoader" -as [type]
    if ($loader) {
        return $loader::LoadPkcs12($Bytes, $Password, $flags, $null)
    }
    return [System.Security.Cryptography.X509Certificates.X509Certificate2]::new($Bytes, $Password, $flags)
}

function Get-DnsNames($Certificate) {
    $names = @()
    foreach ($extension in $Certificate.Extensions) {
        if ($extension.Oid.Value -eq "2.5.29.17") {
            $san = [System.Security.Cryptography.X509Certificates.X509SubjectAlternativeNameExtension]::new(
                $extension.RawData, $extension.Critical)
            $names += @($san.EnumerateDnsNames())
        }
    }
    if (-not $names) {
        $names += $Certificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::DnsName, $false)
    }
    return @($names | Where-Object { $_ } | ForEach-Object { $_.ToLower() })
}

function Test-CoversHostName($Certificate, [string]$HostName) {
    foreach ($dns in (Get-DnsNames $Certificate)) {
        if ($dns -eq $HostName) { return $true }
        if ($dns.StartsWith("*.") -and $HostName.Substring($HostName.IndexOf(".") + 1) -eq $dns.Substring(2)) {
            return $true
        }
    }
    return $false
}

function New-SelfSignedPfx([string]$HostName, [string]$Password) {
    $rsa = [System.Security.Cryptography.RSA]::Create(2048)
    try {
        $request = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new(
            "CN=$HostName",
            $rsa,
            [System.Security.Cryptography.HashAlgorithmName]::SHA256,
            [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
        $san = [System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
        $san.AddDnsName($HostName)
        $request.CertificateExtensions.Add($san.Build())
        $request.CertificateExtensions.Add(
            [System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false, $false, 0, $true))
        $request.CertificateExtensions.Add(
            [System.Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new(
                [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]"DigitalSignature, KeyEncipherment", $true))
        $serverAuth = [System.Security.Cryptography.OidCollection]::new()
        [void]$serverAuth.Add([System.Security.Cryptography.Oid]::new("1.3.6.1.5.5.7.3.1"))
        $request.CertificateExtensions.Add(
            [System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($serverAuth, $false))

        $notBefore = [DateTimeOffset]::UtcNow.AddMinutes(-10)
        $certificate = $request.CreateSelfSigned($notBefore, $notBefore.AddDays($SelfSignedValidityDays))
        try {
            # TripleDES/SHA1 PKCS#12 encryption is the most widely accepted
            # format for Application Gateway listener certificates.
            $pbe = "System.Security.Cryptography.X509Certificates.Pkcs12ExportPbeParameters" -as [type]
            if ($pbe) {
                $bytes = $certificate.ExportPkcs12($pbe::Pkcs12TripleDesSha1, $Password)
            } else {
                $bytes = $certificate.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Pkcs12, $Password)
            }
            return [Convert]::ToBase64String($bytes)
        } finally {
            $certificate.Dispose()
        }
    } finally {
        $rsa.Dispose()
    }
}

Write-Host ""
Write-Host "=== preprovision: Application Gateway certificate ===" -ForegroundColor Cyan

$HostName = Get-PublicHostName
Write-Host "  Public hostname: $HostName"

if ($env:APP_GATEWAY_CERT_PFX_PATH) {
    $path = $env:APP_GATEWAY_CERT_PFX_PATH
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "APP_GATEWAY_CERT_PFX_PATH '$path' does not exist."
    }
    if (-not $env:APP_GATEWAY_CERT_PASSWORD) {
        throw "APP_GATEWAY_CERT_PFX_PATH is set but APP_GATEWAY_CERT_PASSWORD is empty. Run 'azd env set APP_GATEWAY_CERT_PASSWORD <pfx password>'."
    }
    $bytes = [System.IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $path).Path)
    try {
        $certificate = Import-Pfx $bytes $env:APP_GATEWAY_CERT_PASSWORD
    } catch {
        throw "Could not open the PFX at '$path' with APP_GATEWAY_CERT_PASSWORD: $($_.Exception.Message)"
    }
    try {
        if (-not $certificate.HasPrivateKey) { throw "The PFX at '$path' has no private key." }
        if ($certificate.NotAfter -lt (Get-Date)) { throw "The certificate at '$path' expired on $($certificate.NotAfter.ToString('u'))." }
        if (-not (Test-CoversHostName $certificate $HostName)) {
            Write-Warning "The certificate at '$path' does not list $HostName; browsers will show a name mismatch."
        }
        $notAfter = $certificate.NotAfter
    } finally {
        $certificate.Dispose()
    }
    Set-AzdValue "APP_GATEWAY_CERT_PFX_BASE64" ([Convert]::ToBase64String($bytes))
    Set-AzdValue "APP_GATEWAY_CERT_SELF_SIGNED" "false"
    Set-AzdValue "APP_GATEWAY_CERT_HOSTNAME" $HostName
    Write-Host "  Using the certificate from APP_GATEWAY_CERT_PFX_PATH (valid until $($notAfter.ToString('yyyy-MM-dd')))." -ForegroundColor Green
    exit 0
}

$isSelfSigned = Test-Flag $env:APP_GATEWAY_CERT_SELF_SIGNED
if ($env:APP_GATEWAY_CERT_PFX_BASE64 -and -not $isSelfSigned) {
    if (-not $env:APP_GATEWAY_CERT_PASSWORD) {
        throw "APP_GATEWAY_CERT_PFX_BASE64 is set but APP_GATEWAY_CERT_PASSWORD is empty."
    }
    $certificate = Import-Pfx ([Convert]::FromBase64String($env:APP_GATEWAY_CERT_PFX_BASE64)) $env:APP_GATEWAY_CERT_PASSWORD
    try {
        if ($certificate.NotAfter -lt (Get-Date).AddDays($RenewWithinDays)) {
            Write-Warning "Your Application Gateway certificate expires on $($certificate.NotAfter.ToString('yyyy-MM-dd')). Renew it and update APP_GATEWAY_CERT_PFX_PATH (or APP_GATEWAY_CERT_PFX_BASE64)."
        }
        if (-not (Test-CoversHostName $certificate $HostName)) {
            Write-Warning "Your Application Gateway certificate does not list $HostName; browsers will show a name mismatch."
        }
    } finally {
        $certificate.Dispose()
    }
    Write-Host "  Keeping the certificate already saved in the environment." -ForegroundColor Green
    exit 0
}

$needsNew = -not ($env:APP_GATEWAY_CERT_PFX_BASE64 -and $env:APP_GATEWAY_CERT_PASSWORD)
if (-not $needsNew -and $env:APP_GATEWAY_CERT_HOSTNAME -ne $HostName) {
    Write-Host "  The hostname changed; generating a new self-signed certificate."
    $needsNew = $true
}
if (-not $needsNew) {
    try {
        $certificate = Import-Pfx ([Convert]::FromBase64String($env:APP_GATEWAY_CERT_PFX_BASE64)) $env:APP_GATEWAY_CERT_PASSWORD
        try {
            if ($certificate.NotAfter -lt (Get-Date).AddDays($RenewWithinDays)) {
                Write-Host "  The self-signed certificate expires on $($certificate.NotAfter.ToString('yyyy-MM-dd')); generating a new one."
                $needsNew = $true
            }
        } finally {
            $certificate.Dispose()
        }
    } catch {
        Write-Warning "The saved self-signed certificate could not be read; generating a new one."
        $needsNew = $true
    }
}

if ($needsNew) {
    $password = New-Secret 32
    $pfx = New-SelfSignedPfx $HostName $password
    Set-AzdValue "APP_GATEWAY_CERT_PASSWORD" $password
    Set-AzdValue "APP_GATEWAY_CERT_PFX_BASE64" $pfx
    Set-AzdValue "APP_GATEWAY_CERT_SELF_SIGNED" "true"
    Set-AzdValue "APP_GATEWAY_CERT_HOSTNAME" $HostName
    Write-Host "  Generated a self-signed certificate for $HostName (valid $SelfSignedValidityDays days)." -ForegroundColor Green
} else {
    Write-Host "  The self-signed certificate for $HostName is still valid." -ForegroundColor Green
}
Write-Warning ("Browsers will warn about the self-signed certificate, and the Microsoft 365 agent stays " +
    "offline until a publicly trusted certificate is configured (see docs/app_gateway_waf.md).")
