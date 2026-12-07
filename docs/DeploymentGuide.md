---
title: Deployment Guide
description: Step-by-step guide to deploy the Chat with Your Data solution accelerator to Azure using the Azure Developer CLI.
ms.date: 2026-07-23
ms.topic: how-to
---

[Back to *Chat with your data* README](../README.md)

# Deployment Guide

## Overview

This guide walks you through deploying Chat with Your Data to Azure. The deployment takes approximately 25-30 minutes for the default configuration and includes infrastructure provisioning, container image builds, and application setup.

> [!TIP]
> If you encounter any issues during deployment, check the [Troubleshooting Guide](./TroubleShootingSteps.md) for solutions to common problems.

> [!NOTE]
> Some tenants may have additional security restrictions that run periodically and could impact the application (for example, blocking public network access or stopping resources outside working hours). If you experience issues or the application stops working, check if these restrictions are the cause. The default deployment is the WAF-aligned, private-network topology; see [Section 3.1](#31-choose-the-deployment-topology-optional).

## Step 1: Prerequisites & Setup

### 1.1 Azure account requirements

Ensure you have access to an [Azure subscription](https://azure.microsoft.com/free/) with the following permissions:

| Required permission/role | Scope | Purpose |
|--------------------------|-------|---------|
| Contributor | Subscription level | Create and manage Azure resources |
| User Access Administrator | Subscription level | Manage user access and role assignments |
| Role Based Access Control Admin | Subscription/Resource Group level | Configure RBAC permissions |

For detailed setup instructions, follow [Azure Account Set Up](./azure_account_setup.md).

### 1.2 Check service availability & quota

Before proceeding, ensure your chosen region has all required services available:

**Required Azure services:**

- [Azure AI Foundry](https://learn.microsoft.com/azure/ai-foundry/)
- [Azure OpenAI Service](https://learn.microsoft.com/azure/ai-services/openai/)
- [Azure AI Search](https://learn.microsoft.com/azure/search/) (`cosmosdb` mode only)
- [Azure Container Apps](https://learn.microsoft.com/azure/container-apps/)
- [Azure Container Registry](https://learn.microsoft.com/azure/container-registry/)
- [Azure Functions](https://learn.microsoft.com/azure/azure-functions/)
- [Azure Document Intelligence](https://learn.microsoft.com/azure/ai-services/document-intelligence/)
- [Azure Cosmos DB](https://learn.microsoft.com/azure/cosmos-db/) (`cosmosdb` mode)
- [Azure Database for PostgreSQL](https://learn.microsoft.com/azure/postgresql/) (`postgresql` mode)

**Allowed regions:** the application resources (`AZURE_LOCATION`) deploy to `australiaeast`, `eastus2`, `japaneast`, `malaysiawest` or `uksouth`. The AI services (`AZURE_AI_SERVICE_LOCATION`) deploy to a region with `gpt-5.6-sol` Global Standard capacity; the allowed list is in [infra/main.bicep](../infra/main.bicep). `malaysiawest` offers no AI services, so pair it with `southeastasia` for the AI services.

Check the [Azure Products by Region](https://azure.microsoft.com/explore/global-infrastructure/products-by-region/?products=all&regions=all) page to verify service availability in your target region.

### 1.3 Quota check (recommended)

Check your Azure OpenAI quota availability before deployment. Follow the [Quota Check Instructions](./QuotaCheck.md) to ensure sufficient model capacity, then review [Azure OpenAI Model Quota Settings](./azure_openai_model_quota_settings.md) to adjust if needed.

## Step 2: Choose Your Deployment Environment

Select one of the following options to set up your deployment environment:

### Environment comparison

| Option | Best for | Prerequisites | Setup time |
|--------|----------|---------------|------------|
| GitHub Codespaces | Quick deployment, no local setup required | GitHub account | 3-5 minutes |
| VS Code Dev Containers | Fast deployment with local tools | Docker Desktop, VS Code | 5-10 minutes |
| Visual Studio Code (Web) | Quick deployment, no local setup required | Azure account | 2-4 minutes |
| Local environment | Enterprise environments, full control | All tools individually | 15-30 minutes |

> [!TIP]
> For the fastest deployment, start with **GitHub Codespaces** — no local installation required.

---

<details>
<summary><b>Option A: GitHub Codespaces (Easiest)</b></summary>

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/jon-soong-msft/chat-with-your-data-solution-accelerator)

1. Click the badge above (may take several minutes to load)
2. Accept default values on the Codespaces creation page
3. Wait for the environment to initialize (includes all deployment tools)
4. Proceed to [Step 3: Configure Deployment Settings](#step-3-configure-deployment-settings)

</details>

<details>
<summary><b>Option B: VS Code Dev Containers</b></summary>

[![Open in Dev Containers](https://img.shields.io/static/v1?style=for-the-badge&label=Dev%20Containers&message=Open&color=blue&logo=visualstudiocode)](https://vscode.dev/redirect?url=vscode://ms-vscode-remote.remote-containers/cloneInVolume?url=https://github.com/jon-soong-msft/chat-with-your-data-solution-accelerator)

> [!NOTE]
> macOS developers on Apple Silicon (ARM64): the Dev Container will **not** work due to a limitation with the Azure Functions Core Tools ([see issue](https://github.com/Azure/azure-functions-core-tools/issues/3112)). Use Option D (Local Environment) instead.

**Prerequisites:**

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) installed and running
- [VS Code](https://code.visualstudio.com/) with the [Dev Containers extension](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-containers)

**Steps:**

1. Start Docker Desktop
2. Click the badge above to open in Dev Containers
3. Wait for the container to build and start (includes all deployment tools)
4. Proceed to [Step 3: Configure Deployment Settings](#step-3-configure-deployment-settings)

> [!TIP]
> VS Code should recognize the available dev container and prompt you to reopen the folder in it. For more details, see [Open an existing folder in a container](https://code.visualstudio.com/docs/remote/containers#_quick-start-open-an-existing-folder-in-a-container).

</details>

<details>
<summary><b>Option C: Visual Studio Code (Web)</b></summary>

[![Open in Visual Studio Code (Web)](https://img.shields.io/static/v1?style=for-the-badge&label=Visual%20Studio%20Code%20%28Web%29&message=Open&color=blue&logo=visualstudiocode&logoColor=white)](https://vscode.dev/azure/?vscode-azure-exp=foundry&agentPayload=eyJiYXNlVXJsIjogImh0dHBzOi8vcmF3LmdpdGh1YnVzZXJjb250ZW50LmNvbS9qb24tc29vbmctbXNmdC9jaGF0LXdpdGgteW91ci1kYXRhLXNvbHV0aW9uLWFjY2VsZXJhdG9yL3JlZnMvaGVhZHMvbWFpbi9pbmZyYS92c2NvZGVfd2ViIiwgImluZGV4VXJsIjogIi9pbmRleC5qc29uIiwgInZhcmlhYmxlcyI6IHsiYWdlbnRJZCI6ICIiLCAiY29ubmVjdGlvblN0cmluZyI6ICIiLCAidGhyZWFkSWQiOiAiIiwgInVzZXJNZXNzYWdlIjogIiIsICJwbGF5Z3JvdW5kTmFtZSI6ICIiLCAibG9jYXRpb24iOiAiIiwgInN1YnNjcmlwdGlvbklkIjogIiIsICJyZXNvdXJjZUlkIjogIiIsICJwcm9qZWN0UmVzb3VyY2VJZCI6ICIiLCAiZW5kcG9pbnQiOiAiIn0sICJjb2RlUm91dGUiOiBbImFpLXByb2plY3RzLXNkayIsICJweXRob24iLCAiZGVmYXVsdC1henVyZS1hdXRoIiwgImVuZHBvaW50Il19)

1. Click the badge above (may take a few minutes to load)
2. Sign in with your Azure account when prompted
3. Wait for the environment to initialize
4. Authenticate with Azure using device code authentication:

   ```shell
   az login --use-device-code
   ```

   > [!NOTE]
   > In VS Code Web, the regular `az login` command may fail. Use the `--use-device-code` flag to authenticate via browser device code flow.

5. Proceed to [Step 3: Configure Deployment Settings](#step-3-configure-deployment-settings)

</details>

<details>
<summary><b>Option D: Local Environment</b></summary>

**Required tools:**

- [VS Code](https://code.visualstudio.com/) with extensions:
  - [Azure Functions](https://marketplace.visualstudio.com/items?itemName=ms-azuretools.vscode-azurefunctions)
  - [Azure Tools](https://marketplace.visualstudio.com/items?itemName=ms-vscode.vscode-node-azure-pack)
  - [Bicep](https://marketplace.visualstudio.com/items?itemName=ms-azuretools.vscode-bicep)
  - [Pylance](https://marketplace.visualstudio.com/items?itemName=ms-python.vscode-pylance)
  - [Python](https://marketplace.visualstudio.com/items?itemName=ms-python.python)
- [Python 3.11](https://www.python.org/downloads/release/python-3119/)
- [Node.js LTS](https://nodejs.org/en)
- [Azure Developer CLI](https://learn.microsoft.com/azure/developer/azure-developer-cli/install-azd) (v1.18.0+, not v1.23.9)
- [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) (v2.87.0+ required for post-deployment scripts)
- [Bicep CLI](https://learn.microsoft.com/azure/azure-resource-manager/bicep/install) (v0.33.0+)
- [Azure Functions Core Tools](https://docs.microsoft.com/azure/azure-functions/functions-run-local)
- [Git](https://git-scm.com/downloads)
- [PowerShell 7.0+](https://learn.microsoft.com/powershell/scripting/install/installing-powershell)

**Setup steps:**

1. Install all required tools listed above
2. Clone the repository:

   ```shell
   git clone https://github.com/jon-soong-msft/chat-with-your-data-solution-accelerator.git
   cd chat-with-your-data-solution-accelerator
   ```

3. Open the project folder in your terminal
4. Run the environment setup script:

   ```bash
   .devcontainer/setupEnv.sh
   ```

5. Select the Python interpreter in VS Code:
   - Open the command palette (`Ctrl+Shift+P`)
   - Type `Python: Select Interpreter`
   - Select the Python 3.11 environment created by `uv`
6. Proceed to [Step 3: Configure Deployment Settings](#step-3-configure-deployment-settings)

**PowerShell users:** If you encounter script execution issues, run:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```

</details>

## Step 3: Configure Deployment Settings

Review the configuration options below. You can customize any settings that meet your needs, or leave them as defaults to proceed with a standard deployment.

### 3.1 Choose the deployment topology (Optional)

The default `azd up` deploys the WAF-aligned topology (`DEPLOYMENT_FLAVOR=avm-waf`): a virtual network with private endpoints, Azure Bastion and a jumpbox VM for administration, Cosmos DB with Azure AI Search, monitoring, autoscaling, and Microsoft Entra ID sign-in. For a proof of concept or a short-lived test, you can turn the private network off to deploy faster and cheaper:

| Aspect | Default (WAF-aligned) | Development / test |
|--------|-----------------------|--------------------|
| Settings | none (the defaults) | `azd env set ENABLE_PRIVATE_NETWORKING false` and `azd env set ENABLE_SCALABILITY false` |
| Network | VNet, private endpoints and private DNS zones; Bastion + jumpbox VM for in-network administration | Public service endpoints; no VNet, Bastion or VM |
| Sign-in | Microsoft Entra ID (Easy Auth); the backend and ingestion apps stay internal | Same |
| Scale | Higher SKUs and autoscaling | Minimum SKUs |
| Cost | See the [bill of materials](bom.md) | Lower: no Bastion, jumpbox or private endpoints |
| Use case | Production-like deployments | Demos, POCs and development |

To also put an Application Gateway WAF v2 in front of the app, see [Application Gateway WAF edge](app_gateway_waf.md). `infra/main.waf.parameters.json` is kept for compatibility and matches `infra/main.parameters.json`; every setting is read from the azd environment.

### 3.2 Set VM credentials (private networking only)

> [!NOTE]
> This section applies when private networking is on (the default), because that deploys the jumpbox VM.

If you don't set credentials, the template uses the user name `testvmuser` and derives a password from the subscription and the environment name. Set your own before the first deployment:

```shell
azd env set AZURE_ENV_VM_ADMIN_USERNAME <your-username>
azd env set AZURE_ENV_VM_ADMIN_PASSWORD <your-password>
```

### 3.3 Advanced configuration (Optional)

<details>
<summary><b>Configurable parameters</b></summary>

You can customize various deployment settings before running `azd up`, including Azure regions, AI model configurations (deployment type, version, capacity), container registry settings, and resource names.

See [Parameter Customization Guide](./customizing_azd_parameters.md) for the full list of available parameters and their usage.

These key parameters are environment-variable driven (not interactive prompts). Set any of them before running `azd up` with `azd env set <ENV_VAR> <value>`:

| Parameter (env var) | Values | Notes |
|---------------------|--------|-------|
| `databaseType` (`DATABASE_TYPE`) | `cosmosdb` (default), `postgresql` | Selects **both** the chat-history backend and the vector index store. `cosmosdb` deploys Cosmos DB + Azure AI Search; `postgresql` deploys PostgreSQL Flexible Server with pgvector (Azure AI Search is not deployed). Locked after deployment. |
| `ingestionTrigger` (`INGESTION_TRIGGER`) | `direct_enqueue` (default) | Document-ingestion trigger mode for the Functions app. |
| `azureAiServiceLocation` (`AZURE_AI_SERVICE_LOCATION`) | Azure region | Region for Azure AI Foundry models. Prompted during `azd up` if unset. |
| `enableMonitoring` (`ENABLE_MONITORING`) | `true` (default), `false` | Adds Log Analytics, Application Insights and diagnostic settings. |
| `enableScalability` (`ENABLE_SCALABILITY`) | `true` (default), `false` | Higher SKUs and autoscaling. |
| `enableRedundancy` (`ENABLE_REDUNDANCY`) | `true`, `false` (default) | Zone/region redundancy. |
| `enablePrivateNetworking` (`ENABLE_PRIVATE_NETWORKING`) | `true` (default), `false` | Adds a virtual network, private endpoints, private DNS zones, Azure Bastion and a jumpbox VM. |
| `enableEasyAuth` (`ENABLE_EASY_AUTH`) | `true` (default), `false` | Configures Microsoft Entra ID sign-in (Container Apps built-in auth) on the frontend Container App via the postprovision hook. See [Authentication setup](authentication_setup.md). |
| `enableAppGateway` (`ENABLE_APP_GATEWAY`) | `true`, `false` (default) | Puts an Application Gateway WAF v2 in front of the app and makes the Container Apps environment internal (`avm` / `avm-waf` flavors with private networking). A preprovision hook creates its certificate. See [Application Gateway WAF edge](app_gateway_waf.md). |
| `enableM365Agent` (`ENABLE_M365_AGENT`) | `true`, `false` (default) | Adds the Microsoft 365 Copilot and Teams agent. See [Microsoft 365 Copilot custom engine agent](m365_copilot_agent.md). |
| `webSearchAllowedDomains` (`CWYD_WEB_SEARCH_ALLOWED_DOMAINS`) | comma-separated domains, empty (default) | Lets the `agent_framework` orchestrator cite these websites alongside your documents. Empty turns web search off. |

All of these are read from the azd environment through `infra/main.parameters.json`.

</details>

<details>
<summary><b>Reuse existing resources</b></summary>

To optimize costs and integrate with your existing Azure infrastructure, you can configure the solution to reuse compatible resources already deployed in your subscription.

**Supported resources for reuse:**

- Log Analytics Workspace: integrate with your existing monitoring infrastructure by reusing an established Log Analytics workspace for centralized logging and monitoring.
- Resource Group: leverage an existing resource group to organize resources within your current Azure infrastructure. Follow the [setup steps here](./re-use-resource-group.md) before running `azd up`.

**Key benefits:**

- Eliminate duplicate resource charges by reusing existing services.
- Maintain unified monitoring across your Azure infrastructure.
- Skip resource creation for existing compatible services to speed up provisioning.
- Reduce the number of resources to manage and monitor.

**Important considerations:**

- Ensure existing resources meet the solution's requirements and are in compatible regions.
- Review access permissions and configurations before reusing resources.
- Consider the impact on existing workloads when sharing resources.

</details>

### 3.4 Brand the deployment with a persona (Optional)

Everything user-facing (the assistant's name and identity, the web app's title, logo, colours and starter questions, the AI Office, and the Microsoft 365 app branding) comes from a persona package under `personas/`. The generic `default` persona is used unless you choose another:

```shell
azd env set CWYD_PERSONA <persona-id>
```

`azd up` builds the container images for that persona and applies any deployment settings it owns (its `deployment.env`). See [Persona packages](../personas/README.md) to create one.

## Step 4: Deploy the Solution

> [!TIP]
> If you encounter any issues during deployment, check the [Troubleshooting Guide](./TroubleShootingSteps.md) for common solutions.

### 4.1 Authenticate with Azure

```shell
azd auth login
```

**For specific tenants:**

```shell
azd auth login --tenant-id <tenant-id>
```

> [!TIP]
> To find your Tenant ID: open the [Azure Portal](https://portal.azure.com/), navigate to **Microsoft Entra ID**, and copy the **Tenant ID** from the Overview page.

### 4.2 Start deployment

> [!NOTE]
> If you are running azd version 1.23.9, run the following command first:
>
> ```bash
> azd config set provision.preflight off
> ```

```shell
azd up
```

**During deployment, you will be prompted for:**

1. Environment name (e.g., `cwyd`) — must be 3-16 characters, alphanumeric only
2. Azure subscription selection
3. Location — the region where your infrastructure resources will be deployed
4. Resource group selection (create new or use existing)

**Expected duration:** 25-30 minutes for the default configuration

> [!NOTE]
> If you encounter errors or timeouts, try a different region as there may be capacity constraints. For detailed error solutions, see the [Troubleshooting Guide](./TroubleShootingSteps.md).

**What `azd up` does:**

```mermaid
flowchart TD
  A[azd auth login] --> B[azd up]
  B --> P{ENABLE_APP_GATEWAY?}
  P -- yes --> P1[preprovision: gateway host name + certificate]
  P -- no --> C
  P1 --> C[Provision infra via Bicep]
  C --> D[postprovision hook]
  D --> D0{ENABLE_EASY_AUTH?}
  D0 -- yes --> D0a[Configure Microsoft Entra ID sign-in + Admin role]
  D0 -- no --> D1
  D0a --> D1[Build images in ACR + roll out revisions]
  D1 --> D2[Post-deployment setup]
  D2 --> D3{ENABLE_M365_AGENT?}
  D3 -- yes --> D4[Publish agent to Teams + install for you]
  D3 -- no --> E
  D4 --> E[Application URL printed]
```

`azd up` provisions the infrastructure and then runs the `postprovision` hook (`infra/scripts/post-provision/azd_postprovision.ps1` / `.sh`), which completes the steps in [5.1](#51-build-push-and-update-container-images-automated) and [5.2](#52-run-post-deployment-setup-script-automated) for you:

1. Provisions the resource group contents described in [Architecture overview](architecture.md) using Bicep — Container Apps, container registry, Azure OpenAI, the search or database resources, and supporting services.
2. Unless disabled (`azd env set ENABLE_EASY_AUTH false`), configures Microsoft Entra ID sign-in on the frontend Container App and the **Admin** app role that the admin pages require, and makes you the first admin — see [Authentication setup](authentication_setup.md). This runs before the new images roll out, so the app never serves them without sign-in.
3. Builds the application images in your Azure Container Registry and rolls out new revisions of the Container Apps (frontend, backend, ingestion, and the Microsoft 365 agent when enabled).
4. Runs the idempotent post-deployment setup (search index / knowledge base, or pgvector).
5. When the Microsoft 365 agent is enabled, publishes it to your Teams org app catalog and installs it for you. This step opens a browser for an admin sign-in the first time; see [Microsoft 365 Copilot custom engine agent](m365_copilot_agent.md).

The hook targets the environment's subscription (`AZURE_SUBSCRIPTION_ID`) and restores your Azure CLI default subscription afterwards. To provision infrastructure only, run `azd env set CWYD_SKIP_POSTPROVISION true` first. Ingesting your documents is still a separate step (see [Step 5](#step-5-post-deployment-configuration)).

### 4.3 Get application URL

After successful deployment, `azd` prints the application URL in the terminal. You can also locate it manually:

1. Open the [Azure Portal](https://portal.azure.com/)
2. Navigate to your resource group
3. Find the **Container Apps** — you will see the frontend, backend, and ingestion (function) services
4. Click the frontend Container App and copy its **Application URL** from the overview page

With `ENABLE_APP_GATEWAY=true`, open the gateway's URL instead (`azd env get-value AZURE_FRONTEND_URL`). The Container Apps aren't reachable from the internet then; see [Application Gateway WAF edge](app_gateway_waf.md).

> [!IMPORTANT]
> Sign in with your Microsoft Entra ID account, then ingest your documents ([Step 5.5](#55-test-the-application)) before you start asking questions.

### 4.4 Redeploy the application images

There is no `azd deploy` step for this accelerator. To rebuild the application images and roll out new revisions after code changes, run `azd provision` (or `azd up`) again — the `postprovision` hook rebuilds and rolls out everything — or run only the container workflow described in [Step 5.1](#51-build-push-and-update-container-images-automated).

## Step 5: Post-Deployment Configuration

### 5.1 Build, push, and update container images (automated)

> [!NOTE]
> `azd up` runs this step automatically through the `postprovision` hook. Run it by hand only to redeploy code without re-provisioning, or if you set `CWYD_SKIP_POSTPROVISION`.

Bicep creates the Container Apps with a temporary placeholder image. Run the combined container workflow to build the application images, push them to your Azure Container Registry, and roll out new revisions to all three Container Apps (frontend, backend, ingestion).

**Login to Azure CLI:**

```shell
az login
```

**For specific tenants:**

```shell
az login --tenant-id <tenant-id>
```

**PowerShell (Windows):**

```powershell
.\infra\scripts\post-provision\acr_build_push_update.ps1 -ResourceGroupName "<your-resource-group-name>"
```

**Bash (Linux/macOS/WSL):**

```bash
bash infra/scripts/post-provision/acr_build_push_update.sh -g "<your-resource-group-name>"
```

This script builds and pushes the images to your ACR using ACR Tasks (remote build — no local Docker required), updates each Container App to pull its image from your private ACR using managed-identity authentication, and restarts all services. It works for both standard and private-networking (WAF) deployments by temporarily unlocking the registry for the build and re-locking it afterwards.

> [!TIP]
> Pass a custom image tag with `-Tag <tag>` in PowerShell or `-t <tag>` in Bash (default: `latest`).

> [!NOTE]
> Re-running `azd provision` re-runs this script through the `postprovision` hook, so the correct container images are restored automatically.

### 5.2 Run post-deployment setup script (automated)

> [!NOTE]
> `azd up` runs this step automatically through the `postprovision` hook. It is idempotent, so running it again by hand is safe.

Run the post-deployment script to complete data-plane setup. It auto-discovers the resources in your resource group and, based on `databaseType`:

* `postgresql` mode: enables the `vector` (pgvector) extension on the PostgreSQL Flexible Server. Tables are created automatically by the application at runtime.
* `cosmosdb` mode: creates the Azure AI Search index (`cwyd-index`) and seeds the Foundry IQ knowledge base used for retrieval.

For private-networking (WAF) deployments it temporarily enables public access, performs the setup, then restores the original network state.

> [!IMPORTANT]
> The post-deployment script requires **Azure CLI version 2.87.0 or later**. Check your installed version with `az version`. If it is earlier than 2.87.0, upgrade first with `az upgrade`.

**PowerShell (Windows):**

```powershell
.\infra\scripts\post-provision\post_deployment_setup.ps1 -ResourceGroupName "<your-resource-group-name>"
```

**Bash (Linux/macOS/WSL):**

```bash
bash infra/scripts/post-provision/post_deployment_setup.sh "<your-resource-group-name>"
```

> [!NOTE]
> The script auto-discovers all resources in the resource group. It handles private networking (WAF) deployments by temporarily enabling public access, performing the setup, then restoring the original state.

### 5.3 Sign-in and admin access

`azd up` turns on Microsoft Entra ID sign-in (`ENABLE_EASY_AUTH`, on by default), creates the **Admin** app role and gives it to the account that ran `azd up`, so you start as the first admin. While sign-in is on, the backend API also rejects any call that doesn't carry a signed-in identity (`AZURE_REQUIRE_ADMIN_AUTH`, which `azd up` sets to match). To give other people admin access, or to wire your own app registration, follow [Set up authentication](./authentication_setup.md).

If you turned sign-in off, every visitor is treated as one shared default user, with no per-user chat history and no admin access in deployed environments.

### 5.4 Verify deployment

1. Open your application using the URL from Step 4.3.
2. Sign in with your Microsoft Entra ID account and confirm the chat page loads.
3. Confirm the **Admin** button shows in the header (you need the Admin app role).

### 5.5 Test the application

1. Select **Admin** in the header (or open `/admin`), choose **Ingest data**, and upload documents or add a web page URL. Each document shows a live pipeline card while it is parsed, chunked, embedded and indexed. Sample documents are in the [`data/`](../data) directory.
2. Return to the chat, ask a question about your documents, and open the inline citations to check the sources. Select **Office view** in the header to watch the assistant work in the AI Office.

## Step 6: Clean Up (Optional)

### Remove all resources

```shell
azd down --purge
```

`--purge` also permanently deletes the soft-deleted Azure AI Foundry, Content Safety and Speech accounts, so their names and model quota are released straight away.

> [!WARNING]
> `azd down` permanently deletes all deployed resources and ingested data. Export anything you need before running this command.

The sign-in app registration (`AZURE_EASY_AUTH_CLIENT_ID`) and, if you deployed the Microsoft 365 agent, its Teams app are tenant objects, so `azd down` doesn't delete them. Remove the app registration with:

```shell
az ad app delete --id $(azd env get-value AZURE_EASY_AUTH_CLIENT_ID)
```

> [!NOTE]
> If you deployed with `enableRedundancy=true` and Log Analytics workspace replication is enabled, you must first disable replication before running `azd down`, otherwise the resource group delete will fail. Follow the steps in [Handling Log Analytics Workspace Deletion with Replication Enabled](./LogAnalyticsReplicationDisable.md), wait until replication returns `false`, then run `azd down`.

### Manual cleanup (if needed)

If deployment fails or you need to clean up manually, follow the [Delete Resource Group Guide](./delete_resource_group.md).

## Managing Multiple Environments

### Recover from failed deployment

<details>
<summary><b>Recover from failed deployment</b></summary>

If your deployment failed or encountered errors:

1. Try a different region by creating a new environment and selecting a different Azure region during deployment.
2. Clean up and retry: use `azd down` to remove failed resources, then `azd up` to redeploy.
3. Create a completely new environment with a different name for a fresh start.

**Example recovery workflow:**

```shell
# Remove failed deployment (optional)
azd down

# Create new environment (3-16 chars, alphanumeric only)
azd env new cwydretry

# Deploy with different settings/region
azd up
```

</details>

### Create a new environment

<details>
<summary><b>Create a new environment</b></summary>

If you need to deploy to a different region, test different configurations, or create additional environments:

```shell
# Create a new named environment (3-16 characters, alphanumeric only)
azd env new <new-environment-name>

# Select the new environment
azd env select <new-environment-name>

# Deploy to the new environment
azd up
```

> **Environment name requirements:**
> - Length: 3-16 characters
> - Characters: alphanumeric only (letters and numbers)
> - Valid examples: `cwyd`, `test123`, `myappdev`, `prod2024`
> - Invalid examples: `cd` (too short), `my-very-long-environment-name` (too long), `test_env` (underscore not allowed), `myapp-dev` (hyphen not allowed)

</details>

### Switch between environments

<details>
<summary><b>Switch between environments</b></summary>

```shell
# List all environments
azd env list

# Switch to a different environment
azd env select <environment-name>

# View current environment variables
azd env get-values
```

</details>

### Best practices for multiple environments

- Use descriptive names such as `cwyddev`, `cwydprod`, `cwydtest` (3-16 chars, alphanumeric only).
- Deploy to multiple regions for testing quota availability.
- Each environment can have different parameter settings.
- Use `azd down` to remove environments you no longer need and avoid unnecessary costs.

## Deploy using Bicep directly

If you prefer not to use `azd`, you can deploy the [Bicep file](../infra/main.bicep) (compiled to the [ARM template](../infra/main.json)) to an existing resource group. You then run the postprovision steps in [Step 5](#step-5-post-deployment-configuration) yourself.

```sh
az deployment group create --resource-group <resource-group> --template-file ./infra/main.bicep --parameters deploymentFlavor=avm-waf location=<region> azureAiServiceLocation=<ai-region>
```

## Next steps

- [Architecture overview](./architecture.md) — understand the system design and components
- [Admin and configuration](./admin.md) — ingest documents and configure prompts
- [Local development setup](./LocalDevelopmentSetup.md) — set up your local environment for debugging
- [Customize azd parameters](./customizing_azd_parameters.md) — advanced parameter customization
- [Troubleshooting](./TroubleShootingSteps.md) — common issues and fixes

## Need help?

- Check the [Troubleshooting Guide](./TroubleShootingSteps.md) for common issues.
- Open an issue in the [GitHub repository](https://github.com/jon-soong-msft/chat-with-your-data-solution-accelerator/issues).
- Review the [Contributing Guide](../CONTRIBUTING.md) for development guidance.
