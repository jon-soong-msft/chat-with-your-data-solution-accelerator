#!/usr/bin/env bash
# azd postprovision hook: roll out the app, run post-deployment setup, and
# publish the Microsoft 365 agent to Teams. Bash twin of azd_postprovision.ps1;
# see that file for the full description.
#
#   1. configure_easy_auth.sh   - unless AZURE_ENABLE_EASY_AUTH is false: wire
#                                 Microsoft Entra ID sign-in to the frontend
#                                 Container App and set up the Admin app role
#                                 (the signed-in user becomes the first admin).
#                                 Runs first so new images never go live on a
#                                 frontend without sign-in.
#   2. acr_build_push_update.sh - build images in ACR, roll out new revisions.
#   3. post_deployment_setup.sh - idempotent data-plane setup.
#   4. m365_agent.publish       - only when ENABLE_M365_AGENT is true.
#
# Opt-outs (azd env set <NAME> true|false):
#   CWYD_SKIP_POSTPROVISION=true  skip every step
#   ENABLE_EASY_AUTH=false        skip step 1 (also disables it if already on)
#   M365_AGENT_AUTO_PUBLISH=false skip step 4 (also skipped in CI)
set -euo pipefail

is_true() {
  case "$(printf '%s' "${1:-}" | tr '[:upper:]' '[:lower:]')" in
    1|true|yes) return 0 ;;
    *) return 1 ;;
  esac
}

step() {
  printf '\n=== postprovision: %s ===\n' "$1"
}

if is_true "${CWYD_SKIP_POSTPROVISION:-}"; then
  echo "CWYD_SKIP_POSTPROVISION is set; skipping post-provision steps."
  exit 0
fi

: "${AZURE_RESOURCE_GROUP:?AZURE_RESOURCE_GROUP is not set; run this hook through azd.}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
cd "$REPO_ROOT"

ORIGINAL_SUBSCRIPTION="$(az account show --query id -o tsv 2>/dev/null || true)"
TARGET_SUBSCRIPTION="${AZURE_SUBSCRIPTION_ID:-}"
restore_subscription() {
  if [ -n "$TARGET_SUBSCRIPTION" ] && [ -n "$ORIGINAL_SUBSCRIPTION" ] \
    && [ "$ORIGINAL_SUBSCRIPTION" != "$TARGET_SUBSCRIPTION" ]; then
    az account set --subscription "$ORIGINAL_SUBSCRIPTION" || true
  fi
}
trap restore_subscription EXIT
if [ -n "$TARGET_SUBSCRIPTION" ] && [ -n "$ORIGINAL_SUBSCRIPTION" ] \
  && [ "$ORIGINAL_SUBSCRIPTION" != "$TARGET_SUBSCRIPTION" ]; then
  az account set --subscription "$TARGET_SUBSCRIPTION"
fi

step "configure Easy Auth"
bash "$SCRIPT_DIR/configure_easy_auth.sh" "$AZURE_RESOURCE_GROUP"

step "build images and roll out revisions"
bash "$SCRIPT_DIR/acr_build_push_update.sh" -g "$AZURE_RESOURCE_GROUP"

step "post-deployment setup"
bash "$SCRIPT_DIR/post_deployment_setup.sh" "$AZURE_RESOURCE_GROUP"

if ! is_true "${ENABLE_M365_AGENT:-}" || [ -z "${AZURE_M365_AGENT_BOT_APP_ID:-}" ]; then
  printf '\nMicrosoft 365 agent not enabled; skipping Teams publish.\n'
elif [ -n "${M365_AGENT_AUTO_PUBLISH:-}" ] && ! is_true "$M365_AGENT_AUTO_PUBLISH"; then
  printf '\nM365_AGENT_AUTO_PUBLISH=false; skipping Teams publish (see docs/m365_copilot_agent.md for the manual upload).\n'
elif [ -n "${CI:-}${TF_BUILD:-}${GITHUB_ACTIONS:-}" ]; then
  printf '\nCI detected; skipping Teams publish (it needs an interactive admin sign-in).\n'
else
  step "publish the Microsoft 365 agent to Teams"
  export PYTHONPATH="$REPO_ROOT/src"
  if [ -n "${CWYD_PYTHON:-}" ]; then
    "$CWYD_PYTHON" -m m365_agent.publish
  elif command -v uv >/dev/null 2>&1; then
    uv run --no-dev python -m m365_agent.publish
  else
    python3 -m m365_agent.publish
  fi
fi
