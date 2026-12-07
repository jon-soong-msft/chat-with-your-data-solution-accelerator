---
title: Microsoft 365 Copilot custom engine agent
description: Surface Chat with Your Data inside Microsoft 365 Copilot Chat and Teams for personal use through an M365 Agents SDK custom engine agent.
---

# Microsoft 365 Copilot custom engine agent

> **Scope:** opt-in (`ENABLE_M365_AGENT`, off by default). It is the one
> component of this accelerator that uses Azure Bot Service (see Hard Rule #7
> in `.github/copilot-instructions.md`).

The agent lets you chat with your CWYD knowledge base from **Microsoft 365
Copilot Chat** and **Teams**, with the same grounded answers and citations as
the CWYD web UI. It is installed for **your account only**: `azd up` publishes
it to your tenant's Teams app catalog and installs it for you (this needs a
Teams administrator sign-in), or you sideload it by hand. Teams app-permission
policies decide whether anyone else can see it.

```mermaid
flowchart LR
  subgraph CH[Channels]
    WEB[Web app<br/>browser + Entra ID sign-in]
    COP[Microsoft 365 Copilot Chat]
    TEAMS[Microsoft Teams]
  end
  COP --> BOT[Azure Bot<br/>F0 · UserAssignedMSI<br/>no client secret]
  TEAMS --> BOT
  BOT -->|POST /api/messages| AG[ca-m365agent<br/>Microsoft 365 Agents SDK]
  WEB -->|/api/* + SSE| FE[ca-frontend<br/>web app + API proxy]
  AG -->|POST /api/conversation · SSE| BE[ca-backend<br/>CWYD backend]
  FE -->|POST /api/conversation · SSE| BE
  BE --> ORCH[Orchestrator + knowledge base<br/>grounded answer + citations]
```

| CWYD SSE channel | Shown in Copilot as |
|---|---|
| `reasoning` placeholder / `tool` | Informative status ("Retrieving passages from the knowledge base…") |
| `answer` | Final message (verbatim CWYD answer) |
| `citation` | Copilot citations; `[docN]` markers are renumbered to `[1]..[K]`. Each source links to the document using the same rules as the CWYD web UI: ingested files open through `GET /api/files/{filename}` on the public frontend (its `/api/*` reverse proxy forwards to the internal-only backend), and web sources open their original URL. |
| `error` | Shown as the reply (e.g. content-safety block) |
| `conversation` control frame | Links the Copilot chat to a CWYD conversation (follow-ups keep context and appear in CWYD history) |

The agent runs no orchestration of its own. Content safety, post-prompt
validation, the grounding prompt, and chat history all stay in the backend.

## Prerequisites

- An existing CWYD deployment (`azd up`) in the **same Entra tenant** as your
  Microsoft 365 account.
- A Microsoft 365 account with Teams. Custom engine agents also work in
  **Copilot Chat without a Microsoft 365 Copilot license**.
- The Teams setting **Upload custom apps** is on. As a tenant admin, go to
  Teams admin center → **Teams apps → Setup policies → Global (Org-wide
  default)** → **Upload custom apps = On**. Also check **Teams apps → Manage
  apps → Org-wide app settings** → custom apps allowed. Or use PowerShell:
  `Set-CsTeamsAppSetupPolicy -Identity Global -AllowSideLoading $true`
  (MicrosoftTeams module). Policy changes can take a few hours to apply.
- The `Microsoft.BotService` resource provider registered on the subscription:
  `az provider register --namespace Microsoft.BotService`.

## 1. Provision

```powershell
azd env set ENABLE_M365_AGENT true
azd provision
```

The app's names, descriptions, accent colour and icons come from the `m365`
section of the selected persona package (`CWYD_PERSONA`; see
[personas/README.md](../personas/README.md)). A persona can also own
`ENABLE_M365_AGENT` and the Azure Bot display name (`M365_AGENT_DISPLAY_NAME`)
in its `deployment.env`.

With the agent enabled, the `postprovision` hook does steps 2–4 for you: it
builds and rolls out the agent image, then publishes the app to your
**Teams org app catalog** and installs it for you through Microsoft Graph.
The first run opens a browser for you to sign in as a **Teams administrator**
and consent to `AppCatalog.ReadWrite.All` and
`TeamsAppInstallation.ReadWriteSelfForUser` (on behalf of the Microsoft Graph
Command Line Tools app). The account is remembered in
`.azure/<AZD_ENV_NAME>/m365-publish-auth.json` (gitignored), so later runs
sign in silently. Each run publishes a new version only when the app names or
descriptions changed (`azd env set M365_AGENT_FORCE_PUBLISH true` forces one,
for example after changing icons; `M365_AGENT_APP_VERSION` pins a version),
and upgrades your install to it. Any copy of the app you uploaded by hand is
removed and replaced by the catalog version.

| Setting | Effect |
|---|---|
| `M365_AGENT_AUTO_PUBLISH=false` | Skip the Teams publish; package and upload by hand (steps 3–4). |
| `M365_AGENT_PUBLISH_DEVICE_CODE=true` | Sign in with a device code instead of a browser window. |
| CI (`CI`, `TF_BUILD`, `GITHUB_ACTIONS` set) | The Teams publish is skipped, because it needs an interactive sign-in. |

The catalog entry is visible to other users only as far as your Teams
**app permission policies** allow. To keep it to yourself, block the app for
everyone else in Teams admin center → **Teams apps → Manage apps**.

To run only the Teams publish (for example after changing branding):

```powershell
azd env get-values | ForEach-Object { $k, $v = $_ -split '=', 2; Set-Item "env:$k" $v.Trim('"') }
$env:PYTHONPATH = "src"
python -m m365_agent.publish
```

This deploys `infra/modules/m365-agent.bicep`:

- `id-bot-<SUFFIX>`: the bot's user-assigned managed identity. Its client ID is the bot's Microsoft App ID.
- `ca-m365agent-<SUFFIX>`: the agent Container App (one always-on replica, public ingress; reachable only through the Application Gateway when `ENABLE_APP_GATEWAY=true`).
- `bot-<SUFFIX>`: the Azure Bot, with the Microsoft Teams and Microsoft 365 channels enabled.

New `azd` outputs: `AZURE_M365_AGENT_BOT_APP_ID`, `AZURE_M365_AGENT_BOT_NAME`,
and `AZURE_M365_AGENT_MESSAGING_ENDPOINT`.

> To add the agent to an existing environment without re-provisioning
> everything, deploy the module directly with
> `az deployment group create --template-file infra/modules/m365-agent.bicep`.
> Pass `solutionSuffix`, `location`, `containerAppsEnvironmentId`,
> `registryLoginServer`, `registryIdentityResourceId` (the shared UAMI),
> `backendUrl`, `frontendUrl` (the public frontend URL, used for citation
> links), and `containerImage`. Then `azd env set` the three outputs
> above.

### Behind the Application Gateway

With `ENABLE_APP_GATEWAY=true` (see [Application Gateway WAF edge](app_gateway_waf.md)),
the agent's Container App is reachable only inside the virtual network. Bot
Service calls `https://<gateway host>/api/messages` instead
(`AZURE_M365_AGENT_MESSAGING_ENDPOINT`), and citation links use the gateway
URL. That route skips the gateway's country filter, because Bot Service calls
from Microsoft datacenters.

Bot Service only calls messaging endpoints with a **publicly trusted
certificate**. With the gateway's default self-signed certificate, the agent
can't receive messages, even though the rest of the app works. Give the
gateway your own domain and certificate to bring the agent back.

## 2. Build and roll out the image

Done by the `postprovision` hook. To roll out agent code changes on their own:

```powershell
.\infra\scripts\post-provision\acr_build_push_update.ps1 -ResourceGroupName "<RESOURCE_GROUP>"
```

The script builds `rag-m365agent` only when `ca-m365agent-<SUFFIX>` exists.
Check it:

```powershell
curl https://ca-m365agent-<SUFFIX>.<ACA_ENV_DOMAIN>/health            # {"status":"ok"}
curl -X POST https://ca-m365agent-<SUFFIX>.<ACA_ENV_DOMAIN>/api/messages  # 401 (Bot token required)
```

Behind the Application Gateway, run the `/health` check from the jumpbox, and
check the public route through the gateway host instead:
`curl -k -X POST https://<gateway host>/api/messages` returns `401` (`-k`
accepts the self-signed certificate).

## 3. Package the app (manual install only)

Only needed when you install by hand (`M365_AGENT_AUTO_PUBLISH=false`).

```powershell
$env:PYTHONPATH = "src"
python -m m365_agent.manifest `
  --bot-app-id (azd env get-value AZURE_M365_AGENT_BOT_APP_ID) `
  --short-name "My Docs Assistant"
```

This writes `dist/m365_agent/cwyd-m365-agent.zip` (gitignored). The ZIP holds
`manifest.json` (schema v1.22, with `bots` in personal scope and
`copilotAgents.customEngineAgents`) and two icons. The manifest template in
`src/m365_agent/app_package/` contains no tenant IDs.

**Branding.** The names (short max 30 characters, full max 100),
descriptions, accent colour, developer name and the two icons (`color.png`,
192×192 and opaque; `outline.png`, 32×32 white on transparent) come from the
selected persona package's `m365` section and `assets/m365/` folder
(`CWYD_PERSONA`, default `default`; see
[personas/README.md](../personas/README.md)). To override them for one package,
pass `--short-name`, `--full-name` and `--icon-dir` (a folder with
`color.png` and `outline.png`), or set `M365_AGENT_SHORT_NAME`,
`M365_AGENT_FULL_NAME` and `M365_AGENT_ICON_DIR` in the azd environment:

```powershell
$env:CWYD_PERSONA = "contoso-hr"   # optional; the default persona otherwise
python -m m365_agent.manifest --bot-app-id (azd env get-value AZURE_M365_AGENT_BOT_APP_ID) `
  --short-name "Contoso HR Assistant" --version 1.0.3
```

The chat header in Teams shows the **Azure Bot display name**. Set it with
`azd env set M365_AGENT_DISPLAY_NAME "<name>"` (Bicep parameter
`m365AgentDisplayName`), or pin it in the persona's `deployment.env`, and
re-provision.

## 4. Install for yourself (manual sideload)

Only needed when you install by hand (`M365_AGENT_AUTO_PUBLISH=false`).

**Recommended: Teams UI.** Uploading through Teams installs the bot for Teams
*and* registers the custom engine agent in Copilot:

1. Open Teams **signed in as the account that will use the agent** and go to **Apps → Manage your apps → Upload an app → Upload a custom app**.
2. Select `cwyd-m365-agent.zip`, then **Add**. A 1:1 chat with the agent opens.

Then open **Microsoft 365 Copilot** *as the same account* (the Copilot icon in
Teams, or `https://m365.cloud.microsoft/chat`). The agent appears under
**Agents** (it can take a few minutes after upload). Uploaded apps are
per-user and per-tenant, so other accounts won't see it.

> `atk validate --package-file <zip>` (Microsoft 365 Agents Toolkit CLI) is
> useful for checking the package. However, `atk install` registered only a
> Copilot title and **no Teams bot installation**, so Copilot timed out after
> 45 seconds without ever calling the bot. Prefer the Teams upload.

**When personal upload is disabled.** If Teams offers only **Submit an app to
your org**, a Teams admin must publish the app: Teams admin center → Teams
apps → Manage apps → the app → **Publish**, then set availability. Org-wide
installs can take up to 24 hours to reach users. To install it immediately for
one user, call Microsoft Graph
`POST /users/{id}/teamwork/installedApps` with
`TeamsAppInstallation.ReadWriteForUser`. To ship a new version, call
`POST /appCatalogs/teamsApps/{id}/appDefinitions` with the ZIP as the body and
`AppCatalog.ReadWrite.All`, then
`POST /users/{id}/teamwork/installedApps/{installId}/upgrade`.

Type `/new` to start a fresh conversation.

### Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Copilot says "The agent may still be processing your request" and the agent log shows no `POST /api/messages` | Teams never called the bot. Check that the Teams channel has `acceptedTerms: true` (set by the Bicep module) and that the app was uploaded through Teams, not only `atk install`. |
| Reply shows `BadSyntax … citation.appearance.abstract exceeds the length limit` | Teams caps citation abstracts at 480 characters; the agent clips them (`m365_agent.citations`). Redeploy the latest image. |
| Clicking a citation opens "Azure Container App - Unavailable" (404) | The link points at the backend's `*.internal.*` address, which only resolves inside the Container Apps environment. Citation links must use the public frontend origin. Check that `ca-m365agent-<SUFFIX>` has `CWYD_M365_AGENT_DOCUMENT_BASE_URL=https://ca-frontend-<SUFFIX>.<ACA_ENV_DOMAIN>` (the gateway URL when the Application Gateway is on; set by `azd provision`), and roll out the latest agent image (step 2). |
| Copilot never answers, and the agent log shows no `POST /api/messages`, with the Application Gateway on | Bot Service rejects the gateway's self-signed certificate. Add your own domain and a publicly trusted certificate; see [Application Gateway WAF edge](app_gateway_waf.md#your-own-domain-and-certificate). |
| Agent not listed in Copilot | Copilot is signed in as a different account or tenant than the one that uploaded the app, or the upload hasn't propagated yet (wait a few minutes). |

To update after changing the manifest, bump `--version` (for example
`1.0.1`), re-package, and upload again. Code changes only need step 2.

## Local testing

```powershell
docker compose -f docker/docker-compose.dev.yml --profile m365-agent up m365-agent
```

The compose service allows anonymous requests, which suits the
[Microsoft 365 Agents Playground](https://learn.microsoft.com/microsoft-365/agents-sdk/test-with-toolkit-project).
Point the playground at `http://localhost:3978/api/messages`, and set
`CWYD_M365_AGENT_BACKEND_URL` to a reachable backend. Set
`CWYD_M365_AGENT_DOCUMENT_BASE_URL` to the origin your browser uses to reach
that backend (or the frontend) so citation links open; when unset, links use
the backend URL.

You can also test end-to-end through Azure Bot Service with **Azure portal →
`bot-<SUFFIX>` → Test in Web Chat**.

## Teardown

```powershell
azd env set ENABLE_M365_AGENT false
azd provision          # or delete bot-<SUFFIX>, ca-m365agent-<SUFFIX>, id-bot-<SUFFIX>
```

Remove the app in Teams under **Apps → Manage your apps**.

## Security and data notes

- **Bot → agent:** every `/api/messages` call needs a Bot Framework JWT whose
  audience is the bot's App ID. Tokens are validated by the Agents SDK, and
  the agent uses no client secrets.
- **Agent → backend:** the agent forwards the caller's Entra object ID
  (`activity.from.aadObjectId`) as `x-ms-client-principal-id`, so Copilot
  chats appear in that user's CWYD history. The CWYD backend already trusts
  this header with public ingress and no Easy Auth. That is a pre-existing
  gap: harden it before wider use, for example with internal ingress for the
  backend or Easy Auth.
- **Document links:** citation links open `GET /api/files/{filename}` on the
  public frontend, which reverse-proxies to the internal-only backend. With
  Easy Auth enabled on the frontend, opening a link requires signing in to
  the deployment's tenant; with it disabled, anyone who has a link can
  download that document. The CWYD web UI has the same exposure.
- **Data path:** Azure Bot Service is a global service. Prompts and answers
  pass through Microsoft 365 and Bot Framework. Review this against
  data-residency requirements.
- **State:** the Copilot→CWYD conversation map lives in agent memory, so a
  restart only drops follow-up context. CWYD history stays the durable record.
