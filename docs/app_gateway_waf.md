---
title: Application Gateway WAF v2 edge
description: Put Azure Application Gateway WAF v2 in front of Chat with Your Data so the Container Apps stay private and every request from the internet passes a web application firewall.
ms.date: 2026-11-11
ms.topic: how-to
---

[Back to *Chat with your data* README](../README.md)

![Supporting documentation](images/supportingDocuments.png)

# Application Gateway WAF v2 edge

> **Scope:** opt-in. Off unless you set `ENABLE_APP_GATEWAY=true`.

With `ENABLE_APP_GATEWAY=true`, `azd up` deploys **Azure Application Gateway
WAF v2** in the workload virtual network and makes the Container Apps
environment **internal**. The gateway becomes the only way in from the
internet. Every request passes the web application firewall (Microsoft
Default Rule Set 2.1 and Bot Manager 1.1, in Prevention mode) before it
reaches the app.

```mermaid
flowchart LR
  users(["Users (browser)"]) -->|"HTTPS 443"| agw
  bot(["Azure Bot Service"]) -->|"HTTPS /api/messages"| agw
  subgraph vnet["Workload virtual network"]
    agw["Application Gateway WAF_v2<br/>public IP + DNS label"]
    subgraph cae["Container Apps environment (internal)"]
      fe["ca-frontend<br/>Entra ID sign-in + /api proxy"]
      be["ca-backend<br/>internal ingress"]
      agent["ca-m365agent"]
      fn["ca-function<br/>internal ingress"]
    end
    dns[("Private DNS zone<br/>environment default domain")]
  end
  agw -->|"/*"| fe
  agw -->|"/api/messages"| agent
  fe -->|"/api/* reverse proxy"| be
  agent --> be
```

## When it's deployed

The gateway is deployed only when all of these are true. Otherwise the
`preprovision` hook prints a warning and nothing changes.

- `ENABLE_APP_GATEWAY=true`
- `DEPLOYMENT_FLAVOR` is `avm` or `avm-waf` (the default)
- `ENABLE_PRIVATE_NETWORKING=true` (the default)

## What it adds and changes

| Resource | Notes |
|---|---|
| Subnet `appgateway` (`10.0.6.0/24`) and its network security group | Dedicated to the gateway. Allows `GatewayManager` on ports 65200-65535 (required by v2 gateways), `AzureLoadBalancer`, and internet traffic on ports 80 and 443. It has no outbound deny rules, because v2 gateways reject any that block the internet. |
| Public IP `pip-agw-<SUFFIX>` | Standard SKU, static, with a DNS label: `<label>.<REGION>.cloudapp.azure.com`. |
| WAF policies `waf-<SUFFIX>`, `waf-signin-<SUFFIX>` and `waf-bot-<SUFFIX>` | See [WAF policy](#waf-policy). The bot policy exists only with the Microsoft 365 agent. |
| Application Gateway `agw-<SUFFIX>` | WAF_v2 with autoscaling, HTTP/2, TLS 1.2+ (`AppGwSslPolicy20220101S`), and diagnostics to Log Analytics when monitoring is on. |
| Private DNS zone `<ACA_ENV_DOMAIN>` | Named after the environment's default domain, with `*` and `@` records pointing at the environment's private IP and linked to the virtual network, so the gateway (and the jumpbox) resolve the Container Apps privately. |
| Container Apps environment | Internal: no public IP, public network access disabled. |
| `AZURE_FRONTEND_URL` output | Becomes the gateway URL. The frontend Container App's own URL moves to `AZURE_FRONTEND_APP_URL`. |
| Microsoft 365 agent | Its Bot Service messaging endpoint and its document links use the gateway host. |
| Entra ID sign-in | The sign-in callback for the gateway host is added to the app registration, and Easy Auth trusts the gateway's forwarded host and protocol headers. |

## Routes

Port 80 redirects permanently (301) to HTTPS, keeping the path and query.
On port 443:

| Path | Goes to | WAF policy |
|---|---|---|
| `/*` (default) | Frontend Container App: the web UI, sign-in (`/.auth/*`), and the `/api/*` reverse proxy to the backend | `waf-<SUFFIX>` |
| `/.auth/login/aad/callback` | Frontend Container App (the Entra ID sign-in callback) | `waf-signin-<SUFFIX>` |
| `/api/messages` | Microsoft 365 agent Container App (only with `ENABLE_M365_AGENT=true`) | `waf-bot-<SUFFIX>` |

The backend Container App is never a gateway target, and the gateway has no
rewrite rules. The backend's admin check and per-user chat history trust the
`x-ms-client-principal*` identity headers. Those are only safe because Easy
Auth on the frontend replaces any copies a client sends, and the backend's
ingress stays internal, reachable only through the frontend's proxy. Keep it
that way when you change the gateway: don't add a backend route, and don't add
a rewrite that sets `x-ms-client-principal*` headers.

## Parameters

Set these with `azd env set <NAME> <VALUE>` before `azd up`.

| Name | Type | Default | Purpose |
|---|---|---|---|
| `ENABLE_APP_GATEWAY` | boolean | `false` | Deploy the gateway and make the Container Apps environment internal. |
| `APP_GATEWAY_WAF_MODE` | string | `Prevention` | `Prevention` blocks matching requests with `403`. `Detection` only logs them; use it briefly while tuning. |
| `APP_GATEWAY_HOSTNAME` | string | (empty) | Your own host name, for example `chat.contoso.com`. Needs your own certificate and a DNS CNAME record. Empty uses the Azure-provided name. |
| `APP_GATEWAY_DNS_LABEL` | string | (derived) | DNS label of the public IP. Derived once from the solution suffix and saved by the hook. |
| `APP_GATEWAY_CERT_PFX_PATH` | string | (empty) | Path to your own PFX certificate. Empty generates a self-signed certificate. |
| `APP_GATEWAY_CERT_PASSWORD` | string | (generated) | Password of the PFX. Set it with your own PFX; generated for the self-signed certificate. |
| `APP_GATEWAY_ALLOWED_COUNTRY_CODES` | string | (empty) | Comma-separated ISO 3166 country codes allowed to reach the app, for example `MY`. Empty allows every country. `/api/messages` is exempt because Bot Service calls it from Microsoft datacenters. |
| `ENABLE_APP_GATEWAY_DDOS_PROTECTION` | boolean | `false` | Attach Azure DDoS IP Protection to the gateway's public IP (billed per protected IP). |
| `APP_GATEWAY_MIN_CAPACITY` | integer | `1` | Minimum instances (0-10). Each reserved instance is billed as 10 capacity units even when idle, and spares a traffic spike the 3-5 minutes autoscaling takes to add an instance. `0` bills only the capacity units the gateway uses. |

Existing flags also apply. `ENABLE_SCALABILITY=true` raises the autoscale maximum
to 10 instances (otherwise it's 3, or `APP_GATEWAY_MIN_CAPACITY` if that's higher).
`ENABLE_REDUNDANCY=true` spreads the gateway and its
public IP across availability zones. `ENABLE_MONITORING=true` sends the
gateway's logs to Log Analytics.

The `preprovision` hook ([`infra/scripts/pre-provision/ensure_app_gateway_certificate.ps1`](../infra/scripts/pre-provision/ensure_app_gateway_certificate.ps1)
/ `.sh`) maintains `APP_GATEWAY_CERT_PFX_BASE64`, `APP_GATEWAY_CERT_SELF_SIGNED`,
and `APP_GATEWAY_CERT_HOSTNAME`. Don't set those by hand.

New outputs: `AZURE_APP_GATEWAY_ENABLED`, `AZURE_APP_GATEWAY_NAME`,
`AZURE_APP_GATEWAY_HOSTNAME`, `AZURE_APP_GATEWAY_FQDN` (the Azure-provided
name, the CNAME target for your own domain), `AZURE_APP_GATEWAY_PUBLIC_IP`,
and `AZURE_FRONTEND_APP_URL`.

## Certificate and host name

### Default: self-signed certificate

Without your own certificate, the hook generates a self-signed certificate
for `<label>.<REGION>.cloudapp.azure.com` (RSA 2048, valid one year) and
stores it with a random password in the azd environment
(`.azure/<AZD_ENV_NAME>/.env`, which git ignores). It renews the certificate
when the host name changes or when it's within 30 days of expiry.

This suits a proof of concept, with two consequences:

- Browsers show a certificate warning. Accept it once per browser to
  continue. HSTS stays off so that you can.
- **The Microsoft 365 agent can't receive messages.** Azure Bot Service only
  calls messaging endpoints with a publicly trusted certificate. The rest of
  the app works; the agent resumes once you add your own certificate.

### Your own domain and certificate

1. Get a PFX certificate for your host name, with the private key and the
   full chain, from a public certificate authority.
2. Point the deployment at it:

   ```bash
   azd env set APP_GATEWAY_HOSTNAME chat.contoso.com
   azd env set APP_GATEWAY_CERT_PFX_PATH /path/to/chat.contoso.com.pfx
   azd env set APP_GATEWAY_CERT_PASSWORD '<pfx password>'
   azd up
   ```

3. Create a DNS CNAME record from your host name to the value of
   `azd env get-value AZURE_APP_GATEWAY_FQDN`.

The sign-in hook adds `https://chat.contoso.com/.auth/login/aad/callback` to
the app registration; existing redirect URIs stay. To renew, replace the PFX
and run `azd provision`. The hook warns 30 days before your certificate
expires.

The certificate and its password are stored in the azd environment file
(`.azure/<AZD_ENV_NAME>/.env`, which git ignores) and passed to Bicep as
secure parameters. Protect that file like any other credential.

## Sign-in behind the gateway

Entra ID sign-in (Easy Auth) stays on the frontend Container App. The gateway
forwards the original host and protocol in the `X-Original-Host` and
`X-Forwarded-Proto` headers, and the sign-in hook configures Easy Auth to use
them (`--proxy-convention Custom`). Sign-in redirects therefore come back to
the gateway host, not the Container App's private name. See
[Set up authentication](authentication_setup.md).

## WAF policy

All three policies use the Microsoft Default Rule Set 2.1 (based on OWASP
Core Rule Set 3.3, with anomaly scoring) and Bot Manager 1.1. They differ
only in the exclusions below.

| Setting | Value |
|---|---|
| Mode | `Prevention` (`APP_GATEWAY_WAF_MODE`) |
| Request body inspection | First 2 MB of each request body. Larger bodies other than file uploads are rejected. |
| File uploads (`multipart/form-data` file parts) | Up to 256 MB; admin uploads are capped at 200 MiB by the app. |
| Exclusions, all paths | The Easy Auth session and nonce cookies (`AppServiceAuthSession*`, `Nonce*`) and the `Authorization` header. They carry opaque tokens that look like attacks to some rules. |
| Exclusions for free text | Chat messages (`messages.content`) and the admin prompts (`cwyd_agent_instructions`, `post_answering_prompt`, `post_answering_filter_message`) skip the SQL-injection rule groups and the off-domain link rule (931130). The app never builds SQL from them, and ordinary prose trips those rules: a pasted letter that says "select one option from", markdown tables, `--`, or a message that starts with a link. XSS and every other rule group still apply. |
| Exclusion for URL ingestion | The admin URL ingestion field (`url`) skips the off-domain link rule, because ingesting off-domain pages is its purpose. |
| Exclusions, sign-in callback only | The `code`, `id_token`, `state`, `session_state`, and `client_info` form fields that Entra ID posts back. |
| `/api/messages` (`waf-bot-<SUFFIX>`) | The request body isn't inspected. Bot Service activities are machine-generated JSON (Teams IDs containing `--`, service URLs, the user's text) authenticated with a Bot Framework token that the agent validates. The URL and headers are still inspected. |
| Country filter | Off, unless `APP_GATEWAY_ALLOWED_COUNTRY_CODES` is set. |

A blocked request gets the gateway's own `403 Forbidden` page.

### Find blocked requests

With `ENABLE_MONITORING=true`, the gateway writes to resource-specific
tables in the Log Analytics workspace:

```kusto
AGWFirewallLogs
| where TimeGenerated > ago(1h)
| where Action in ("Blocked", "Matched", "Detected")
| project TimeGenerated, ClientIp, RequestUri, RuleId, Message, DetailedMessage, DetailedData, PolicyScopeName, Action, TransactionId
| order by TimeGenerated desc
```

`AGWAccessLogs` has every request with its status and timing.

With private networking, the workspace doesn't accept queries from public
networks. To run these queries from your own machine, allow them for a
moment and turn them off again afterwards:

```bash
az monitor log-analytics workspace update -g <RESOURCE_GROUP> -n log-<SUFFIX> --query-access Enabled
# ...run the queries...
az monitor log-analytics workspace update -g <RESOURCE_GROUP> -n log-<SUFFIX> --query-access Disabled
```

### Tune a false positive

1. Find the rule ID and the matched field in `DetailedData`.
2. Add a narrow exclusion to [`infra/modules/app-gateway.bicep`](../infra/modules/app-gateway.bicep):
   that rule (or rule group) for that field, on the policy and path that need
   it. Don't turn off the whole rule set.
3. Run `azd provision`.

While collecting evidence, you can set `APP_GATEWAY_WAF_MODE=Detection` so
nothing is blocked. Set it back to `Prevention` afterwards.

## Turn it on for an existing deployment

A Container Apps environment can't switch between external and internal
after it's created. Turning the gateway on for a deployment created without
it needs a one-time rebuild of the Container Apps. Your data stays: chat
history, documents, the search index, settings, and models live outside the
Container Apps.

The app is unavailable from the first deletion until `azd up` finishes; plan
for about an hour.

1. Turn the gateway on:

   ```bash
   azd env set ENABLE_APP_GATEWAY true
   ```

2. Delete the Container Apps, then their environment:

   ```bash
   az containerapp delete -g <RESOURCE_GROUP> -n ca-frontend-<SUFFIX> --yes
   az containerapp delete -g <RESOURCE_GROUP> -n ca-backend-<SUFFIX> --yes
   az containerapp delete -g <RESOURCE_GROUP> -n ca-function-<SUFFIX> --yes
   az containerapp delete -g <RESOURCE_GROUP> -n ca-m365agent-<SUFFIX> --yes   # only with the agent
   az containerapp env delete -g <RESOURCE_GROUP> -n cae-<SUFFIX> --yes
   ```

3. Wait until the environment's infrastructure resource group
   (`<RESOURCE_GROUP>-infra`) is gone, which releases the `containers` subnet.
4. Run `azd up`. It recreates the environment as internal, deploys the
   gateway, turns sign-in on for the new frontend before it serves the app,
   then builds and rolls out the images.

   If you stopped the jumpbox VM to save cost, start it first: provisioning
   updates its extensions, which Azure allows only on a running VM. Its OS
   disk must also still be `Premium_LRS`, as the template defines.

The new environment gets a new default domain, so the Container Apps' own
URLs change. Use `AZURE_FRONTEND_URL` (the gateway URL) from now on.

## Turn it off

Going back to an external environment is also a rebuild:

1. `azd env set ENABLE_APP_GATEWAY false`
2. Delete the gateway, then its public IP and WAF policies (`agw-<SUFFIX>`,
   `pip-agw-<SUFFIX>`, `waf-<SUFFIX>`, `waf-signin-<SUFFIX>`, and
   `waf-bot-<SUFFIX>` with the Microsoft 365 agent). The `appgateway`
   subnet can only be removed once the gateway is gone.
3. Delete the Container Apps and their environment as above, and wait for the
   infrastructure resource group to go. The private DNS zone
   `<ACA_ENV_DOMAIN>` isn't used after that; delete its virtual network link,
   then the zone.
4. Run `azd up`.

## Verify

The opt-in smoke suite checks the gateway end to end: attack probes are
blocked (script injection in the URL and in chat messages, SQL injection,
path traversal, command injection, and Log4Shell headers, including on the
bot route), and realistic traffic isn't. That traffic covers questions in
English, Spanish and Japanese, pasted letters, long histories, a message that
starts with a link, admin settings, URL ingestion, a 25 MiB upload, sign-in
cookies, the sign-in callback, and Bot Service activities. The suite also
checks that HTTP redirects to HTTPS, the certificate matches the host name,
sign-in redirects back to the gateway host, chat answers stream, and the
Container Apps aren't reachable directly.

```powershell
$env:CWYD_SMOKE_PUBLIC_URL = azd env get-value AZURE_FRONTEND_URL
$env:CWYD_SMOKE_INSECURE_TLS = "true"        # self-signed certificate
$env:CWYD_SMOKE_EXPECT_SIGN_IN = "true"      # "false" also runs the streaming check
$env:CWYD_SMOKE_EXPECT_M365_AGENT = "true"
$env:CWYD_SMOKE_DIRECT_URLS = azd env get-value AZURE_FRONTEND_APP_URL
uv run pytest -m smoke tests/smoke/test_app_gateway_edge.py -v
```

With sign-in on, admin routes answer `401` to these anonymous requests. That
still proves the gateway let them through; test real uploads in the browser,
signed in with an account that holds the **Admin** role.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| The browser times out (`ERR_CONNECTION_TIMED_OUT`) on the gateway URL | The gateway is probably stopped. Some managed or sandbox subscriptions run governance automation that stops Application Gateways outside working hours. Because the Container Apps environment is internal, the app has no other way in while the gateway is stopped. Check with `az network application-gateway show -g <RESOURCE_GROUP> -n agw-<SUFFIX> --query operationalState`, and the resource group's Activity log shows who stopped it. Start it with `az network application-gateway start -g <RESOURCE_GROUP> -n agw-<SUFFIX>` (about 5–10 minutes). The public IP and host name don't change. |
| The gateway's `502 Bad Gateway` page | A backend failed its health probe. Run `az network application-gateway show-backend-health -g <RESOURCE_GROUP> -n agw-<SUFFIX>`, and check that the Container App is running a real image rather than the placeholder that provisioning sets until the `postprovision` hook rolls images out. |
| The gateway's `403 Forbidden` page on normal use | The WAF blocked the request. See [Find blocked requests](#find-blocked-requests). |

## Cost

Application Gateway WAF_v2 bills a fixed price per gateway-hour plus capacity
units. By default (`APP_GATEWAY_MIN_CAPACITY=1`) one instance stays warm, so a
traffic spike doesn't wait for autoscaling. It's billed as 10 capacity units even
when idle, and only capacity used beyond that adds to the bill. Set it to `0` to
pay only for the capacity units the gateway uses; high availability is included
in the fixed price either way. DDoS IP Protection, when on, is billed per
protected public IP, and the gateway's logs add Log Analytics ingestion. A stopped
gateway isn't billed, but the app can't be reached while it's stopped. See
[Application Gateway pricing](https://azure.microsoft.com/pricing/details/application-gateway/).

For example, in Southeast Asia the gateway costs about $447 a month: $341.64 for
the gateway-hours and $105.12 for the 10 capacity units of the warm instance.
At low traffic it uses only about 4, so with `APP_GATEWAY_MIN_CAPACITY=0` it would
cost about $384, and DDoS IP Protection would add about $199. The
[bill of materials](bom.md) has the full estimate for the deployment.

## Limitations

- The Azure-provided host name assumes the Azure public cloud
  (`cloudapp.azure.com`).
- Only the `avm` and `avm-waf` flavors with private networking support the
  gateway.
- The gateway is regional. For global failover or edge caching, consider
  Azure Front Door instead.
