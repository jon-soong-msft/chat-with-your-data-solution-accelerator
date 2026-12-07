#!/usr/bin/env bash
# azd preprovision hook: deployment notice, persona settings and the
# Application Gateway certificate. Bash twin of azd_preprovision.ps1; see that
# file for the full description.
#
#   1. Prints where to report deployment problems.
#   2. apply_persona.py writes the deployment settings the selected persona
#      package owns into the azd environment and exports them for step 3.
#   3. When ENABLE_APP_GATEWAY is true (avm / avm-waf flavor with private
#      networking), ensure_app_gateway_certificate.sh saves the gateway's
#      hostname and listener certificate to the azd environment.
set -euo pipefail

is_true() {
  case "$(printf '%s' "${1:-}" | tr '[:upper:]' '[:lower:]')" in
    1|true|yes) return 0 ;;
    *) return 1 ;;
  esac
}

printf '\n'
printf '\033[33m  ---------------------------------------------------------------------------------------------------\033[0m\n'
printf '\033[33m  Note: If deployment fails or you encounter an issue, please open an issue with the deployment logs.\033[0m\n'
printf '\033[36m  https://github.com/jon-soong-msft/chat-with-your-data-solution-accelerator/issues\033[0m\n'
printf '\033[33m  ---------------------------------------------------------------------------------------------------\033[0m\n'
printf '\n'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

run_python() {
  if [ -n "${CWYD_PYTHON:-}" ]; then
    "$CWYD_PYTHON" "$@"
  elif command -v uv >/dev/null 2>&1; then
    uv run --no-project python "$@"
  elif command -v python3 >/dev/null 2>&1; then
    python3 "$@"
  else
    python "$@"
  fi
}

# Persona-owned deployment settings (personas/README.md). Progress goes to
# stderr; stdout carries `export` lines for the steps below.
PERSONA_EXPORTS="$(run_python "$SCRIPT_DIR/apply_persona.py" --emit sh)"
eval "$PERSONA_EXPORTS"

if ! is_true "${ENABLE_APP_GATEWAY:-}"; then
  exit 0
fi

FLAVOR="$(printf '%s' "${DEPLOYMENT_FLAVOR:-avm-waf}" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
if { [ "$FLAVOR" != "avm" ] && [ "$FLAVOR" != "avm-waf" ]; } \
  || { [ -n "${ENABLE_PRIVATE_NETWORKING:-}" ] && ! is_true "$ENABLE_PRIVATE_NETWORKING"; }; then
  printf 'WARNING: ENABLE_APP_GATEWAY is true, but the Application Gateway is only deployed with DEPLOYMENT_FLAVOR avm or avm-waf and ENABLE_PRIVATE_NETWORKING=true. It will not be deployed.\n' >&2
  exit 0
fi

bash "$SCRIPT_DIR/ensure_app_gateway_certificate.sh"
