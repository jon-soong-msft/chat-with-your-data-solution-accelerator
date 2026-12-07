#!/usr/bin/env bash
# Configure Microsoft Entra ID sign-in (Container Apps built-in / Easy Auth)
# and the Admin app role for the frontend Container App. Bash twin of
# configure_easy_auth.ps1; see that file for the full description.
#
# Usage: configure_easy_auth.sh <resource-group-name>
#
# When AZURE_ENABLE_EASY_AUTH is false, Easy Auth is disabled on the frontend
# Container App instead. Either way, EASY_AUTH_ENABLED on the frontend and
# AZURE_REQUIRE_ADMIN_AUTH on the backend are then set to match whether Easy
# Auth is on. Failures talking to Microsoft Graph are reported as warnings, not
# hard failures, so `azd up` still completes.
set -uo pipefail

# Entra app role the backend requires for /api/admin. The id is fixed so every
# run (and every deployment) defines the same role.
ADMIN_ROLE_VALUE="Admin"
ADMIN_ROLE_ID="91d15b4e-848d-44f3-9e24-27fff5d80036"
ADMIN_ROLE_DESCRIPTION="Can use the admin console: ingest and delete documents and change the assistant configuration."

is_true() {
  case "$(printf '%s' "${1:-}" | tr '[:upper:]' '[:lower:]')" in
    1|true|yes) return 0 ;;
    *) return 1 ;;
  esac
}

RESOURCE_GROUP="${1:?Usage: configure_easy_auth.sh <resource-group-name>}"
FRONTEND_APP_NAME="${AZURE_FRONTEND_APP_NAME:-}"
BACKEND_APP_NAME="${AZURE_BACKEND_APP_NAME:-}"

disable_container_app_auth() {
  local app_name="$1"
  [ -n "$app_name" ] || return 0
  az containerapp auth update --name "$app_name" --resource-group "$RESOURCE_GROUP" --enabled false --yes >/dev/null 2>&1 || true
}

# Set env var $2 on Container App $1 to $3 unless it already has that value.
set_container_app_env_flag() {
  local app_name="$1" name="$2" desired="$3" current
  [ -n "$app_name" ] || return 0
  current="$(az containerapp show --name "$app_name" --resource-group "$RESOURCE_GROUP" \
    --query "properties.template.containers[0].env[?name=='$name'].value | [0]" -o tsv 2>/dev/null || true)"
  [ "$current" = "$desired" ] && return 0
  if az containerapp update --name "$app_name" --resource-group "$RESOURCE_GROUP" \
    --set-env-vars "$name=$desired" --output none; then
    printf 'Set %s=%s on %s.\n' "$name" "$desired" "$app_name"
  else
    printf "WARNING: Could not set %s=%s on %s. Set it by hand to 'true' only while Easy Auth is on; see docs/authentication_setup.md.\n" \
      "$name" "$desired" "$app_name" >&2
  fi
}

# The frontend proxy forwards identity headers only while EASY_AUTH_ENABLED is
# true, and the backend API requires a signed-in identity only while
# AZURE_REQUIRE_ADMIN_AUTH is true, so keep both in step with whether Easy Auth
# is really on.
sync_easy_auth_flag() {
  local frontend_app="$1" backend_app="${2:-}" enabled desired=false
  [ -n "$frontend_app" ] || return 0
  enabled="$(az containerapp auth show --name "$frontend_app" --resource-group "$RESOURCE_GROUP" \
    --query "platform.enabled" -o tsv 2>/dev/null || true)"
  if is_true "$enabled"; then desired=true; fi
  set_container_app_env_flag "$frontend_app" EASY_AUTH_ENABLED "$desired"
  set_container_app_env_flag "$backend_app" AZURE_REQUIRE_ADMIN_AUTH "$desired"
}

if ! is_true "${AZURE_ENABLE_EASY_AUTH:-}"; then
  printf '\nAZURE_ENABLE_EASY_AUTH is false; ensuring Easy Auth is disabled.\n'
  disable_container_app_auth "$FRONTEND_APP_NAME"
  sync_easy_auth_flag "$FRONTEND_APP_NAME" "$BACKEND_APP_NAME"
  exit 0
fi

FRONTEND_URL="${AZURE_FRONTEND_URL:-}"
SOLUTION_SUFFIX="${AZURE_SOLUTION_SUFFIX:-}"
TENANT_ID="${AZURE_TENANT_ID:-}"

if [ -z "$FRONTEND_APP_NAME" ] || [ -z "$FRONTEND_URL" ] || [ -z "$TENANT_ID" ]; then
  echo "AZURE_FRONTEND_APP_NAME / AZURE_FRONTEND_URL / AZURE_TENANT_ID are not set; run this hook through azd." >&2
  exit 1
fi

printf '\n=== postprovision: configure Easy Auth ===\n'

# Prints the app registration's client ID on stdout as soon as it is known, so
# the caller still gets it when a later step fails; everything else stays off
# stdout.
configure_easy_auth() {
  local display_name="cwyd-easyauth-${SOLUTION_SUFFIX}"
  local redirect_uri="${FRONTEND_URL%/}/.auth/login/aad/callback"
  local issuer="https://login.microsoftonline.com/${TENANT_ID}/v2.0"
  local wired_client_id app_id="" uri has_uri=false secret_name secret_count=0 client_secret
  local -a redirect_uris=()

  # Prefer the registration already wired to the frontend (for example one set
  # up by hand in the portal), so its users and role assignments stay.
  wired_client_id="$(az containerapp auth microsoft show --name "$FRONTEND_APP_NAME" --resource-group "$RESOURCE_GROUP" \
    --query "registration.clientId" -o tsv 2>/dev/null || true)"
  if [ -n "$wired_client_id" ]; then
    app_id="$(az ad app show --id "$wired_client_id" --query appId -o tsv 2>/dev/null || true)"
  fi
  if [ -z "$app_id" ] && [ -n "${AZURE_EASY_AUTH_CLIENT_ID:-}" ]; then
    # The registration this environment used before, for example when the
    # frontend Container App has been recreated.
    app_id="$(az ad app show --id "$AZURE_EASY_AUTH_CLIENT_ID" --query appId -o tsv 2>/dev/null || true)"
  fi
  if [ -z "$app_id" ]; then
    app_id="$(az ad app list --display-name "$display_name" --query "[0].appId" -o tsv)" || return 1
  fi

  if [ -n "$app_id" ]; then
    # Keep any redirect URIs already registered (another host name, local dev).
    while IFS= read -r uri; do
      [ -n "$uri" ] || continue
      redirect_uris+=("$uri")
      if [ "$uri" = "$redirect_uri" ]; then has_uri=true; fi
    done < <(az ad app show --id "$app_id" --query "web.redirectUris" -o tsv)
    "$has_uri" || redirect_uris+=("$redirect_uri")
    az ad app update --id "$app_id" --web-redirect-uris "${redirect_uris[@]}" \
      --enable-id-token-issuance true >/dev/null || return 1
  else
    app_id="$(az ad app create --display-name "$display_name" --sign-in-audience AzureADMyOrg \
      --web-redirect-uris "$redirect_uri" --enable-id-token-issuance true --query appId -o tsv)" || return 1
    [ -n "$app_id" ] || return 1
  fi
  printf '%s\n' "$app_id"

  # Mint a client secret only when this registration is first wired to the
  # frontend or the frontend lost its copy -- Entra secrets cannot be read back,
  # so minting on every run would orphan a live secret.
  secret_name="$(az containerapp auth show --name "$FRONTEND_APP_NAME" --resource-group "$RESOURCE_GROUP" \
    --query "identityProviders.azureActiveDirectory.registration.clientSecretSettingName" -o tsv 2>/dev/null || true)"
  if [ -n "$secret_name" ]; then
    secret_count="$(az containerapp secret list --name "$FRONTEND_APP_NAME" --resource-group "$RESOURCE_GROUP" \
      --query "[?name=='${secret_name}'] | length(@)" -o tsv 2>/dev/null || echo 0)"
  fi
  if [ "$wired_client_id" != "$app_id" ] || [ "$secret_count" != "1" ]; then
    client_secret="$(az ad app credential reset --id "$app_id" --append \
      --display-name "cwyd-containerapp-${SOLUTION_SUFFIX}" --years 1 --query password -o tsv)" || return 1
    az containerapp auth microsoft update --name "$FRONTEND_APP_NAME" --resource-group "$RESOURCE_GROUP" \
      --client-id "$app_id" --client-secret "$client_secret" --issuer "$issuer" --yes >/dev/null || return 1
  fi
  # Behind the Application Gateway, sign-in redirects must use the host and
  # scheme the browser used, which the gateway forwards in these headers.
  local -a proxy_args=(--proxy-convention NoProxy)
  if is_true "${AZURE_APP_GATEWAY_ENABLED:-}"; then
    proxy_args=(--proxy-convention Custom --proxy-custom-host-header X-Original-Host
      --proxy-custom-proto-header X-Forwarded-Proto)
  fi
  az containerapp auth update --name "$FRONTEND_APP_NAME" --resource-group "$RESOURCE_GROUP" \
    --enabled true --unauthenticated-client-action RedirectToLoginPage --token-store false \
    "${proxy_args[@]}" --yes >/dev/null || return 1
}

# Remember the registration in the azd environment, so a recreated frontend
# Container App is wired to the same one and keeps its Admin role holders.
save_easy_auth_client_id() {
  local app_id="$1"
  if [ -z "$app_id" ] || [ "${AZURE_EASY_AUTH_CLIENT_ID:-}" = "$app_id" ] || [ -z "${AZURE_ENV_NAME:-}" ]; then
    return 0
  fi
  if azd env set AZURE_EASY_AUTH_CLIENT_ID "$app_id" --environment "$AZURE_ENV_NAME" >/dev/null 2>&1; then
    printf 'Saved AZURE_EASY_AUTH_CLIENT_ID=%s in the azd environment.\n' "$app_id"
  else
    printf "WARNING: Could not save AZURE_EASY_AUTH_CLIENT_ID. Run 'azd env set AZURE_EASY_AUTH_CLIENT_ID %s' so a recreated frontend reuses this app registration.\n" \
      "$app_id" >&2
  fi
}

grant_admin_app_role() {
  local app_id="$1" role_id roles_json compact merged roles_file status sp_id user_id
  local assignments_url assigned body_file admin_role_json output

  # 1. The Admin app role on the registration; existing roles are kept.
  role_id="$(az ad app show --id "$app_id" --query "appRoles[?value=='${ADMIN_ROLE_VALUE}'].id | [0]" -o tsv)" || return 1
  if [ -z "$role_id" ]; then
    admin_role_json="$(printf '{"allowedMemberTypes":["User"],"description":"%s","displayName":"%s","id":"%s","isEnabled":true,"value":"%s"}' \
      "$ADMIN_ROLE_DESCRIPTION" "$ADMIN_ROLE_VALUE" "$ADMIN_ROLE_ID" "$ADMIN_ROLE_VALUE")"
    roles_json="$(az ad app show --id "$app_id" -o json \
      --query "appRoles[].{allowedMemberTypes: allowedMemberTypes, description: description, displayName: displayName, id: id, isEnabled: isEnabled, value: value}")" || return 1
    compact="$(printf '%s' "$roles_json" | tr -d '\r\n')"
    if [ "$(printf '%s' "$compact" | tr -d '[:space:]')" = "[]" ]; then
      merged="[${admin_role_json}]"
    else
      merged="${compact%]*},${admin_role_json}]"
    fi
    roles_file="$(mktemp)"
    printf '%s' "$merged" >"$roles_file"
    az ad app update --id "$app_id" --app-roles "@${roles_file}" >/dev/null
    status=$?
    rm -f "$roles_file"
    [ "$status" -eq 0 ] || return 1
    role_id="$ADMIN_ROLE_ID"
    printf 'Added the %s app role to the app registration.\n' "$ADMIN_ROLE_VALUE"
  fi

  # 2. The service principal (enterprise app) that role assignments attach to.
  sp_id="$(az ad sp show --id "$app_id" --query id -o tsv 2>/dev/null || true)"
  if [ -z "$sp_id" ]; then
    sp_id="$(az ad sp create --id "$app_id" --query id -o tsv)" || return 1
    [ -n "$sp_id" ] || return 1
  fi

  # 3. The user running azd becomes the first admin.
  user_id="$(az ad signed-in-user show --query id -o tsv 2>/dev/null || true)"
  if [ -z "$user_id" ]; then
    printf 'WARNING: azd is not signed in as a user, so nobody was given the %s role. Assign it in Microsoft Entra ID; see docs/authentication_setup.md.\n' \
      "$ADMIN_ROLE_VALUE" >&2
    return 0
  fi
  assignments_url="https://graph.microsoft.com/v1.0/servicePrincipals/${sp_id}/appRoleAssignedTo"
  assigned="$(az rest --method get --url "${assignments_url}?\$top=999" \
    --query "value[?principalId=='${user_id}' && appRoleId=='${role_id}'] | length(@)" -o tsv)" || return 1
  if [ "$assigned" != "0" ]; then
    printf 'The signed-in user already holds the %s role.\n' "$ADMIN_ROLE_VALUE"
    return 0
  fi
  body_file="$(mktemp)"
  printf '{"principalId":"%s","resourceId":"%s","appRoleId":"%s"}' "$user_id" "$sp_id" "$role_id" >"$body_file"
  # A role or service principal created moments ago can take a little while to
  # become assignable; a permissions error will not go away.
  for _ in 1 2 3 4 5 6; do
    if output="$(az rest --method post --url "$assignments_url" --body "@${body_file}" --output none 2>&1)"; then
      rm -f "$body_file"
      printf 'Assigned the %s role to the signed-in user.\n' "$ADMIN_ROLE_VALUE"
      return 0
    fi
    case "$output" in
      *Authorization_RequestDenied*)
        printf "WARNING: The signed-in account isn't allowed to assign app roles. That needs the Application Administrator, Cloud Application Administrator or Global Administrator role, or ownership of the enterprise app.\n" >&2
        break
        ;;
    esac
    sleep 10
  done
  rm -f "$body_file"
  return 1
}

if APP_ID="$(configure_easy_auth)"; then
  printf 'Easy Auth configured: client ID %s on %s.\n' "$APP_ID" "$FRONTEND_APP_NAME"
  save_easy_auth_client_id "$APP_ID"
else
  printf 'WARNING: Could not configure Easy Auth automatically.\n' >&2
  printf "WARNING: Set 'azd env set ENABLE_EASY_AUTH false' to silence this, or follow docs/create_new_app_registration.md and docs/authentication_setup.md to configure it by hand.\n" >&2
fi

if [ -n "$APP_ID" ] && ! grant_admin_app_role "$APP_ID"; then
  printf 'WARNING: Could not set up the %s app role automatically.\n' "$ADMIN_ROLE_VALUE" >&2
  printf "WARNING: The admin pages stay closed until someone holds that role; see 'Admin role' in docs/authentication_setup.md to set it up by hand.\n" >&2
fi

sync_easy_auth_flag "$FRONTEND_APP_NAME" "$BACKEND_APP_NAME"
