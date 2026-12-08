---
title: Customizing azd parameters
description: Override the deployment parameters for Chat with Your Data before running azd up.
ms.date: 2026-12-08
ms.topic: reference
---

[Back to *Chat with your data* README](../README.md)

![Supporting documentation](images/supportingDocuments.png)

## Overview

By default the deployment uses your environment name as a prefix to keep Azure resource names unique. The parameters below show their default values; you only need to set a parameter when you want to change it.

`azd up` prompts you only for values that are unset and have no default, such as the environment name and the deployment region. Every other parameter listed below ships with a safe default (shown in the tables) and is used unless you override it. To override any parameter, run `azd env set <NAME> <VALUE>` before `azd up`. On the first `azd` command you are prompted for the environment name; choose a 3–16 character alphanumeric name.

## Core configuration

| Name | Type | Default | Purpose |
|------|------|---------|---------|
| `AZURE_ENV_NAME` | string | (prompted) | Environment name prefix for all resources (3–16 alphanumeric characters). |
| `AZURE_LOCATION` | string | (prompted) | Region for the resource group and the non-AI resources: `australiaeast`, `eastus2`, `japaneast`, `malaysiawest` or `uksouth`. `malaysiawest` offers no AI services, so pair it with `AZURE_AI_SERVICE_LOCATION=southeastasia`. |
| `DEPLOYMENT_FLAVOR` | string | `avm-waf` | Infrastructure flavor: `avm-waf` (Azure Verified Modules, WAF-aligned), `avm` (Azure Verified Modules, not WAF-aligned) or `bicep` (plain Bicep). See [Choose the deployment topology](DeploymentGuide.md#31-choose-the-deployment-topology-optional). |

## Persona

| Name | Type | Default | Purpose |
|------|------|---------|---------|
| `CWYD_PERSONA` | string | `default` | Persona package (`personas/<id>/`) for this deployment: the assistant's name and prompt identity, the web app branding and starter questions, the AI Office, and the Microsoft 365 app branding. `azd up` builds the images for it, and the preprovision hook applies the deployment settings it owns. See [Persona packages](../personas/README.md). |

A persona can own any parameter on this page by listing it in its `deployment.env`; the preprovision hook then writes the persona's value into the azd environment before every provision, replacing a different value.

## Database

The database type is chosen once and is locked after deployment. It sets both the chat-history store and the retrieval index.

| Name | Type | Default | Purpose |
|------|------|---------|---------|
| `DATABASE_TYPE` | string | `cosmosdb` | `cosmosdb` (Cosmos DB + Azure AI Search) or `postgresql` (PostgreSQL Flexible Server + pgvector; Azure AI Search isn't deployed). |

See [Chat history](chat_history.md) and [PostgreSQL](postgreSQL.md).

## Azure AI Foundry models

| Name | Type | Default | Purpose |
|------|------|---------|---------|
| `AZURE_AI_SERVICE_LOCATION` | string | (prompted) | Region for Azure AI Services and Foundry, restricted to regions that offer the chat model as GlobalStandard: `australiaeast`, `canadaeast`, `eastus2`, `japaneast`, `koreacentral`, `polandcentral`, `southeastasia`, `swedencentral`, `switzerlandnorth`, `uaenorth`, `uksouth` or `westus3`. In `southeastasia`, also set `AZURE_EMBEDDING_MODEL_DEPLOYMENT_TYPE=GlobalStandard`. |
| `AZURE_GPT_MODEL_NAME` | string | `gpt-5.6-sol` | Chat model name. |
| `AZURE_GPT_MODEL_VERSION` | string | `2026-07-09` | Chat model version. |
| `AZURE_GPT_MODEL_DEPLOYMENT_TYPE` | string | `GlobalStandard` | Chat model deployment type. |
| `AZURE_GPT_MODEL_CAPACITY` | integer | `50` | Chat model capacity (TPM, thousands). |
| `AZURE_EMBEDDING_MODEL_NAME` | string | `text-embedding-3-small` | Embedding model name. |
| `AZURE_EMBEDDING_MODEL_VERSION` | string | `1` | Embedding model version. |
| `AZURE_EMBEDDING_MODEL_DEPLOYMENT_TYPE` | string | `Standard` | Embedding model deployment type. |
| `AZURE_EMBEDDING_MODEL_CAPACITY` | integer | `100` | Embedding model capacity (TPM, thousands). |
| `AZURE_OPENAI_API_VERSION` | string | `2025-01-01-preview` | API version for chat and embedding calls. |
| `AZURE_AI_AGENT_API_VERSION` | string | `2025-05-01` | API version for the Foundry agent runtime. |

See [Model configuration](model_configuration.md) and [Model quota settings](azure_openai_model_quota_settings.md).

## Ingestion

| Name | Type | Default | Purpose |
|------|------|---------|---------|
| `INGESTION_TRIGGER` | string | `direct_enqueue` | How ingestion starts: `direct_enqueue` (admin uploads enqueue work) or `event_grid` (blob events trigger ingestion). |

See [Document ingestion](document_ingestion.md).

## Web search

| Name | Type | Default | Purpose |
|------|------|---------|---------|
| `CWYD_WEB_SEARCH_ALLOWED_DOMAINS` | string | (empty) | Comma-separated domains the `agent_framework` orchestrator may search and cite alongside your documents, for example `learn.microsoft.com,www.contoso.com`. Results from any other site are never returned. Empty turns web search off. The `langgraph` orchestrator ignores this setting. |

The admin **Data set** page shows the allowed domains. A persona package can set them in its `deployment.env`.

## Sign-in and Microsoft 365

| Name | Type | Default | Purpose |
|------|------|---------|---------|
| `ENABLE_EASY_AUTH` | boolean | `true` | Microsoft Entra ID sign-in (Container Apps built-in auth) on the web app, with the **Admin** app role for the admin pages. The postprovision hook configures it and makes you the first admin. Set it to `false` to skip sign-in, for example when the tenant restricts app registration creation. See [Authentication setup](authentication_setup.md). |
| `ENABLE_M365_AGENT` | boolean | `false` | Add the Microsoft 365 Copilot and Teams custom engine agent: an Azure Bot and the agent's Container App. The postprovision hook publishes the app to your Teams app catalog and installs it for you. See [Microsoft 365 Copilot custom engine agent](m365_copilot_agent.md). |
| `M365_AGENT_DISPLAY_NAME` | string | `Chat With Your Data` | Display name of the Azure Bot when `ENABLE_M365_AGENT` is `true`. A persona package can set it. |

## Reliability and security

These flags align the deployment with the Well-Architected Framework. Monitoring, scalability and private networking are on by default; for a lighter development deployment, see [Choose the deployment topology](DeploymentGuide.md#31-choose-the-deployment-topology-optional).

| Name | Type | Default | Purpose |
|------|------|---------|---------|
| `ENABLE_TELEMETRY` | boolean | `true` | Send anonymized module usage telemetry. |
| `ENABLE_MONITORING` | boolean | `true` | Deploy Log Analytics and Application Insights and wire diagnostic settings. |
| `LOG_ANALYTICS_RETENTION_DAYS` | integer | `365` | Days the Log Analytics workspace keeps logs available to query (30-730): Application Insights telemetry, container logs and resource diagnostic logs. Applies only to a workspace the deployment creates. Retention beyond the included period (31 days, or 90 for Application Insights telemetry) is billed per GB. |
| `ENABLE_SCALABILITY` | boolean | `true` | Higher SKUs and autoscale on Container Apps, Azure AI Search, and PostgreSQL. |
| `ENABLE_REDUNDANCY` | boolean | `false` | Zone-redundant and paired-region failover on the data and compute resources. |
| `ENABLE_PRIVATE_NETWORKING` | boolean | `true` | Deploy a virtual network, private endpoints, and Bastion, and disable public network access on data-plane resources. |
| `AZURE_ENV_VM_ADMIN_USERNAME` | string | `testvmuser` | Jumpbox VM admin username (used when private networking is enabled). |
| `AZURE_ENV_VM_ADMIN_PASSWORD` | string | (derived) | Jumpbox VM admin password (used when private networking is enabled). When unset, it's derived from the subscription and the environment name, so set your own. |
| `AZURE_ENV_JUMPBOX_SIZE` | string | `Standard_D2s_v5` | Jumpbox VM size (used when private networking is enabled). |

## Application Gateway WAF edge

An optional Application Gateway WAF v2 in front of the app. Turning it on makes the Container Apps environment internal, so the gateway is the only way in from the internet. It needs the `avm` or `avm-waf` flavor and `ENABLE_PRIVATE_NETWORKING=true`. See [Application Gateway WAF edge](app_gateway_waf.md), including how to turn it on for an existing deployment.

| Name | Type | Default | Purpose |
|------|------|---------|---------|
| `ENABLE_APP_GATEWAY` | boolean | `false` | Deploy the gateway and make the Container Apps environment internal. |
| `APP_GATEWAY_WAF_MODE` | string | `Prevention` | `Prevention` blocks matching requests; `Detection` only logs them. |
| `APP_GATEWAY_HOSTNAME` | string | (empty) | Your own host name. Needs your own certificate and a DNS CNAME record. Empty uses `<label>.<REGION>.cloudapp.azure.com`. |
| `APP_GATEWAY_DNS_LABEL` | string | (derived) | DNS label (`<label>`) of the gateway's public IP. Derived once from the solution suffix and saved by the preprovision hook. |
| `APP_GATEWAY_CERT_PFX_PATH` | string | (empty) | Path to your own PFX certificate. Empty generates a self-signed certificate. |
| `APP_GATEWAY_CERT_PASSWORD` | string | (generated) | Password of your PFX; generated for the self-signed certificate. |
| `APP_GATEWAY_ALLOWED_COUNTRY_CODES` | string | (empty) | Comma-separated ISO country codes allowed to reach the app, for example `MY`. Empty allows every country. |
| `ENABLE_APP_GATEWAY_DDOS_PROTECTION` | boolean | `false` | Attach Azure DDoS IP Protection to the gateway's public IP. |
| `APP_GATEWAY_MIN_CAPACITY` | integer | `1` | Minimum gateway instances (0-10). Each reserved instance keeps capacity warm for traffic spikes and is billed as 10 capacity units even when idle; `0` bills only the capacity units used. The autoscale maximum is 10 with `ENABLE_SCALABILITY=true`, otherwise 3 or this value if higher. |

## Bring your own resources

To reuse existing resources instead of provisioning new ones, set the matching resource ID. Leave a value empty to have the deployment create the resource.

| Name | Type | Default | Purpose |
|------|------|---------|---------|
| `AZURE_ENV_LOG_ANALYTICS_WORKSPACE_ID` | string | (empty) | Resource ID of an existing Log Analytics workspace. |
| `AZURE_EXISTING_AIPROJECT_RESOURCE_ID` | string | (empty) | Resource ID of an existing AI Foundry project. |

## How to set a parameter

Set a parameter before `azd up`:

```bash
azd env set <NAME> <VALUE>
```

### Examples

Set the deployment region:

```bash
azd env set AZURE_LOCATION eastus2
```

Deploy in PostgreSQL mode:

```bash
azd env set DATABASE_TYPE postgresql
```

Deploy a lighter development topology without the private network:

```bash
azd env set ENABLE_PRIVATE_NETWORKING false
azd env set ENABLE_SCALABILITY false
```

Let the assistant search and cite allow-listed websites:

```bash
azd env set CWYD_WEB_SEARCH_ALLOWED_DOMAINS learn.microsoft.com
```

Add the Microsoft 365 Copilot and Teams agent:

```bash
azd env set ENABLE_M365_AGENT true
```

## Notes

* **Region availability.** Not every service or model is available in every region. Confirm availability for your chosen region before deploying; see [Check quota by region](QuotaCheck.md).
* **Locked after deploy.** The database type cannot change after deployment. To switch, deploy a new environment.
* **Orchestrator selection.** The chat orchestrator has no dedicated azd parameter. `azd up` sets it automatically from the `databaseType` choice: `postgresql` selects `langgraph`, and `cosmosdb` selects `agent_framework`. To run a different orchestrator than that default, switch it at runtime from the admin Configuration page with no redeploy; both orchestrators are served on either store. See [Admin and configuration](admin.md#configuration) and [Architecture overview](architecture.md#orchestrators).
