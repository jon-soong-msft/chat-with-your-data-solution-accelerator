<#
.SYNOPSIS
    azd preprovision hook: deployment notice, persona settings and the
    Application Gateway certificate.
.DESCRIPTION
    Runs before every `azd provision` / `azd up`:

      1. Prints where to report deployment problems.
      2. Runs apply_persona.py, which writes the deployment settings the
         selected persona package owns (personas/<CWYD_PERSONA>/persona.json,
         `deployment.env`) into the azd environment, and exports them to this
         process for the steps below.
      3. When ENABLE_APP_GATEWAY is true, runs
         ensure_app_gateway_certificate.ps1, which saves the gateway's hostname
         and listener certificate to the azd environment (generating a
         self-signed certificate unless you supply your own).

    The gateway is deployed only by the avm / avm-waf flavors with private
    networking (DEPLOYMENT_FLAVOR and ENABLE_PRIVATE_NETWORKING keep their
    template defaults when unset); otherwise step 3 is skipped with a warning.
#>

$ErrorActionPreference = "Stop"

function Test-Flag([string]$Value) {
    return [bool]$Value -and ($Value.Trim().ToLower() -in @("1", "true", "yes"))
}

Write-Host ""
Write-Host "  ---------------------------------------------------------------------------------------------------" -ForegroundColor Yellow
Write-Host "  Note: If deployment fails or you encounter an issue, please open an issue with the deployment logs." -ForegroundColor Yellow
Write-Host "  https://github.com/jon-soong-msft/chat-with-your-data-solution-accelerator/issues" -ForegroundColor Cyan
Write-Host "  ---------------------------------------------------------------------------------------------------" -ForegroundColor Yellow
Write-Host ""

# Persona-owned deployment settings (personas/README.md). Progress goes to
# stderr; stdout carries the settings as JSON for the steps below.
$ApplyPersona = Join-Path $PSScriptRoot "apply_persona.py"
$PersonaJson = if ($env:CWYD_PYTHON) {
    & $env:CWYD_PYTHON $ApplyPersona --emit json
} elseif (Get-Command uv -ErrorAction SilentlyContinue) {
    uv run --no-project python $ApplyPersona --emit json
} elseif (Get-Command python3 -ErrorAction SilentlyContinue) {
    python3 $ApplyPersona --emit json
} else {
    python $ApplyPersona --emit json
}
if ($LASTEXITCODE -ne 0) {
    throw "Applying the persona package's deployment settings failed (see the message above)."
}
$PersonaSettings = ($PersonaJson | Out-String) | ConvertFrom-Json
foreach ($Setting in $PersonaSettings.PSObject.Properties) {
    Set-Item -Path "env:$($Setting.Name)" -Value $Setting.Value
}

if (-not (Test-Flag $env:ENABLE_APP_GATEWAY)) {
    exit 0
}

$flavor = if ($env:DEPLOYMENT_FLAVOR) { $env:DEPLOYMENT_FLAVOR.Trim().ToLower() } else { "avm-waf" }
$privateNetworking = (-not $env:ENABLE_PRIVATE_NETWORKING) -or (Test-Flag $env:ENABLE_PRIVATE_NETWORKING)
if ($flavor -notin @("avm", "avm-waf") -or -not $privateNetworking) {
    Write-Warning ("ENABLE_APP_GATEWAY is true, but the Application Gateway is only deployed with DEPLOYMENT_FLAVOR " +
        "avm or avm-waf and ENABLE_PRIVATE_NETWORKING=true. It will not be deployed.")
    exit 0
}

& (Join-Path $PSScriptRoot "ensure_app_gateway_certificate.ps1")
