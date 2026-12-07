#Requires -Version 5.1
<#
.SYNOPSIS
    Configure Microsoft Entra ID sign-in (Container Apps built-in / Easy
    Auth) and the Admin app role for the frontend Container App.
.DESCRIPTION
    Idempotent: reuses the Microsoft Entra ID app registration already wired
    to the frontend Container App (ca-frontend-<suffix>, the public web UI),
    or the one saved in AZURE_EASY_AUTH_CLIENT_ID (for example after the
    frontend Container App was recreated), or finds or creates a
    single-tenant one (display name "cwyd-easyauth-<suffix>"), and wires it
    for interactive sign-in:
    unauthenticated browser requests are redirected to the Microsoft login
    page (RedirectToLoginPage). Anyone in the tenant can sign in and chat.
    The registration's client ID is saved back to AZURE_EASY_AUTH_CLIENT_ID.

    When AZURE_APP_GATEWAY_ENABLED is true, the frontend sits behind the
    Application Gateway, so Easy Auth builds its redirect URLs from the
    X-Original-Host and X-Forwarded-Proto headers the gateway adds, and the
    redirect URI registered is the gateway URL (AZURE_FRONTEND_URL).

    It also makes sure the registration defines the "Admin" app role, which
    the backend requires for every /api/admin route (document ingestion and
    deletion, configuration), and assigns it to the user running azd so the
    deployment starts with one admin. That assignment needs the Application
    Administrator, Cloud Application Administrator or Global Administrator
    role (or ownership of the enterprise app); without one, a warning says
    so. Assign more admins in Microsoft Entra ID; see "Admin role" in
    docs/authentication_setup.md.

    Last, it sets EASY_AUTH_ENABLED on the frontend Container App to match
    whether Easy Auth is actually on. The frontend proxy forwards the
    x-ms-client-principal* identity headers to the backend only while that
    flag is true, because only Easy Auth discards forged copies of them. It
    sets AZURE_REQUIRE_ADMIN_AUTH on the backend Container App
    (AZURE_BACKEND_APP_NAME) to the same value, so the backend API requires a
    signed-in identity exactly while sign-in is on.

    The backend Container App needs no sign-in of its own: its ingress is
    internal-only and the frontend reverse-proxies /api/* to it, so the
    frontend's sign-in covers both (see docs/authentication_setup.md).

    A client secret is required because Easy Auth performs the OAuth code
    exchange. Entra secrets cannot be read back once created, so a new one
    is minted only when this app registration is first wired to the
    frontend Container App, or when the Container App has lost its copy.

    When AZURE_ENABLE_EASY_AUTH is false, Easy Auth is disabled instead.
    Failures while talking to Microsoft Graph (for example, a tenant policy
    that blocks self-service app registration) are reported as warnings
    rather than hard failures, so `azd up` still completes -- operators can
    fall back to the manual steps in docs/authentication_setup.md or
    docs/create_new_app_registration.md.
.PARAMETER ResourceGroupName
    The name of the Azure resource group containing the deployed Container
    Apps.
.EXAMPLE
    .\configure_easy_auth.ps1 -ResourceGroupName "my-rg"
#>

param(
    [Parameter(Mandatory = $true)]
    [string]$ResourceGroupName
)

$ErrorActionPreference = "Stop"

# Entra app role the backend requires for /api/admin. The id is fixed so every
# run (and every deployment) defines the same role.
$AdminRoleValue = "Admin"
$AdminRoleId = "91d15b4e-848d-44f3-9e24-27fff5d80036"
$AdminRoleDescription = "Can use the admin console: ingest and delete documents and change the assistant configuration."

# Keep a space in every --query that uses (), | or &&: PowerShell then quotes
# it, and az.cmd on Windows mangles those characters in unquoted arguments.

function Test-Flag([string]$Value) {
    return [bool]$Value -and ($Value.Trim().ToLower() -in @("1", "true", "yes"))
}

function Disable-ContainerAppAuth([string]$AppName) {
    if (-not $AppName) { return }
    az containerapp auth update --name $AppName --resource-group $ResourceGroupName --enabled false --yes 2>$null | Out-Null
}

function New-JsonFile($Value) {
    $Path = [System.IO.Path]::GetTempFileName()
    ConvertTo-Json -InputObject $Value -Depth 5 -Compress | Set-Content -Path $Path -Encoding utf8
    return $Path
}

function Save-EasyAuthClientId([string]$AppId) {
    # Remember the registration in the azd environment, so a recreated frontend
    # Container App is wired to the same one and keeps its Admin role holders.
    if (-not $AppId -or $env:AZURE_EASY_AUTH_CLIENT_ID -eq $AppId -or -not $env:AZURE_ENV_NAME) { return }
    try {
        $global:LASTEXITCODE = 0
        azd env set AZURE_EASY_AUTH_CLIENT_ID $AppId --environment $env:AZURE_ENV_NAME 2>$null | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "azd env set exited with code $LASTEXITCODE" }
        Write-Host "Saved AZURE_EASY_AUTH_CLIENT_ID=$AppId in the azd environment."
    } catch {
        Write-Warning "Could not save AZURE_EASY_AUTH_CLIENT_ID ($_). Run 'azd env set AZURE_EASY_AUTH_CLIENT_ID $AppId' so a recreated frontend reuses this app registration."
    }
}

function Set-ContainerAppEnvFlag([string]$AppName, [string]$Name, [string]$Desired) {
    if (-not $AppName) { return }
    try {
        $Current = az containerapp show --name $AppName --resource-group $ResourceGroupName `
            --query "properties.template.containers[0].env[?name=='$Name'].value | [0]" -o tsv 2>$null
        if ($Current -eq $Desired) { return }
        az containerapp update --name $AppName --resource-group $ResourceGroupName `
            --set-env-vars "$Name=$Desired" --output none
        if ($LASTEXITCODE -ne 0) { throw "az containerapp update failed." }
        Write-Host "Set $Name=$Desired on $AppName."
    } catch {
        Write-Warning "Could not set $Name on ${AppName}: $_"
        Write-Warning "Set it by hand to 'true' only while Easy Auth is on; see docs/authentication_setup.md."
    }
}

function Sync-EasyAuthFlag([string]$FrontendApp, [string]$BackendApp) {
    # The frontend proxy forwards identity headers only while EASY_AUTH_ENABLED
    # is true, and the backend API requires a signed-in identity only while
    # AZURE_REQUIRE_ADMIN_AUTH is true, so keep both in step with whether Easy
    # Auth is really on.
    if (-not $FrontendApp) { return }
    try {
        $Enabled = az containerapp auth show --name $FrontendApp --resource-group $ResourceGroupName `
            --query "platform.enabled" -o tsv 2>$null
    } catch {
        Write-Warning "Could not read the Easy Auth setting of ${FrontendApp}: $_"
        return
    }
    $Desired = if ($Enabled -eq "true") { "true" } else { "false" }
    Set-ContainerAppEnvFlag $FrontendApp "EASY_AUTH_ENABLED" $Desired
    Set-ContainerAppEnvFlag $BackendApp "AZURE_REQUIRE_ADMIN_AUTH" $Desired
}

function Grant-AdminAppRole([string]$AppId) {
    # 1. The Admin app role on the registration; existing roles are kept.
    $RoleId = az ad app show --id $AppId --query "appRoles[?value=='$AdminRoleValue'].id | [0]" -o tsv
    if ($LASTEXITCODE -ne 0) { throw "az ad app show failed." }
    if (-not $RoleId) {
        $Existing = (az ad app show --id $AppId -o json `
                --query "appRoles[].{allowedMemberTypes: allowedMemberTypes, description: description, displayName: displayName, id: id, isEnabled: isEnabled, value: value}") -join "`n" |
            ConvertFrom-Json
        if ($LASTEXITCODE -ne 0) { throw "az ad app show failed." }
        $Roles = @(@($Existing) | Where-Object { $null -ne $_ })
        $Roles += [pscustomobject]@{
            allowedMemberTypes = @("User")
            description        = $AdminRoleDescription
            displayName        = $AdminRoleValue
            id                 = $AdminRoleId
            isEnabled          = $true
            value              = $AdminRoleValue
        }
        $RolesFile = New-JsonFile $Roles
        try {
            az ad app update --id $AppId --app-roles "@$RolesFile" | Out-Null
            if ($LASTEXITCODE -ne 0) { throw "az ad app update --app-roles failed." }
        } finally {
            Remove-Item $RolesFile -ErrorAction SilentlyContinue
        }
        $RoleId = $AdminRoleId
        Write-Host "Added the $AdminRoleValue app role to the app registration."
    }

    # 2. The service principal (enterprise app) that role assignments attach to.
    $SpId = az ad sp show --id $AppId --query id -o tsv 2>$null
    if (-not $SpId) {
        $SpId = az ad sp create --id $AppId --query id -o tsv
        if ($LASTEXITCODE -ne 0 -or -not $SpId) { throw "az ad sp create failed." }
    }

    # 3. The user running azd becomes the first admin.
    $UserId = az ad signed-in-user show --query id -o tsv 2>$null
    if (-not $UserId) {
        Write-Warning "azd is not signed in as a user, so nobody was given the $AdminRoleValue role. Assign it in Microsoft Entra ID; see docs/authentication_setup.md."
        return
    }
    $AssignmentsUrl = "https://graph.microsoft.com/v1.0/servicePrincipals/$SpId/appRoleAssignedTo"
    $Assigned = az rest --method get --url "${AssignmentsUrl}?`$top=999" `
        --query "value[?principalId=='$UserId' && appRoleId=='$RoleId'] | length(@)" -o tsv
    if ($LASTEXITCODE -ne 0) { throw "Could not list the role assignments of the app." }
    if ($Assigned -ne "0") {
        Write-Host "The signed-in user already holds the $AdminRoleValue role."
        return
    }
    $AssignmentFile = New-JsonFile ([pscustomobject]@{ principalId = $UserId; resourceId = $SpId; appRoleId = $RoleId })
    try {
        # A role or service principal created moments ago can take a little
        # while to become assignable; a permissions error will not go away.
        for ($Attempt = 1; $Attempt -le 6; $Attempt++) {
            $Output = az rest --method post --url $AssignmentsUrl --body "@$AssignmentFile" --output none 2>&1
            if ($LASTEXITCODE -eq 0) {
                Write-Host "Assigned the $AdminRoleValue role to the signed-in user."
                return
            }
            if ("$Output" -match "Authorization_RequestDenied") {
                throw "the signed-in account isn't allowed to assign app roles. That needs the Application Administrator, Cloud Application Administrator or Global Administrator role, or ownership of the enterprise app"
            }
            Start-Sleep -Seconds 10
        }
        throw "Could not assign the $AdminRoleValue role to the signed-in user: $Output"
    } finally {
        Remove-Item $AssignmentFile -ErrorAction SilentlyContinue
    }
}

$FrontendAppName = $env:AZURE_FRONTEND_APP_NAME
$BackendAppName = $env:AZURE_BACKEND_APP_NAME

if (-not (Test-Flag $env:AZURE_ENABLE_EASY_AUTH)) {
    Write-Host ""
    Write-Host "AZURE_ENABLE_EASY_AUTH is false; ensuring Easy Auth is disabled."
    Disable-ContainerAppAuth $FrontendAppName
    Sync-EasyAuthFlag $FrontendAppName $BackendAppName
    exit 0
}

$FrontendUrl = $env:AZURE_FRONTEND_URL
$SolutionSuffix = $env:AZURE_SOLUTION_SUFFIX
$TenantId = $env:AZURE_TENANT_ID

if (-not $FrontendAppName -or -not $FrontendUrl -or -not $TenantId) {
    throw "AZURE_FRONTEND_APP_NAME / AZURE_FRONTEND_URL / AZURE_TENANT_ID are not set; run this hook through azd."
}

Write-Host ""
Write-Host "=== postprovision: configure Easy Auth ===" -ForegroundColor Cyan

$AppId = $null
try {
    $DisplayName = "cwyd-easyauth-$SolutionSuffix"
    $RedirectUri = "$($FrontendUrl.TrimEnd('/'))/.auth/login/aad/callback"
    $Issuer = "https://login.microsoftonline.com/$TenantId/v2.0"

    # Prefer the registration already wired to the frontend (for example one
    # set up by hand in the portal), so its users and role assignments stay.
    $WiredClientId = az containerapp auth microsoft show --name $FrontendAppName --resource-group $ResourceGroupName `
        --query "registration.clientId" -o tsv 2>$null
    if ($WiredClientId) {
        $AppId = az ad app show --id $WiredClientId --query appId -o tsv 2>$null
    }
    if (-not $AppId -and $env:AZURE_EASY_AUTH_CLIENT_ID) {
        # The registration this environment used before, for example when the
        # frontend Container App has been recreated.
        $AppId = az ad app show --id $env:AZURE_EASY_AUTH_CLIENT_ID --query appId -o tsv 2>$null
    }
    if (-not $AppId) {
        $AppId = az ad app list --display-name $DisplayName --query "[0].appId" -o tsv
        if ($LASTEXITCODE -ne 0) { throw "az ad app list failed." }
    }

    if ($AppId) {
        # Keep any redirect URIs already registered (another host name, local dev).
        $RedirectUris = @(az ad app show --id $AppId --query "web.redirectUris" -o tsv | Where-Object { $_ })
        if ($RedirectUris -notcontains $RedirectUri) { $RedirectUris += $RedirectUri }
        az ad app update --id $AppId --web-redirect-uris $RedirectUris --enable-id-token-issuance true | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "az ad app update failed." }
    } else {
        $AppId = az ad app create --display-name $DisplayName --sign-in-audience AzureADMyOrg `
            --web-redirect-uris $RedirectUri --enable-id-token-issuance true --query appId -o tsv
        if ($LASTEXITCODE -ne 0) { throw "az ad app create failed." }
    }

    # Mint a client secret only when this registration is first wired to the
    # frontend or the frontend lost its copy -- Entra secrets cannot be read
    # back, so minting on every run would orphan a live secret.
    $SecretName = az containerapp auth show --name $FrontendAppName --resource-group $ResourceGroupName `
        --query "identityProviders.azureActiveDirectory.registration.clientSecretSettingName" -o tsv 2>$null
    $HasSecret = $false
    if ($SecretName) {
        $HasSecret = (az containerapp secret list --name $FrontendAppName --resource-group $ResourceGroupName `
                --query "[?name=='$SecretName'] | length(@)" -o tsv 2>$null) -eq "1"
    }
    if ($WiredClientId -ne $AppId -or -not $HasSecret) {
        $ClientSecret = az ad app credential reset --id $AppId --append `
            --display-name "cwyd-containerapp-$SolutionSuffix" --years 1 --query password -o tsv
        if ($LASTEXITCODE -ne 0) { throw "az ad app credential reset failed." }
        az containerapp auth microsoft update --name $FrontendAppName --resource-group $ResourceGroupName `
            --client-id $AppId --client-secret $ClientSecret --issuer $Issuer --yes | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Failed to configure the frontend Microsoft identity provider." }
    }
    # Behind the Application Gateway, sign-in redirects must use the host and
    # scheme the browser used, which the gateway forwards in these headers.
    $ProxyArgs = @("--proxy-convention", "NoProxy")
    if (Test-Flag $env:AZURE_APP_GATEWAY_ENABLED) {
        $ProxyArgs = @("--proxy-convention", "Custom", "--proxy-custom-host-header", "X-Original-Host",
            "--proxy-custom-proto-header", "X-Forwarded-Proto")
    }
    az containerapp auth update --name $FrontendAppName --resource-group $ResourceGroupName `
        --enabled true --unauthenticated-client-action RedirectToLoginPage --token-store false @ProxyArgs --yes | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Failed to enable frontend Easy Auth." }

    Write-Host "Easy Auth configured: client ID $AppId on $FrontendAppName." -ForegroundColor Green
    Save-EasyAuthClientId $AppId
} catch {
    Write-Warning "Could not configure Easy Auth automatically: $_"
    Write-Warning "Set 'azd env set ENABLE_EASY_AUTH false' to silence this, or follow docs/create_new_app_registration.md and docs/authentication_setup.md to configure it by hand."
}

if ($AppId) {
    try {
        Grant-AdminAppRole $AppId
    } catch {
        Write-Warning "Could not set up the $AdminRoleValue app role automatically: $_"
        Write-Warning "The admin pages stay closed until someone holds that role; see 'Admin role' in docs/authentication_setup.md to set it up by hand."
    }
}

Sync-EasyAuthFlag $FrontendAppName $BackendAppName
