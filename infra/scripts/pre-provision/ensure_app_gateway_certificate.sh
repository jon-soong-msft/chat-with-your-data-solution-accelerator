#!/usr/bin/env bash
# Make sure the Application Gateway hostname and listener certificate are in
# the azd environment before provisioning. Bash twin of
# ensure_app_gateway_certificate.ps1; see that file for the full description.
#
# Hostname:    APP_GATEWAY_HOSTNAME, else
#              <APP_GATEWAY_DNS_LABEL>.<AZURE_LOCATION>.cloudapp.azure.com
# Certificate: APP_GATEWAY_CERT_PFX_PATH (your own PFX), else the PFX already
#              saved in APP_GATEWAY_CERT_PFX_BASE64, else a generated
#              self-signed certificate (renewed within 30 days of expiry or
#              when the hostname changes). Secrets are never printed.
set -euo pipefail

RENEW_WITHIN_SECONDS=$((30 * 24 * 3600))
SELF_SIGNED_VALIDITY_DAYS=365

is_true() {
  case "$(printf '%s' "${1:-}" | tr '[:upper:]' '[:lower:]')" in
    1|true|yes) return 0 ;;
    *) return 1 ;;
  esac
}

fail() {
  printf 'ERROR: %s\n' "$1" >&2
  exit 1
}

warn() {
  printf 'WARNING: %s\n' "$1" >&2
}

azd_env_set() {
  if [ -n "${AZURE_ENV_NAME:-}" ]; then
    azd env set "$1" "$2" --environment "$AZURE_ENV_NAME" >/dev/null
  else
    azd env set "$1" "$2" >/dev/null
  fi
  export "$1=$2"
}

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

# Print the leaf certificate (PEM) of a PFX file; "-legacy" covers PFX files
# encrypted with RC2 on OpenSSL 3.
pfx_certificate() {
  PFX_PASSWORD="$2" openssl pkcs12 -in "$1" -nokeys -clcerts -passin env:PFX_PASSWORD 2>/dev/null \
    || PFX_PASSWORD="$2" openssl pkcs12 -legacy -in "$1" -nokeys -clcerts -passin env:PFX_PASSWORD 2>/dev/null
}

pfx_has_key() {
  { PFX_PASSWORD="$2" openssl pkcs12 -in "$1" -nocerts -nodes -passin env:PFX_PASSWORD 2>/dev/null \
    || PFX_PASSWORD="$2" openssl pkcs12 -legacy -in "$1" -nocerts -nodes -passin env:PFX_PASSWORD 2>/dev/null; } \
    | grep -q "PRIVATE KEY"
}

covers_host() {
  local name host_parent
  host_parent="${2#*.}"
  for name in $(openssl x509 -noout -text -in "$1" | grep -o 'DNS:[^, ]*' | sed 's/^DNS://' | tr '[:upper:]' '[:lower:]'); do
    [ "$name" = "$2" ] && return 0
    [ "$name" = "*.$host_parent" ] && return 0
  done
  return 1
}

end_date() {
  openssl x509 -noout -enddate -in "$1" | sed 's/^notAfter=//'
}

printf '\n=== preprovision: Application Gateway certificate ===\n'

# --- hostname -----------------------------------------------------------------
if [ -n "${APP_GATEWAY_HOSTNAME:-}" ]; then
  HOST_NAME="$(printf '%s' "$APP_GATEWAY_HOSTNAME" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]' | sed 's/\.$//')"
else
  [ -n "${AZURE_LOCATION:-}" ] \
    || fail "AZURE_LOCATION is not set. Run 'azd env set AZURE_LOCATION <region>' (the region of the non-AI resources) and try again."
  if [ -n "${APP_GATEWAY_DNS_LABEL:-}" ]; then
    LABEL="$(printf '%s' "$APP_GATEWAY_DNS_LABEL" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
  else
    if [ -n "${AZURE_SOLUTION_SUFFIX:-}" ]; then
      LABEL="$(printf '%s' "$AZURE_SOLUTION_SUFFIX" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9-')"
    else
      BASE="$(printf '%s' "${AZURE_ENV_NAME:-}" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9')"
      [ -n "$BASE" ] || BASE="cwyd"
      LABEL="${BASE}$(openssl rand -hex 8 | cut -c1-5)"
    fi
    case "$LABEL" in
      [a-z]*) ;;
      *) LABEL="cwyd${LABEL}" ;;
    esac
    LABEL="$(printf '%s' "$LABEL" | cut -c1-63 | sed 's/-*$//')"
    azd_env_set APP_GATEWAY_DNS_LABEL "$LABEL"
    printf '  Saved APP_GATEWAY_DNS_LABEL=%s\n' "$LABEL"
  fi
  printf '%s' "$LABEL" | grep -Eq '^[a-z][a-z0-9-]{1,61}[a-z0-9]$' \
    || fail "APP_GATEWAY_DNS_LABEL '$LABEL' is not a valid DNS label (3-63 lowercase letters, digits or hyphens, starting with a letter)."
  LOCATION="$(printf '%s' "$AZURE_LOCATION" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
  HOST_NAME="${LABEL}.${LOCATION}.cloudapp.azure.com"
fi
printf '  Public hostname: %s\n' "$HOST_NAME"

# --- your own certificate from a file -------------------------------------------
if [ -n "${APP_GATEWAY_CERT_PFX_PATH:-}" ]; then
  [ -f "$APP_GATEWAY_CERT_PFX_PATH" ] || fail "APP_GATEWAY_CERT_PFX_PATH '$APP_GATEWAY_CERT_PFX_PATH' does not exist."
  [ -n "${APP_GATEWAY_CERT_PASSWORD:-}" ] \
    || fail "APP_GATEWAY_CERT_PFX_PATH is set but APP_GATEWAY_CERT_PASSWORD is empty. Run 'azd env set APP_GATEWAY_CERT_PASSWORD <pfx password>'."
  pfx_certificate "$APP_GATEWAY_CERT_PFX_PATH" "$APP_GATEWAY_CERT_PASSWORD" > "$WORK_DIR/byo.pem" \
    || fail "Could not open the PFX at '$APP_GATEWAY_CERT_PFX_PATH' with APP_GATEWAY_CERT_PASSWORD."
  pfx_has_key "$APP_GATEWAY_CERT_PFX_PATH" "$APP_GATEWAY_CERT_PASSWORD" \
    || fail "The PFX at '$APP_GATEWAY_CERT_PFX_PATH' has no private key."
  openssl x509 -checkend 0 -noout -in "$WORK_DIR/byo.pem" >/dev/null \
    || fail "The certificate at '$APP_GATEWAY_CERT_PFX_PATH' has expired."
  covers_host "$WORK_DIR/byo.pem" "$HOST_NAME" \
    || warn "The certificate at '$APP_GATEWAY_CERT_PFX_PATH' does not list $HOST_NAME; browsers will show a name mismatch."
  azd_env_set APP_GATEWAY_CERT_PFX_BASE64 "$(openssl base64 -A -in "$APP_GATEWAY_CERT_PFX_PATH")"
  azd_env_set APP_GATEWAY_CERT_SELF_SIGNED "false"
  azd_env_set APP_GATEWAY_CERT_HOSTNAME "$HOST_NAME"
  printf '  Using the certificate from APP_GATEWAY_CERT_PFX_PATH (valid until %s).\n' "$(end_date "$WORK_DIR/byo.pem")"
  exit 0
fi

# --- your own certificate already saved ---------------------------------------
if [ -n "${APP_GATEWAY_CERT_PFX_BASE64:-}" ] && ! is_true "${APP_GATEWAY_CERT_SELF_SIGNED:-}"; then
  [ -n "${APP_GATEWAY_CERT_PASSWORD:-}" ] || fail "APP_GATEWAY_CERT_PFX_BASE64 is set but APP_GATEWAY_CERT_PASSWORD is empty."
  printf '%s' "$APP_GATEWAY_CERT_PFX_BASE64" | openssl base64 -d -A > "$WORK_DIR/saved.pfx"
  pfx_certificate "$WORK_DIR/saved.pfx" "$APP_GATEWAY_CERT_PASSWORD" > "$WORK_DIR/saved.pem" \
    || fail "Could not open the PFX in APP_GATEWAY_CERT_PFX_BASE64 with APP_GATEWAY_CERT_PASSWORD."
  openssl x509 -checkend "$RENEW_WITHIN_SECONDS" -noout -in "$WORK_DIR/saved.pem" >/dev/null \
    || warn "Your Application Gateway certificate expires on $(end_date "$WORK_DIR/saved.pem"). Renew it and update APP_GATEWAY_CERT_PFX_PATH (or APP_GATEWAY_CERT_PFX_BASE64)."
  covers_host "$WORK_DIR/saved.pem" "$HOST_NAME" \
    || warn "Your Application Gateway certificate does not list $HOST_NAME; browsers will show a name mismatch."
  printf '  Keeping the certificate already saved in the environment.\n'
  exit 0
fi

# --- self-signed certificate ----------------------------------------------------
NEEDS_NEW=false
if [ -z "${APP_GATEWAY_CERT_PFX_BASE64:-}" ] || [ -z "${APP_GATEWAY_CERT_PASSWORD:-}" ]; then
  NEEDS_NEW=true
elif [ "${APP_GATEWAY_CERT_HOSTNAME:-}" != "$HOST_NAME" ]; then
  printf '  The hostname changed; generating a new self-signed certificate.\n'
  NEEDS_NEW=true
else
  printf '%s' "$APP_GATEWAY_CERT_PFX_BASE64" | openssl base64 -d -A > "$WORK_DIR/saved.pfx"
  if ! pfx_certificate "$WORK_DIR/saved.pfx" "$APP_GATEWAY_CERT_PASSWORD" > "$WORK_DIR/saved.pem"; then
    warn "The saved self-signed certificate could not be read; generating a new one."
    NEEDS_NEW=true
  elif ! openssl x509 -checkend "$RENEW_WITHIN_SECONDS" -noout -in "$WORK_DIR/saved.pem" >/dev/null; then
    printf '  The self-signed certificate expires on %s; generating a new one.\n' "$(end_date "$WORK_DIR/saved.pem")"
    NEEDS_NEW=true
  fi
fi

if [ "$NEEDS_NEW" = true ]; then
  cat > "$WORK_DIR/openssl.cnf" <<EOF
[req]
prompt = no
distinguished_name = dn
x509_extensions = server

[dn]
CN = $HOST_NAME

[server]
subjectAltName = DNS:$HOST_NAME
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
subjectKeyIdentifier = hash
EOF
  openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days "$SELF_SIGNED_VALIDITY_DAYS" \
    -config "$WORK_DIR/openssl.cnf" -keyout "$WORK_DIR/key.pem" -out "$WORK_DIR/cert.pem" >/dev/null 2>&1 \
    || fail "openssl could not create the self-signed certificate."
  PASSWORD="$(openssl rand -base64 96 | tr -dc 'A-Za-z0-9' | cut -c1-32)"
  # TripleDES/SHA1 PKCS#12 encryption is the most widely accepted format for
  # Application Gateway listener certificates.
  PFX_PASSWORD="$PASSWORD" openssl pkcs12 -export -inkey "$WORK_DIR/key.pem" -in "$WORK_DIR/cert.pem" \
    -out "$WORK_DIR/cert.pfx" -passout env:PFX_PASSWORD \
    -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1 >/dev/null 2>&1 \
    || fail "openssl could not export the self-signed certificate."
  azd_env_set APP_GATEWAY_CERT_PASSWORD "$PASSWORD"
  azd_env_set APP_GATEWAY_CERT_PFX_BASE64 "$(openssl base64 -A -in "$WORK_DIR/cert.pfx")"
  azd_env_set APP_GATEWAY_CERT_SELF_SIGNED "true"
  azd_env_set APP_GATEWAY_CERT_HOSTNAME "$HOST_NAME"
  printf '  Generated a self-signed certificate for %s (valid %s days).\n' "$HOST_NAME" "$SELF_SIGNED_VALIDITY_DAYS"
else
  printf '  The self-signed certificate for %s is still valid.\n' "$HOST_NAME"
fi
warn "Browsers will warn about the self-signed certificate, and the Microsoft 365 agent stays offline until a publicly trusted certificate is configured (see docs/app_gateway_waf.md)."
