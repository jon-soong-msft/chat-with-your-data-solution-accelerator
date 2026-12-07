<#
.SYNOPSIS
    azd postprovision hook: roll out the app, run post-deployment setup, and
    publish the Microsoft 365 agent to Teams.
.DESCRIPTION
    Runs after every `azd provision` / `azd up`, using the azd environment's
    values (exported to this process by azd):

      1. configure_easy_auth.ps1   - unless AZURE_ENABLE_EASY_AUTH is false:
         create (or reuse) a Microsoft Entra ID app registration, wire it
         to the frontend Container App for interactive sign-in, and set up
         the Admin app role the admin pages require (the signed-in user
         becomes the first admin). Runs first so new images never go live
         on a frontend without sign-in.
      2. acr_build_push_update.ps1 - build the images in ACR for the persona
         package named by CWYD_PERSONA (default "default") and roll out new
         Container App revisions.
      3. post_deployment_setup.ps1 - idempotent data-plane setup (search index,
         knowledge base, pgvector).
      4. m365_agent.publish        - only when ENABLE_M365_AGENT is true: build
         the Teams app package, publish it to the tenant's Teams org catalog and
         install it for the signed-in admin (interactive sign-in; the account is
         remembered for later runs).

    az commands target AZURE_SUBSCRIPTION_ID; the operator's az default
    subscription is restored afterwards.

    Opt-outs (azd env set <NAME> true|false):
      CWYD_SKIP_POSTPROVISION=true  skip every step (infra-only iterations)
      ENABLE_EASY_AUTH=false        skip step 1 (also disables it if already on)
      M365_AGENT_AUTO_PUBLISH=false skip step 4
    Step 4 is also skipped in CI (CI / TF_BUILD / GITHUB_ACTIONS set), because
    it needs an interactive admin sign-in.
#>

$ErrorActionPreference = "Stop"

function Test-Flag([string]$Value) {
    return [bool]$Value -and ($Value.Trim().ToLower() -in @("1", "true", "yes"))
}

function Invoke-Step([string]$Title, [scriptblock]$Command) {
    Write-Host ""
    Write-Host "=== postprovision: $Title ===" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "postprovision step '$Title' failed with exit code $LASTEXITCODE."
    }
}

if (Test-Flag $env:CWYD_SKIP_POSTPROVISION) {
    Write-Host "CWYD_SKIP_POSTPROVISION is set; skipping post-provision steps."
    exit 0
}

$ResourceGroup = $env:AZURE_RESOURCE_GROUP
if (-not $ResourceGroup) {
    throw "AZURE_RESOURCE_GROUP is not set; run this hook through azd."
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..\..")).Path
$Shell = (Get-Process -Id $PID).Path
Set-Location $RepoRoot

$TargetSubscription = $env:AZURE_SUBSCRIPTION_ID
$OriginalSubscription = (az account show --query id -o tsv 2>$null)
$Switched = $false
if ($TargetSubscription -and $OriginalSubscription -and $OriginalSubscription -ne $TargetSubscription) {
    az account set --subscription $TargetSubscription
    if ($LASTEXITCODE -ne 0) { throw "Could not select subscription $TargetSubscription in az." }
    $Switched = $true
}

try {
    Invoke-Step "configure Easy Auth" {
        & $Shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "configure_easy_auth.ps1") -ResourceGroupName $ResourceGroup
    }
    Invoke-Step "build images and roll out revisions" {
        & $Shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "acr_build_push_update.ps1") -ResourceGroupName $ResourceGroup
    }
    Invoke-Step "post-deployment setup" {
        & $Shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "post_deployment_setup.ps1") -ResourceGroupName $ResourceGroup
    }

    $InCi = $env:CI -or $env:TF_BUILD -or $env:GITHUB_ACTIONS
    $PublishDisabled = $env:M365_AGENT_AUTO_PUBLISH -and -not (Test-Flag $env:M365_AGENT_AUTO_PUBLISH)
    if (-not (Test-Flag $env:ENABLE_M365_AGENT) -or -not $env:AZURE_M365_AGENT_BOT_APP_ID) {
        Write-Host ""
        Write-Host "Microsoft 365 agent not enabled; skipping Teams publish."
    } elseif ($PublishDisabled) {
        Write-Host ""
        Write-Host "M365_AGENT_AUTO_PUBLISH=false; skipping Teams publish (see docs/m365_copilot_agent.md for the manual upload)."
    } elseif ($InCi) {
        Write-Host ""
        Write-Host "CI detected; skipping Teams publish (it needs an interactive admin sign-in)." -ForegroundColor Yellow
    } else {
        $env:PYTHONPATH = Join-Path $RepoRoot "src"
        Invoke-Step "publish the Microsoft 365 agent to Teams" {
            if ($env:CWYD_PYTHON) {
                & $env:CWYD_PYTHON -m m365_agent.publish
            } elseif (Get-Command uv -ErrorAction SilentlyContinue) {
                uv run --no-dev python -m m365_agent.publish
            } elseif (Get-Command python3 -ErrorAction SilentlyContinue) {
                python3 -m m365_agent.publish
            } else {
                python -m m365_agent.publish
            }
        }
    }
} finally {
    if ($Switched) {
        az account set --subscription $OriginalSubscription
    }
}
