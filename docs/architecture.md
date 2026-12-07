---
title: Architecture overview
description: How Chat with Your Data is composed on Azure Container Apps, Azure AI Foundry, and a pluggable retrieval layer, with web and Microsoft 365 channels.
ms.date: 2026-12-07
ms.topic: overview
---

[Back to *Chat with your data* README](../README.md)

![Supporting documentation](images/supportingDocuments.png)

## Overview

Chat with Your Data grounds a chat assistant in your own documents. Users ask questions in the web app, or in Microsoft 365 Copilot Chat and Teams; the backend retrieves the most relevant passages from an indexed corpus, and Azure AI Foundry generates an answer with inline citations back to the source documents. Everything runs on Azure Container Apps and authenticates with a managed identity, so there are no application secrets to store or rotate.

For what this accelerator adds to the upstream solution, layer by layer, and the full inventory of a deployment, see [Architecture: upstream baseline and accelerator changes](fork_changes.md).

## System architecture

```mermaid
flowchart LR
  U[User browser] -->|HTTPS| AGW[Application Gateway WAF v2<br/>optional edge]
  U -.->|without the gateway| FE
  ENTRA[Microsoft Entra ID] -.sign-in.-> FE
  M365[Microsoft 365 Copilot Chat<br/>and Teams<br/>optional] --> BOT[Azure Bot<br/>optional]
  AGW --> FE[Web app<br/>React SPA + /api proxy]
  BOT -->|/api/messages| AG
  subgraph ACA[Azure Container Apps environment]
    FE
    BE[Backend API<br/>FastAPI · internal]
    FN[Ingestion worker<br/>Azure Functions · internal]
    AG[Microsoft 365 agent<br/>optional]
  end
  FE -->|/api/* + SSE| BE
  AG -->|/api/conversation SSE| BE
  BE --> FDRY[Azure AI Foundry<br/>models · Foundry IQ ·<br/>Document Intelligence]
  BE --> CS[Content Safety]
  BE --> SPX[Speech]
  BE -->|upload + enqueue| STORE[(Azure Storage<br/>blobs + queues)]
  STORE -->|queue trigger| FN
  STORE -.optional Event Grid.-> FN
  FN --> FDRY
  subgraph STORES[Retrieval + chat history: deploy-time choice]
    direction TB
    SEARCH[Azure AI Search<br/>knowledge base index]
    COSMOS[(Cosmos DB<br/>chat history + audit logs)]
    PG[(PostgreSQL + pgvector<br/>index, chat history + audit logs)]
  end
  BE -->|databaseType = cosmosdb| SEARCH
  BE -->|databaseType = cosmosdb| COSMOS
  BE -->|databaseType = postgresql| PG
  FN -->|index write| SEARCH
  FN -->|index write| PG
  MI[User-assigned managed identity + RBAC] -.-> FDRY
  MI -.-> SEARCH
  MI -.-> PG
  MI -.-> STORE
  MI -.-> CS
  MI -.-> SPX
  MI -.-> ACR[Container Registry]
  ACR -.image pull.-> ACA
```

With the default WAF-aligned topology, the data-plane services sit behind private endpoints in a virtual network, and Azure Bastion with a jumpbox VM provides in-network administration. The diagram leaves the network out for readability; see the [deployment diagram](fork_changes.md#4-resulting-azure-deployment-everything-in-the-resource-group).

## How it works

1. A user signs in to the web app with Microsoft Entra ID (Container Apps Easy Auth) and asks a question.
2. The web app forwards the request through its `/api` proxy to the internal backend, with the signed-in identity.
3. The orchestrator retrieves the most relevant passages from the index, screens the prompt with Content Safety, and grounds the model on the retrieved context.
4. The backend streams typed Server-Sent Events back to the browser: `reasoning`, `tool`, `answer`, `citation` and `error`. See [Streaming responses](streaming_responses.md).
5. The web app renders the answer with inline citations, a collapsible reasoning panel and a trace of each tool call. The **AI Office** view acts the same events out in an animated office.
6. In Microsoft 365 Copilot Chat or Teams, the Microsoft 365 agent sends the same request to the backend and turns the events into a reply with citations. See [Microsoft 365 Copilot custom engine agent](m365_copilot_agent.md).

Ingestion runs separately. Uploaded files and web pages are stored in Blob Storage and queued; the ingestion worker parses them (Document Intelligence for PDFs and Office documents), chunks and embeds them, and writes the chunks to the index. The admin **Ingest data** page shows a live pipeline card for each document. See [Document ingestion](document_ingestion.md).

## Runtime components

| Service | Technology | Responsibility |
|---------|------------|----------------|
| Web app | React and Vite, served by a small Python reverse proxy | Chat UI, citations, reasoning and trace panels, the AI Office view, and the admin pages. Proxies `/api/*` to the backend and forwards the signed-in identity only while sign-in is on. |
| Backend API | FastAPI | Chat, chat history, admin, ingestion status, speech token, file streaming, and health endpoints. Runs headless, with internal-only ingress. |
| Ingestion worker | Azure Functions on Container Apps | Parses, chunks, embeds, and indexes uploaded documents and URLs from its queue triggers. Internal-only ingress, no HTTP routes. |
| Microsoft 365 agent (optional) | Microsoft 365 Agents SDK | Bridges Microsoft 365 Copilot Chat and Teams to the backend's conversation API. Deployed when `ENABLE_M365_AGENT` is `true`. |

All user-facing names, branding, starter questions and AI Office copy come from a [persona package](../personas/README.md), baked into the images at build time. See [Local development](LocalDevelopmentSetup.md) for how the services run together on your machine.

## Data modes

The data platform is chosen once, at deployment time, with the `DATABASE_TYPE` setting (`databaseType` parameter). It cannot be changed after deployment.

| Mode | Retrieval index | Chat history |
|------|-----------------|--------------|
| `cosmosdb` (default) | Azure AI Search | Azure Cosmos DB |
| `postgresql` | PostgreSQL with the `pgvector` extension | PostgreSQL |

In `cosmosdb` mode, retrieval uses an Azure AI Search index and an Azure AI Foundry knowledge base. In `postgresql` mode, a single PostgreSQL Flexible Server holds both the vector index and the chat history, and no Azure AI Search resource is deployed. See [Chat history](chat_history.md) and [PostgreSQL](postgreSQL.md) for the storage details.

## Orchestrators

Chat answers are produced by an orchestrator. Two ship with the application, and both return grounded answers with inline citations back to the source documents.

| Orchestrator | Retrieval approach |
|--------------|--------------------|
| `agent_framework` | Delegates to an Azure AI Foundry agent. In `cosmosdb` mode it grounds through the Azure AI Foundry knowledge base (Foundry IQ) over the Azure AI Search index; in `postgresql` mode it grounds app-side over the `pgvector` index. It can also cite allow-listed websites through the Foundry web search tool (`CWYD_WEB_SEARCH_ALLOWED_DOMAINS`). |
| `langgraph` | Runs an application-owned retrieval pipeline and works the same way on either index store. |

Either orchestrator runs against either data mode. At deployment time, `azd up` sets the default orchestrator from the `databaseType` choice: `postgresql` selects `langgraph`, and `cosmosdb` selects `agent_framework`. An admin can switch orchestrators at runtime from the admin Configuration page without redeploying. See [Admin and configuration](admin.md#configuration).

## Provisioned resources

The always-on set includes the managed identity, the Azure AI Foundry account and project, Content Safety, Speech, Storage, the Container Apps environment and its apps, the container registry, and the search or database resources. The default WAF-aligned topology adds monitoring (Log Analytics and Application Insights), a virtual network with private endpoints and private DNS zones, Azure Bastion and a jumpbox VM. The Microsoft 365 agent adds an Azure Bot and its Container App, and the Application Gateway edge adds the gateway, its public IP, WAF policies, a dedicated subnet, and a private DNS zone for the internal Container Apps environment. With everything turned on, a deployment has about 80 resources. See [Customizing azd parameters](customizing_azd_parameters.md) for the options and the [bill of materials](bom.md) for a worked cost estimate.

## Security posture

A single user-assigned managed identity holds every role assignment the workload needs, and application configuration is passed as environment variables rather than stored in a secret store. See [Managed identity and RBAC](managed_identity.md) for details.

- **Sign-in.** `azd up` turns on Microsoft Entra ID sign-in for the web app (`ENABLE_EASY_AUTH`). The admin console and the `/api/admin` API require the Entra **Admin** app role; everyone else who signs in can chat. While sign-in is on, the backend also rejects any API call that doesn't carry a signed-in identity. See [Authentication setup](authentication_setup.md).
- **Ingress.** The web app is the only entry point for browsers. The backend API and the ingestion worker have internal-only ingress, and the web app reverse-proxies `/api/*` to the backend. With `ENABLE_APP_GATEWAY=true`, the Container Apps environment is internal too, and an Application Gateway WAF v2 is the only way in from the internet; it routes to the web app and to the Microsoft 365 agent's `/api/messages`, never to the backend API. See [Application Gateway WAF edge](app_gateway_waf.md).
- **Audit.** Admin actions (configuration changes and document uploads, URL ingests, reprocess runs and deletions) and user actions such as deleted chats are written to audit logs; the admin **Activity log** page lists the latest admin actions. See [Admin and configuration](admin.md).

## Related documentation

* [Architecture: upstream baseline and accelerator changes](fork_changes.md)
* [Deploy with azd](DeploymentGuide.md)
* [Authentication setup](authentication_setup.md)
* [Application Gateway WAF edge](app_gateway_waf.md)
* [Microsoft 365 Copilot custom engine agent](m365_copilot_agent.md)
* [Document ingestion](document_ingestion.md)
* [Streaming answers and citations](streaming_responses.md)
* [Admin and configuration](admin.md)
* [Persona packages](../personas/README.md)
