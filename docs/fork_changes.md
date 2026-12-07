---
title: Architecture — upstream baseline and accelerator changes
description: The upstream Chat with Your Data architecture, the changes this accelerator layers on top, and the resulting Azure deployment.
---

[Back to *Chat with your data* README](../README.md)

# Architecture: upstream baseline and accelerator changes

This document starts with the upstream accelerator architecture. It then adds this accelerator's changes in two layers, each with its own architecture view, and ends with the full Azure deployment.

| | |
|---|---|
| **Upstream baseline** | [Azure-Samples/chat-with-your-data-solution-accelerator](https://github.com/Azure-Samples/chat-with-your-data-solution-accelerator) `main` @ `f54ac8f` (2026-12-01) |
| **Accelerator changes** | Release 2.1.0 on top of the baseline |
| **Release detail** | [CHANGELOG.md](../CHANGELOG.md) |

To measure the change set, run
`git diff --shortstat f54ac8f HEAD`.

**How the diagrams are colour-coded:**

- **Blue**: an upstream option this accelerator turns on by default.
- **Orange**: existing component whose behaviour changed.
- **Red**: new in this accelerator.
- **Grey dashed**: no longer deployed.

---

## 1. Baseline: upstream accelerator

Upstream supports two infrastructure flavors (`bicep` and `avm-waf`) and two data modes (`postgresql` and `cosmosdb`). A default `azd up` deploys the `bicep` flavor in `postgresql` mode: three Container Apps, PostgreSQL + pgvector, public endpoints everywhere, and no VNet.

```mermaid
flowchart LR
  U[User browser]
  subgraph RG[Resource group]
    subgraph ACA[Container Apps environment]
      FE[Frontend<br/>React SPA<br/>public ingress] -->|/api/* + SSE| BE[Backend API<br/>FastAPI<br/>public ingress<br/>langgraph orchestrator]
      FN[Ingestion functions<br/>public ingress<br/>anonymous HTTP routes]
    end
    BE --> FDRY[Foundry<br/>gpt-5.4-mini<br/>gpt-5-mini reasoning<br/>text-embedding-3-small]
    BE --> CS[Content Safety]
    BE --> SPX[Speech]
    BE --> PG[(PostgreSQL + pgvector<br/>index + chat history)]
    BE --> ST[(Storage<br/>blobs + queues)]
    ST --> EG[Event Grid] --> FN
    FN --> FDRY
    FN --> PG
    ACR[Container Registry] -.image pull.-> ACA
    MI[Managed identity + RBAC] -.-> FDRY & PG & ST
    LAW[Log Analytics]
  end
  U -->|HTTPS| FE
  U -.->|backend also reachable directly| BE
  U -.->|Function app also reachable directly| FN
```

| Concern | Baseline behaviour |
|---|---|
| Entry points | Frontend, backend **and** Function app (anonymous HTTP routes) all have public ingress; sign-in is a manual post-deployment script (`setup_auth`: browser MSAL sign-in and Easy Auth on the backend) |
| Retrieval and history | PostgreSQL + pgvector, using the `langgraph` orchestrator |
| Models | `gpt-5.4-mini` chat, `gpt-5-mini` reasoning, `text-embedding-3-small` |
| Network | Public endpoints, no VNet |
| Identity | One user-assigned managed identity with RBAC; no app secrets |
| Deployment | `azd up` prints the remaining manual steps (ACR build, post-deployment setup, sign-in setup) |

---

## 2. Layer 1: deployment defaults (configuration only)

This layer adds no new code. The accelerator changes the defaults in [infra/main.bicep](../infra/main.bicep) and [infra/main.parameters.json](../infra/main.parameters.json), so a plain `azd up` deploys the WAF-aligned topology that upstream already supports.

| Parameter | Upstream default | Accelerator default | Architectural effect |
|---|---|---|---|
| `deploymentFlavor` | `bicep` | `avm-waf` | Uses the Azure Verified Modules flavor |
| `enablePrivateNetworking` | `false` | `true` | Adds a VNet (5 subnets), NSGs, 7 private endpoints, 9 private DNS zones, Bastion, and a jumpbox VM |
| `databaseType` | `postgresql` | `cosmosdb` | Replaces PostgreSQL with AI Search (Foundry IQ knowledge base) and Cosmos DB; the orchestrator becomes `agent_framework` |
| `enableMonitoring` | `false` | `true` | Adds Application Insights and diagnostic settings on every resource |
| `enableScalability` (env default) | `false` | `true` | Uses higher SKUs and autoscaling |
| Chat model | `gpt-5.4-mini` + `gpt-5-mini` reasoning | `gpt-5.6-sol` only | Single chat deployment; the reasoning model and its `reasoningModel*` parameters are removed |

```mermaid
flowchart LR
  U[User browser]
  subgraph RG[Resource group]
    subgraph VNET[VNet + NSGs + private DNS zones]
      subgraph ACA[Container Apps environment]
        FE[Frontend<br/>public ingress] -->|/api/*| BE[Backend API<br/>public ingress<br/>agent_framework orchestrator]
        FN[Ingestion functions]
      end
      PE[Private endpoints]
      JB[Jumpbox VM] --- BAS[Bastion]
    end
    BE --> PE
    FN --> PE
    PE --> FDRY[Foundry<br/>gpt-5.6-sol<br/>text-embedding-3-small<br/>Foundry IQ]
    PE --> CS[Content Safety]
    PE --> COS[(Cosmos DB<br/>chat history)]
    PE --> ST[(Storage)]
    PE --> ACR[Container Registry]
    BE --> SRCH[AI Search<br/>knowledge base]
    FN --> SRCH
    BE --> SPX[Speech]
    ST --> EG[Event Grid] --> FN
    MON[Log Analytics +<br/>Application Insights]
    PG[(PostgreSQL + pgvector)]
    REAS[gpt-5-mini reasoning]
  end
  U -->|HTTPS| FE
  classDef on fill:#CFE4FA,stroke:#0078D4,stroke-width:3px
  classDef changed fill:#FFF4CE,stroke:#F7630C,stroke-width:3px
  classDef removed fill:#F3F2F1,stroke:#8a8886,stroke-dasharray:5 5,color:#8a8886
  class PE,JB,BAS,COS,SRCH,MON on
  class FDRY,BE changed
  class PG,REAS removed
  style VNET stroke:#0078D4,stroke-width:3px
```

---

## 3. Layer 2: new capabilities built in this accelerator

This layer adds new code and infrastructure on top of Layer 1.

| # | Capability | Architectural change | Where |
|---|---|---|---|
| 1 | **Microsoft 365 Copilot custom engine agent** | Adds an Azure Bot (F0, `UserAssignedMSI`, no secrets), a bot identity, Teams and Microsoft 365 channels, and a new `ca-m365agent` Container App. The agent is a thin client of the backend `POST /api/conversation` SSE stream. It deploys only when `enableM365Agent` is set. | [src/m365_agent/](../src/m365_agent/), [infra/modules/m365-agent.bicep](../infra/modules/m365-agent.bicep), [m365_copilot_agent.md](m365_copilot_agent.md) |
| 2 | **Entra ID sign-in and a private backend** | Container Apps Easy Auth on the frontend, controlled by `enableEasyAuth` (on by default) and configured by `azd up`. The backend ingress becomes **internal-only**, and the frontend reverse-proxies `/api/*` server-side, streaming SSE and large uploads. The backend keeps upstream's API identity check (`AZURE_REQUIRE_ADMIN_AUTH`), switched on and off with sign-in. Upstream's manual `setup_auth` script and browser MSAL sign-in, which protect its public backend, aren't needed and aren't included. | [frontend_app.py](../src/frontend/frontend_app.py), [configure_easy_auth.ps1](../infra/scripts/post-provision/configure_easy_auth.ps1), [authentication_setup.md](authentication_setup.md) |
| 3 | **Domain-restricted web search** | The `agent_framework` orchestrator can ground on the Foundry-hosted web search tool, limited to `webSearchAllowedDomains`. Results use the shared citation formatter. | [agent_framework.py](../src/backend/core/providers/orchestrators/agent_framework.py), [citations.py](../src/backend/core/tools/citations.py) |
| 4 | **Persona packages and prompt** | Everything user-facing comes from one folder, `personas/<CWYD_PERSONA>/`: the assistant's identity in the default system prompt, the web app's branding, greeting and starter questions, the AI Office, the Microsoft 365 app branding, and persona-owned azd settings (applied by the `preprovision` hook). The web app and images bake the persona in at build time. The default prompt also asks clarifying questions instead of rewriting a pasted letter. | [personas/README.md](../personas/README.md), [persona.py](../src/backend/core/persona.py), [definitions.py](../src/backend/core/agents/definitions.py) |
| 5 | **Large-file ingestion and live status** | The upload cap rises from 50 to 200 MiB. Raw bytes go to Document Intelligence, which fixes out-of-memory failures on large PDFs. The backend is sized at 1 vCPU / 2 GiB and the functions app at 2 vCPU / 4 GiB. A new ingestion status API drives animated pipeline cards. | [ingestion_status.py](../src/functions/core/ingestion_status.py), [document_intelligence_parser.py](../src/functions/core/parsers/document_intelligence_parser.py) |
| 6 | **Automated `azd up`** | A `postprovision` hook replaces the printed manual steps. It runs these steps automatically:<ul><li>configures Easy Auth and the Admin app role, before any new image goes live</li><li>builds the images in ACR and rolls out new revisions</li><li>runs the post-deployment setup</li><li>publishes the Microsoft 365 app to the Teams org catalog and installs it for the signed-in user</li></ul> | [azure.yaml](../azure.yaml), [azd_postprovision.ps1](../infra/scripts/post-provision/azd_postprovision.ps1) |
| 7 | **Private, queue-only ingestion Function app** | The Function app ingress becomes **internal-only**. Ingress stays enabled because Functions on Container Apps needs it for event-driven autoscaling. The unused anonymous HTTP routes (`add_url`, `batch_start`, `search_skill`, `health`) are removed, so the app runs only its queue triggers. The backend admin routes already run the shared ingestion code in-process. A unit test fails if an HTTP trigger is registered again. | [function_app.py](../src/functions/function_app.py), [infra/avm/main.bicep](../infra/avm/main.bicep), [test_function_app.py](../tests/functions/test_function_app.py) |
| 8 | **Admin console limited to the Admin role** | Every `/api/admin` route (document ingestion and deletion, configuration including the agent instructions) requires the Entra **Admin** app role from the Easy Auth principal: `401` without sign-in, `403` without the role. Other signed-in users can still chat. The web app shows the Admin entry only to admins and an "Admin access required" page to anyone else who opens an admin link. The Easy Auth hook adds the role and makes the deploying user the first admin. The frontend proxy forwards identity headers only while `EASY_AUTH_ENABLED` is true. | [dependencies.py](../src/backend/dependencies.py), [AdminAccessGate.tsx](../src/frontend/src/pages/admin/AdminAccessGate.tsx), [authentication_setup.md](authentication_setup.md#admin-role) |
| 9 | **Application Gateway WAF edge (opt-in)** | `enableAppGateway` (`ENABLE_APP_GATEWAY`, off by default) adds Application Gateway WAF v2 in a new `appgateway` subnet: a public IP with a DNS label, WAF policies (Default Rule Set 2.1 + Bot Manager 1.1, Prevention mode; narrow exclusions for chat text, the admin prompts and the bot route) and an HTTP-to-HTTPS redirect. The Container Apps environment becomes **internal**, with its default domain resolved by a private DNS zone in the VNet, so the gateway is the only way in from the internet. It routes `/*` to the frontend and `/api/messages` to the M365 agent, never to the backend. A `preprovision` hook creates a self-signed listener certificate unless you bring your own, and the Easy Auth hook trusts the gateway's forwarded host. | [app-gateway.bicep](../infra/modules/app-gateway.bicep), [ensure_app_gateway_certificate.ps1](../infra/scripts/pre-provision/ensure_app_gateway_certificate.ps1), [app_gateway_waf.md](app_gateway_waf.md) |

```mermaid
flowchart LR
  U[User browser]
  ENTRA[Entra ID<br/>Easy Auth sign-in]
  M365[M365 Copilot Chat / Teams]
  subgraph RG[Resource group]
    BOT[Azure Bot F0<br/>UserAssignedMSI] -->|/api/messages| AGW
    subgraph VNET[VNet + NSGs + private DNS zones]
      AGW[Application Gateway WAF v2<br/>appgateway subnet · opt-in] -->|/api/messages| AG
      subgraph ACA[Container Apps environment · internal]
        FE[Frontend + /api proxy<br/>persona UI · AI Office view] -->|/api/*| BE[Backend API<br/>internal only<br/>agent_framework · persona prompt]
        AG[M365 agent<br/>ca-m365agent] -->|/api/conversation SSE| BE
        FN[Ingestion functions<br/>internal only · queue triggers<br/>200 MiB · live status]
      end
      PE[Private endpoints]
      JB[Jumpbox VM] --- BAS[Bastion]
    end
    BE --> PE
    FN --> PE
    PE --> FDRY[Foundry<br/>gpt-5.6-sol<br/>text-embedding-3-small<br/>Foundry IQ]
    BE --> WEB[Foundry web search<br/>allow-listed domains]
    PE --> CS[Content Safety]
    PE --> COS[(Cosmos DB<br/>chat history)]
    PE --> ST[(Storage)]
    PE --> ACR[Container Registry]
    BE --> SRCH[AI Search<br/>knowledge base]
    FN --> SRCH
    BE --> SPX[Speech]
    ST --> EG[Event Grid] --> FN
    MON[Log Analytics +<br/>Application Insights]
  end
  U -->|HTTPS| AGW
  AGW -->|/*| FE
  ENTRA -.sign-in.-> FE
  M365 --> BOT
  classDef new fill:#FDE7E9,stroke:#D13438,stroke-width:3px
  classDef changed fill:#FFF4CE,stroke:#F7630C,stroke-width:3px
  class BOT,AG,ENTRA,WEB,AGW new
  class FE,BE,FN changed
```

### Net topology change: baseline vs. Layers 1 + 2

| Area | Baseline (upstream default) | Accelerator |
|---|---|---|
| Entry points | Frontend, backend and Function app all public | Frontend (Entra sign-in) and M365 agent only, behind an Application Gateway WAF when `enableAppGateway` is on (the Container Apps environment is then internal); backend and Function app internal |
| Channels | Web app | Web app + Microsoft 365 Copilot Chat / Teams |
| Retrieval and history | PostgreSQL + pgvector | AI Search (Foundry IQ knowledge base) + Cosmos DB, plus optional domain-restricted web search |
| Orchestrator | `langgraph` | `agent_framework` |
| Models | `gpt-5.4-mini` + `gpt-5-mini` reasoning + embeddings | `gpt-5.6-sol` + embeddings |
| Network | Public endpoints, no VNet | VNet (5 subnets), 7 private endpoints, 9 private DNS zones, Bastion + jumpbox; with the gateway, an `appgateway` subnet and a private DNS zone for the internal Container Apps environment |
| Monitoring | Log Analytics only | Log Analytics + Application Insights + diagnostics |
| Deployment | Manual post-deploy scripts | Fully automated `postprovision` hook |

---

## 4. Resulting Azure deployment (everything in the resource group)

This diagram comes from the live inventory of a deployment of this accelerator with the Application Gateway edge turned on, taken with Azure Resource Graph. It covers 79 resources in the solution resource group and 1 (an internal load balancer) in the Container Apps-managed `-infra` group.

Badges mark the differences from upstream:

- **NEW**: added by this accelerator (Layer 2).
- **CHANGED**: behaviour changed (Layer 1 or 2).
- **ON BY DEFAULT**: an upstream option this accelerator turns on (Layer 1).

Environment-specific names are replaced with the `<SUFFIX>` and `<RESOURCE_GROUP>` placeholders.

![Azure deployment diagram](images/azure-deployment.svg)

To edit the diagram, open [images/azure-deployment.excalidraw](images/azure-deployment.excalidraw) at <https://aka.ms/excalidraw>.

For the monthly cost of this deployment, line by line and including the gateway, see the [bill of materials](bom.md).

The diagram also shows two things about the deployment itself:

- **AI Search and Speech still accept public network traffic.** The `avm-waf` flavor gives them no private endpoints. Foundry has a private endpoint but also keeps public access.
- **Some resources are unused in `cosmosdb` mode.** The `privatelink.postgres.database.azure.com` zone and the `webserverfarm` subnet are created but not used.

---

## 5. Other changes (no architecture impact)

- **Frontend experience:**
  - Persona-driven branding: product name, logo, favicon, brand colours, empty-chat greeting and starter questions ([personas/README.md](../personas/README.md)).
  - Starter suggestion pills and **Try these next** cards.
  - Inline citation superscripts that open the citation side panel.
  - Multi-line message input.
  - An animated tool-trace dialog with end-to-end latency.
  - A floating release-version badge.
  - The **AI Office** view ([src/frontend/src/pages/office/](../src/frontend/src/pages/office/)), with its cast, signage and lines from the persona.
  - The admin **Data set** page now shows the web search allowed domains.
- **Removed:**
  - Leftover `gpt-5.1` / `gpt-5-mini` references in infra, docs, and tests.
  - The `AZURE_OPENAI_REASONING_DEPLOYMENT` output.
- **Build:** the frontend Docker image pins npm 11 in its install stages.
- **Docs:**
  - New: [m365_copilot_agent.md](m365_copilot_agent.md), [app_gateway_waf.md](app_gateway_waf.md) and [CHANGELOG.md](../CHANGELOG.md).
  - Updated for the new defaults: deployment, authentication, admin, ingestion, model configuration, and quota guides.
- **Tests:**
  - [tests/m365_agent/](../tests/m365_agent/)
  - Persona packages: every folder under `personas/` is validated by the web app and backend suites
  - The AI Office view
  - Ingestion status
  - Web search
  - The postprovision hook
  - The preprovision hook (gateway certificate) and the Easy Auth hook behind the gateway
  - An opt-in smoke suite for the gateway edge ([tests/smoke/test_app_gateway_edge.py](../tests/smoke/test_app_gateway_edge.py))
