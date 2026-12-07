// ============================================================================
// main.bicep — Deployment Router
// Description: Routes deployment to the appropriate infrastructure flavor.
//   - 'bicep'   → Vanilla Bicep modules (Docker deployment)
//   - 'avm'     → AVM-based modules (non-WAF)
//   - 'avm-waf' → AVM-based modules with WAF-aligned features
//              (monitoring, private networking, scalability, redundancy)
// ============================================================================
targetScope = 'resourceGroup'

metadata name = 'Chat With Your Data v2'
metadata description = 'Foundry-first RAG accelerator. Single databaseType parameter selects chat history + vector index. Two orchestrators (Agent Framework, LangGraph) on a shared Foundry Project.'

// ============================================================================
// Routing Parameter
// ============================================================================

@allowed(['bicep', 'avm', 'avm-waf'])
@description('Required. Deployment flavor: bicep (vanilla Docker), avm (AVM non-WAF), or avm-waf (AVM WAF-aligned).')
param deploymentFlavor string

// ============================================================================
// Parameters — Core (shared across all flavors)
// ============================================================================

@minLength(3)
@maxLength(15)
@description('Required. Unique application/solution name. Drives every resource name. Cap is 15 chars to keep PostgreSQL Flexible Server names within limits.')
param solutionName string = 'cwyd'

@maxLength(5)
@description('Optional. Short unique suffix appended to global resource names. Defaults to a 5-char hash of subscription + RG + solution name.')
param solutionUniqueText string = take(uniqueString(subscription().id, resourceGroup().name, solutionName), 5)

@allowed([
  'australiaeast'
  'eastus2'
  'japaneast'
  'malaysiawest'
  'uksouth'
])
@metadata({ azd: { type: 'location' } })
@description('Required. Azure region for non-AI resources (Container Apps, App Service, Functions, Storage, Cosmos/Postgres). australiaeast, eastus2, japaneast and uksouth are the regions where ALL three redundancy guarantees hold simultaneously: PostgreSQL Flexible Server ZoneRedundant HA (3 AZs), Cosmos DB automatic failover with paired-region replicas, and Storage GZRS. malaysiawest has availability zones but no paired region: with enableRedundancy, Cosmos DB fails over to southeastasia, and the Log Analytics workspace isn\'t replicated because workspace replication doesn\'t support malaysiawest. malaysiawest offers no AI services, so pair it with azureAiServiceLocation southeastasia. Independent of azureAiServiceLocation, which selects the model-availability region. Source: https://learn.microsoft.com/azure/reliability/regions-list and https://learn.microsoft.com/azure/postgresql/flexible-server/overview#azure-regions')
param location string

@allowed([
  'australiaeast'
  'canadaeast'
  'eastus2'
  'japaneast'
  'koreacentral'
  'polandcentral'
  'southeastasia'
  'swedencentral'
  'switzerlandnorth'
  'uaenorth'
  'uksouth'
  'westus3'
])
@metadata({
  azd: {
    type: 'location'
    usageName: [
      'OpenAI.GlobalStandard.gpt-5.6-sol,50'
      'OpenAI.Standard.text-embedding-3-small,100'
    ]
  }
})
@description('Required. Region for AI Services / Foundry deployments. Restricted to regions with GPT-5.6 GlobalStandard availability. In southeastasia, text-embedding-3-small is offered only as GlobalStandard, so set embeddingModelDeploymentType to GlobalStandard.')
param azureAiServiceLocation string

// ============================================================================
// Parameters — Database & Ingestion
// ============================================================================

@allowed([
  'cosmosdb'
  'postgresql'
])
@description('Required. Selects BOTH the chat-history backend AND the vector index store. CosmosDB: Cosmos DB + Azure AI Search. PostgreSQL: PostgreSQL Flexible Server with pgvector (Azure AI Search is NOT deployed). Locked at deploy time.')
param databaseType string = 'cosmosdb'

@allowed([
  'direct_enqueue'
  'event_grid'
])
@description('Optional. How an uploaded document is picked up for indexing. direct_enqueue: the backend admin upload enqueues the doc-processing message itself (works without an Event Grid subscription). event_grid: a storage Event Grid subscription fans BlobCreated/BlobDeleted to the blob-events queue and the blob_event Function translates each (create -> ingest, delete -> de-index), so the backend writes the blob only (no double-ingest). Flip to event_grid only after the blob_event Function blueprint is deployed.')
param ingestionTrigger string = 'direct_enqueue'

@description('Optional. Comma-separated domains the agent_framework orchestrator may ground on through the hosted Foundry web search tool (Microsoft-managed Bing, results restricted to these domains). Empty disables web search.')
param webSearchAllowedDomains string = ''

// ============================================================================
// Parameters — AI Configuration
// ============================================================================

@minLength(1)
@description('Optional. Primary chat model deployment name.')
param gptModelName string = 'gpt-5.6-sol'

@description('Optional. Primary chat model version.')
param gptModelVersion string = '2026-07-09'

@allowed([
  'Standard'
  'GlobalStandard'
])
@description('Optional. SKU for the primary chat model deployment.')
param gptModelDeploymentType string = 'GlobalStandard'

@minValue(1)
@description('Optional. Token capacity (thousands of TPM) for the primary chat model.')
param gptModelCapacity int = 50

@minLength(1)
@description('Optional. Embedding model deployment name (used by Foundry IQ and the LangGraph indexer).')
param embeddingModelName string = 'text-embedding-3-small'

@description('Optional. Embedding model version.')
param embeddingModelVersion string = '1'

@allowed([
  'Standard'
  'GlobalStandard'
])
@description('Optional. SKU for the embedding model deployment.')
param embeddingModelDeploymentType string = 'Standard'

@minValue(1)
@description('Optional. Token capacity for the embedding model.')
param embeddingModelCapacity int = 100

@description('Optional. Azure OpenAI API version exposed via the OpenAI-compatible endpoint (used by the LangGraph orchestrator).')
param azureOpenAiApiVersion string = '2025-01-01-preview'

@description('Optional. Azure AI Agent API version (used by the Agent Framework orchestrator).')
param azureAiAgentApiVersion string = '2025-05-01'

@description('Optional. Foundry IQ knowledge base name the agent_framework orchestrator grounds on (cosmosdb mode). Must match the name seeded by post_provision.py and resolved through the Project-Search connection.')
param searchKnowledgeBaseName string = 'cwyd-kb'

@description('Optional. Foundry IQ knowledge source name backing the knowledge base (the search-index knowledge source seeded by post_provision.py).')
param searchKnowledgeSourceName string = 'cwyd-index-ks'

@description('Optional. Chat index name the azure_search provider reads/writes and post_provision.py creates. Single-sourced so the backend env binding and the azd output (consumed by the postdeploy seed self-check) cannot diverge.')
param searchIndexName string = 'cwyd-index'

@description('Optional. Foundry IQ knowledge base / knowledge source REST API version (operator-tunable so the KB protocol can advance without a new image).')
param searchKnowledgeBaseApiVersion string = '2025-11-01-preview'

// ============================================================================
// Parameters — Existing Resources
// ============================================================================

@description('Optional. Resource ID of an existing Log Analytics workspace. Empty creates a new one.')
param existingLogAnalyticsWorkspaceId string = ''

@description('Optional. Resource ID of an existing AI Foundry project. Empty creates a new one.')
param existingFoundryProjectResourceId string = ''

// ============================================================================
// Parameters — WAF Flags
// ============================================================================

@description('Optional. Enable/Disable usage telemetry for module.')
param enableTelemetry bool = true

@description('Optional. Deploy Log Analytics + Application Insights and wire diagnostic settings on every applicable resource.')
param enableMonitoring bool = true

@minValue(30)
@maxValue(730)
@description('Optional. Days the Log Analytics workspace keeps logs available to query. Sets the workspace default, which every table without its own retention follows -- Application Insights telemetry, container console logs and resource diagnostic logs alike. Applies only to a workspace this template creates. Retention beyond the included period (31 days, or 90 for Application Insights tables) is billed per GB.')
param logAnalyticsRetentionInDays int = 365

@description('Optional. Higher SKUs and autoscaling on App Service Plan, Container Apps, Search, and PostgreSQL.')
param enableScalability bool = false

@description('Optional. Zone-redundant + paired-region failover on databases, App Service Plan, Container Apps, and Storage.')
param enableRedundancy bool = false

@description('Optional. Deploy a VNet, private endpoints, and disable public network access on data-plane resources. Wires the regional VNet (`modules/virtualNetwork.bicep`), private DNS zones, private endpoints for every data-plane resource, regional VNet integration for compute, and Bastion. Setting this to true is the WAF-aligned topology and requires no follow-up tasks; flipping it back to false re-enables public endpoints with default firewall rules.')
param enablePrivateNetworking bool = true

// ============================================================================
// Parameters — AVM-specific (ignored when deploymentFlavor = 'bicep')
// ============================================================================

@secure()
@description('Optional. VM admin username (AVM-WAF only, when private networking is enabled).')
param vmAdminUsername string?

@secure()
@description('Optional. VM admin password (AVM-WAF only, when private networking is enabled).')
param vmAdminPassword string?

@description('Optional. VM size for jumpbox (AVM-WAF only). Defaults to Standard_D2s_v5.')
param vmSize string = 'Standard_D2s_v5'

// ============================================================================
// Parameters — Identity & Tagging
// ============================================================================

@description('Optional. Tags applied to every deployed resource.')
param tags object = {}

@description('Optional. Identifier of the user creating the deployment, recorded in the resource group tags.')
param createdBy string = contains(deployer(), 'userPrincipalName')
  ? split(deployer().userPrincipalName, '@')[0]
  : deployer().objectId

@allowed(['User', 'ServicePrincipal'])
@description('Optional. Principal type of the deploying user. Use ServicePrincipal for CI/CD pipelines with OIDC.')
param deployingUserPrincipalType string = 'User'

// ============================================================================
// Parameters — Microsoft 365 Copilot agent
// ============================================================================

@description('Optional. Deploy the Microsoft 365 Copilot custom engine agent (Azure Bot + agent Container App) that fronts the CWYD backend. Off by default.')
param enableM365Agent bool = false

@description('Optional. Display name of the Azure Bot when enableM365Agent is true.')
param m365AgentDisplayName string = 'Chat With Your Data'

// ============================================================================
// Parameters — Authentication
// ============================================================================

@description('Optional. Enable Microsoft Entra ID sign-in (Container Apps built-in auth) on the frontend Container App, configured automatically by the postprovision hook. On by default; set to false to skip (for example, when the tenant restricts app registration creation).')
param enableEasyAuth bool = true

// ============================================================================
// Parameters — Application Gateway WAF edge
// ============================================================================

@description('Optional. Deploy Application Gateway WAF v2 in front of the app and make the Container Apps environment internal, so the gateway is the only way in from the internet. Applies to the avm and avm-waf flavors with private networking; ignored otherwise. Off by default. See docs/app_gateway_waf.md.')
param enableAppGateway bool = false

@allowed([
  'Prevention'
  'Detection'
])
@description('Optional. Application Gateway WAF mode: Prevention blocks matching requests, Detection only logs them.')
param appGatewayWafMode string = 'Prevention'

@description('Optional. Your own host name for the gateway (for example chat.contoso.com), with a DNS CNAME to AZURE_APP_GATEWAY_FQDN and your own certificate. Empty uses <appGatewayDnsLabel>.<location>.cloudapp.azure.com.')
param appGatewayHostName string = ''

@description('Optional. DNS label of the gateway public IP, saved by the preprovision hook. Empty uses the solution suffix.')
param appGatewayDnsLabel string = ''

@secure()
@description('Optional. Base64-encoded PFX served by the gateway HTTPS listener, maintained by the preprovision hook (self-signed unless you supply your own).')
param appGatewayCertificateData string = ''

@secure()
@description('Optional. Password of appGatewayCertificateData, maintained by the preprovision hook.')
param appGatewayCertificatePassword string = ''

@description('Optional. Comma-separated ISO 3166-1 alpha-2 country codes allowed through the gateway (for example MY). Empty allows every country.')
param appGatewayAllowedCountryCodes string = ''

@description('Optional. Attach Azure DDoS IP Protection to the gateway public IP (billed per protected IP).')
param enableAppGatewayDdosProtection bool = false

@minValue(0)
@maxValue(10)
@description('Optional. Minimum Application Gateway instances. The default, 1, keeps one instance warm so a traffic spike doesn\'t wait the 3-5 minutes autoscaling takes to add one; each reserved instance is billed as 10 capacity units even when idle. 0 bills only the capacity units the gateway consumes. The autoscale maximum is 10 with enableScalability, otherwise 3 or this value if higher.')
param appGatewayMinCapacity int = 1

// ============================================================================
// Derived Variables
// ============================================================================

var isAvm = deploymentFlavor == 'avm' || deploymentFlavor == 'avm-waf'
var isBicep = deploymentFlavor == 'bicep'

// The gateway needs the avm VNet. Its public host is derived from the inputs
// rather than the gateway's outputs, so the gateway (which routes to the
// agent) and the agent (whose bot calls the gateway) don't depend on each other.
var deployAppGateway = enableAppGateway && isAvm && enablePrivateNetworking
var appGatewayLabel = toLower(!empty(appGatewayDnsLabel) ? appGatewayDnsLabel : (isAvm ? avmDeployment!.outputs.AZURE_SOLUTION_SUFFIX : ''))
var appGatewayHost = !empty(appGatewayHostName) ? toLower(appGatewayHostName) : '${appGatewayLabel}.${location}.cloudapp.azure.com'
var appGatewayUrl = 'https://${appGatewayHost}'
var appGatewayAllowedCountries = filter(map(split(appGatewayAllowedCountryCodes, ','), code => toUpper(trim(code))), code => !empty(code))
var frontendAppUrl = isAvm ? avmDeployment!.outputs.AZURE_FRONTEND_URL : bicepDeployment!.outputs.AZURE_FRONTEND_URL
var publicFrontendUrl = deployAppGateway ? appGatewayUrl : frontendAppUrl

// ============================================================================
// Module: AVM Deployment (non-WAF and WAF)
// Activated when deploymentFlavor = 'avm' or 'avm-waf'
// WAF features (monitoring, private networking, scalability, redundancy)
// are enabled automatically for 'avm-waf'.
// ============================================================================

module avmDeployment './avm/main.bicep' = if (isAvm) {
  name: take('module.avm.${solutionName}', 64)
  params: {
    solutionName: solutionName
    solutionUniqueText: solutionUniqueText
    location: location
    azureAiServiceLocation: azureAiServiceLocation
    databaseType: databaseType
    ingestionTrigger: ingestionTrigger
    webSearchAllowedDomains: webSearchAllowedDomains
    gptModelName: gptModelName
    gptModelVersion: gptModelVersion
    gptModelDeploymentType: gptModelDeploymentType
    gptModelCapacity: gptModelCapacity
    embeddingModelName: embeddingModelName
    embeddingModelVersion: embeddingModelVersion
    embeddingModelDeploymentType: embeddingModelDeploymentType
    embeddingModelCapacity: embeddingModelCapacity
    azureOpenAiApiVersion: azureOpenAiApiVersion
    azureAiAgentApiVersion: azureAiAgentApiVersion
    searchKnowledgeBaseName: searchKnowledgeBaseName
    searchKnowledgeSourceName: searchKnowledgeSourceName
    searchIndexName: searchIndexName
    searchKnowledgeBaseApiVersion: searchKnowledgeBaseApiVersion
    enableTelemetry: enableTelemetry
    enableMonitoring: enableMonitoring
    logAnalyticsRetentionInDays: logAnalyticsRetentionInDays
    enableScalability: enableScalability
    enableRedundancy: enableRedundancy
    enablePrivateNetworking: enablePrivateNetworking
    vmAdminUsername: vmAdminUsername
    vmAdminPassword: vmAdminPassword
    vmSize: vmSize
    existingLogAnalyticsWorkspaceId: existingLogAnalyticsWorkspaceId
    existingFoundryProjectResourceId: existingFoundryProjectResourceId
    tags: tags
    createdBy: createdBy
    deployingUserPrincipalType: deployingUserPrincipalType
    enableEasyAuth: enableEasyAuth
    enableAppGateway: deployAppGateway
  }
}

// ============================================================================
// Module: Vanilla Bicep Deployment (Docker)
// Activated when deploymentFlavor = 'bicep'
// ============================================================================

module bicepDeployment './bicep/main.bicep' = if (isBicep) {
  name: take('module.bicep.${solutionName}', 64)
  params: {
    solutionName: solutionName
    solutionUniqueText: solutionUniqueText
    location: location
    azureAiServiceLocation: azureAiServiceLocation
    databaseType: databaseType
    ingestionTrigger: ingestionTrigger
    webSearchAllowedDomains: webSearchAllowedDomains
    gptModelName: gptModelName
    gptModelVersion: gptModelVersion
    gptModelDeploymentType: gptModelDeploymentType
    gptModelCapacity: gptModelCapacity
    embeddingModelName: embeddingModelName
    embeddingModelVersion: embeddingModelVersion
    embeddingModelDeploymentType: embeddingModelDeploymentType
    embeddingModelCapacity: embeddingModelCapacity
    azureOpenAiApiVersion: azureOpenAiApiVersion
    azureAiAgentApiVersion: azureAiAgentApiVersion
    searchKnowledgeBaseName: searchKnowledgeBaseName
    searchKnowledgeSourceName: searchKnowledgeSourceName
    searchIndexName: searchIndexName
    searchKnowledgeBaseApiVersion: searchKnowledgeBaseApiVersion
    enableMonitoring: enableMonitoring
    logAnalyticsRetentionInDays: logAnalyticsRetentionInDays
    existingLogAnalyticsWorkspaceId: existingLogAnalyticsWorkspaceId
    existingFoundryProjectResourceId: existingFoundryProjectResourceId
    tags: tags
    createdBy: createdBy
    deployingUserPrincipalType: deployingUserPrincipalType
    enableEasyAuth: enableEasyAuth
  }
}

// ============================================================================
// Module: Microsoft 365 Copilot custom engine agent (optional, both flavors)
// ============================================================================

module m365Agent './modules/m365-agent.bicep' = if (enableM365Agent) {
  name: take('module.m365-agent.${solutionName}', 64)
  params: {
    solutionSuffix: isAvm ? avmDeployment!.outputs.AZURE_SOLUTION_SUFFIX : bicepDeployment!.outputs.AZURE_SOLUTION_SUFFIX
    location: location
    tags: tags
    containerAppsEnvironmentId: isAvm ? avmDeployment!.outputs.AZURE_CONTAINER_APPS_ENVIRONMENT_ID : bicepDeployment!.outputs.AZURE_CONTAINER_APPS_ENVIRONMENT_ID
    registryLoginServer: isAvm ? avmDeployment!.outputs.AZURE_CONTAINER_REGISTRY_ENDPOINT : bicepDeployment!.outputs.AZURE_CONTAINER_REGISTRY_ENDPOINT
    registryIdentityResourceId: isAvm ? avmDeployment!.outputs.AZURE_UAMI_RESOURCE_ID : bicepDeployment!.outputs.AZURE_UAMI_RESOURCE_ID
    backendUrl: isAvm ? avmDeployment!.outputs.AZURE_BACKEND_URL : bicepDeployment!.outputs.AZURE_BACKEND_URL
    frontendUrl: publicFrontendUrl
    messagingBaseUrl: deployAppGateway ? appGatewayUrl : ''
    botDisplayName: m365AgentDisplayName
  }
}

// ============================================================================
// Module: Application Gateway WAF edge (optional, avm flavors with private
// networking). Routes to the frontend and the M365 agent, never the backend.
// ============================================================================

module appGateway './modules/app-gateway.bicep' = if (deployAppGateway) {
  name: take('module.app-gateway.${solutionName}', 64)
  params: {
    solutionSuffix: avmDeployment!.outputs.AZURE_SOLUTION_SUFFIX
    location: location
    tags: tags
    subnetResourceId: avmDeployment!.outputs.AZURE_APP_GATEWAY_SUBNET_ID
    dnsLabel: appGatewayLabel
    frontendFqdn: avmDeployment!.outputs.AZURE_FRONTEND_FQDN
    agentFqdn: enableM365Agent ? m365Agent!.outputs.fqdn : ''
    certificateData: appGatewayCertificateData
    certificatePassword: appGatewayCertificatePassword
    wafMode: appGatewayWafMode
    allowedCountryCodes: appGatewayAllowedCountries
    enableDdosIpProtection: enableAppGatewayDdosProtection
    zoneRedundant: enableRedundancy
    minCapacity: appGatewayMinCapacity
    enableScalability: enableScalability
    logAnalyticsWorkspaceResourceId: avmDeployment!.outputs.AZURE_LOG_ANALYTICS_WORKSPACE_RESOURCE_ID
  }
}

// ============================================================================
// Outputs — Forwarded from whichever flavor was deployed
// ============================================================================

@description('Lower-cased solution suffix used in every downstream resource name.')
output AZURE_SOLUTION_SUFFIX string = isAvm ? avmDeployment!.outputs.AZURE_SOLUTION_SUFFIX : bicepDeployment!.outputs.AZURE_SOLUTION_SUFFIX

@description('Resource group containing the deployment.')
output AZURE_RESOURCE_GROUP string = resourceGroup().name

@description('Location of the non-AI resources.')
output AZURE_LOCATION string = location

@description('Location of the AI Services account + model deployments.')
output AZURE_AI_SERVICE_LOCATION string = azureAiServiceLocation

@description('Tenant ID for the deployment subscription.')
output AZURE_TENANT_ID string = subscription().tenantId

@description('Client ID of the user-assigned managed identity shared by all v2 workloads.')
output AZURE_UAMI_CLIENT_ID string = isAvm ? avmDeployment!.outputs.AZURE_UAMI_CLIENT_ID : bicepDeployment!.outputs.AZURE_UAMI_CLIENT_ID

@description('Principal (object) ID of the user-assigned managed identity.')
output AZURE_UAMI_PRINCIPAL_ID string = isAvm ? avmDeployment!.outputs.AZURE_UAMI_PRINCIPAL_ID : bicepDeployment!.outputs.AZURE_UAMI_PRINCIPAL_ID

@description('Resource ID of the user-assigned managed identity.')
output AZURE_UAMI_RESOURCE_ID string = isAvm ? avmDeployment!.outputs.AZURE_UAMI_RESOURCE_ID : bicepDeployment!.outputs.AZURE_UAMI_RESOURCE_ID

// --- Database routing flag ---

@description('Selected database engine for chat history + vector index (locked at deploy).')
output AZURE_DB_TYPE string = databaseType

@description('Logical name of the configured vector index store.')
output AZURE_INDEX_STORE string = isAvm ? avmDeployment!.outputs.AZURE_INDEX_STORE : bicepDeployment!.outputs.AZURE_INDEX_STORE

// --- Foundry substrate ---

@description('Unified AI Services endpoint.')
output AZURE_AI_SERVICES_ENDPOINT string = isAvm ? avmDeployment!.outputs.AZURE_AI_SERVICES_ENDPOINT : bicepDeployment!.outputs.AZURE_AI_SERVICES_ENDPOINT

@description('Effective Azure OpenAI endpoint for chat + reasoning + embedding deployments.')
output AZURE_OPENAI_ENDPOINT string = isAvm ? avmDeployment!.outputs.AZURE_OPENAI_ENDPOINT : bicepDeployment!.outputs.AZURE_OPENAI_ENDPOINT

@description('Foundry Project endpoint. Required by the Microsoft Agent Framework SDK.')
output AZURE_AI_PROJECT_ENDPOINT string = isAvm ? avmDeployment!.outputs.AZURE_AI_PROJECT_ENDPOINT : bicepDeployment!.outputs.AZURE_AI_PROJECT_ENDPOINT

@description('OpenAI-compatible API version pinned for the chat deployment.')
output AZURE_OPENAI_API_VERSION string = azureOpenAiApiVersion

@description('Azure AI Agents API version.')
output AZURE_AI_AGENT_API_VERSION string = isAvm ? avmDeployment!.outputs.AZURE_AI_AGENT_API_VERSION : bicepDeployment!.outputs.AZURE_AI_AGENT_API_VERSION

@description('Deployment name of the chat-completions GPT model.')
output AZURE_OPENAI_GPT_DEPLOYMENT string = gptModelName

@description('Deployment name of the embedding model.')
output AZURE_OPENAI_EMBEDDING_DEPLOYMENT string = isAvm ? avmDeployment!.outputs.AZURE_OPENAI_EMBEDDING_DEPLOYMENT : bicepDeployment!.outputs.AZURE_OPENAI_EMBEDDING_DEPLOYMENT

// --- Speech ---

@description('Speech account name.')
output AZURE_SPEECH_SERVICE_NAME string = isAvm ? avmDeployment!.outputs.AZURE_SPEECH_SERVICE_NAME : bicepDeployment!.outputs.AZURE_SPEECH_SERVICE_NAME

@description('Speech account region.')
output AZURE_SPEECH_SERVICE_REGION string = azureAiServiceLocation

@description('Speech account ARM resource ID.')
output AZURE_SPEECH_ACCOUNT_RESOURCE_ID string = isAvm ? avmDeployment!.outputs.AZURE_SPEECH_ACCOUNT_RESOURCE_ID : bicepDeployment!.outputs.AZURE_SPEECH_ACCOUNT_RESOURCE_ID

// --- Content Safety ---

@description('Content Safety account endpoint.')
output AZURE_CONTENT_SAFETY_ENDPOINT string = isAvm ? avmDeployment!.outputs.AZURE_CONTENT_SAFETY_ENDPOINT : bicepDeployment!.outputs.AZURE_CONTENT_SAFETY_ENDPOINT

@description('Content Safety account name.')
output AZURE_CONTENT_SAFETY_NAME string = isAvm ? avmDeployment!.outputs.AZURE_CONTENT_SAFETY_NAME : bicepDeployment!.outputs.AZURE_CONTENT_SAFETY_NAME

// --- Azure AI Search (cosmosdb mode only) ---

@description('AI Search service endpoint. Empty in postgresql mode.')
output AZURE_AI_SEARCH_ENDPOINT string = isAvm ? avmDeployment!.outputs.AZURE_AI_SEARCH_ENDPOINT : bicepDeployment!.outputs.AZURE_AI_SEARCH_ENDPOINT

@description('AI Search service name. Empty in postgresql mode.')
output AZURE_AI_SEARCH_NAME string = isAvm ? avmDeployment!.outputs.AZURE_AI_SEARCH_NAME : bicepDeployment!.outputs.AZURE_AI_SEARCH_NAME

@description('Chat index name. Exported so the postdeploy seed hook can run its index-population self-check; empty in postgresql mode (no AI Search).')
output AZURE_AI_SEARCH_INDEX string = isAvm ? avmDeployment!.outputs.AZURE_AI_SEARCH_INDEX : bicepDeployment!.outputs.AZURE_AI_SEARCH_INDEX

// --- Cosmos DB (cosmosdb mode only) ---

@description('Cosmos DB account endpoint. Empty in postgresql mode.')
output AZURE_COSMOS_ENDPOINT string = isAvm ? avmDeployment!.outputs.AZURE_COSMOS_ENDPOINT : bicepDeployment!.outputs.AZURE_COSMOS_ENDPOINT

@description('Cosmos DB account name. Empty in postgresql mode.')
output AZURE_COSMOS_ACCOUNT_NAME string = isAvm ? avmDeployment!.outputs.AZURE_COSMOS_ACCOUNT_NAME : bicepDeployment!.outputs.AZURE_COSMOS_ACCOUNT_NAME

// --- PostgreSQL (postgresql mode only) ---

@description('PostgreSQL Flexible Server FQDN. Empty in cosmosdb mode.')
output AZURE_POSTGRES_HOST string = isAvm ? avmDeployment!.outputs.AZURE_POSTGRES_HOST : bicepDeployment!.outputs.AZURE_POSTGRES_HOST

@description('Full libpq connection URI. Empty in cosmosdb mode.')
output AZURE_POSTGRES_ENDPOINT string = isAvm ? avmDeployment!.outputs.AZURE_POSTGRES_ENDPOINT : bicepDeployment!.outputs.AZURE_POSTGRES_ENDPOINT

@description('PostgreSQL Flexible Server resource name. Empty in cosmosdb mode.')
output AZURE_POSTGRES_NAME string = isAvm ? avmDeployment!.outputs.AZURE_POSTGRES_NAME : bicepDeployment!.outputs.AZURE_POSTGRES_NAME

@description('Entra admin principal name for the Postgres Flex server. Empty in cosmosdb mode.')
output AZURE_POSTGRES_ADMIN_PRINCIPAL_NAME string = isAvm ? avmDeployment!.outputs.AZURE_POSTGRES_ADMIN_PRINCIPAL_NAME : bicepDeployment!.outputs.AZURE_POSTGRES_ADMIN_PRINCIPAL_NAME

@description('Deployer principal name registered as Postgres Entra admin (for post_provision.py). Empty in cosmosdb mode.')
output AZURE_POSTGRES_DEPLOYER_PRINCIPAL_NAME string = isAvm ? avmDeployment!.outputs.AZURE_POSTGRES_DEPLOYER_PRINCIPAL_NAME : bicepDeployment!.outputs.AZURE_POSTGRES_DEPLOYER_PRINCIPAL_NAME

// --- Storage ---

@description('Storage account name.')
output AZURE_STORAGE_ACCOUNT_NAME string = isAvm ? avmDeployment!.outputs.AZURE_STORAGE_ACCOUNT_NAME : bicepDeployment!.outputs.AZURE_STORAGE_ACCOUNT_NAME

@description('Primary blob endpoint.')
output AZURE_STORAGE_BLOB_ENDPOINT string = isAvm ? avmDeployment!.outputs.AZURE_STORAGE_BLOB_ENDPOINT : bicepDeployment!.outputs.AZURE_STORAGE_BLOB_ENDPOINT

@description('Container holding documents to be indexed.')
output AZURE_DOCUMENTS_CONTAINER string = isAvm ? avmDeployment!.outputs.AZURE_DOCUMENTS_CONTAINER : bicepDeployment!.outputs.AZURE_DOCUMENTS_CONTAINER

@description('Storage Queue name for doc processing.')
output AZURE_DOC_PROCESSING_QUEUE string = isAvm ? avmDeployment!.outputs.AZURE_DOC_PROCESSING_QUEUE : bicepDeployment!.outputs.AZURE_DOC_PROCESSING_QUEUE

@description('Ingestion trigger mode.')
output AZURE_INGESTION_TRIGGER string = isAvm ? avmDeployment!.outputs.AZURE_INGESTION_TRIGGER : bicepDeployment!.outputs.AZURE_INGESTION_TRIGGER

// --- Hosting endpoints ---

@description('Public URL of the backend Container App.')
output AZURE_BACKEND_URL string = isAvm ? avmDeployment!.outputs.AZURE_BACKEND_URL : bicepDeployment!.outputs.AZURE_BACKEND_URL

@description('URL users open the web app on, and the base of the Entra ID sign-in redirect: the Application Gateway URL when it is deployed, otherwise the frontend Container App URL.')
output AZURE_FRONTEND_URL string = publicFrontendUrl

@description('URL of the frontend Container App itself; reachable only inside the virtual network when the Application Gateway is deployed.')
output AZURE_FRONTEND_APP_URL string = frontendAppUrl

@description('Name of the backend Container App.')
output AZURE_BACKEND_APP_NAME string = isAvm ? avmDeployment!.outputs.AZURE_BACKEND_APP_NAME : bicepDeployment!.outputs.AZURE_BACKEND_APP_NAME

@description('Name of the frontend Container App; consumed by the postprovision Easy Auth hook.')
output AZURE_FRONTEND_APP_NAME string = isAvm ? avmDeployment!.outputs.AZURE_FRONTEND_APP_NAME : bicepDeployment!.outputs.AZURE_FRONTEND_APP_NAME

// --- Authentication ---

@description('Whether the postprovision hook should configure Microsoft Entra ID sign-in on the frontend Container App.')
output AZURE_ENABLE_EASY_AUTH bool = enableEasyAuth

// --- Application Gateway WAF edge (empty when it is not deployed) ---

@description('Whether the Application Gateway WAF edge is deployed (the Container Apps environment is then internal); consumed by the postprovision Easy Auth hook.')
output AZURE_APP_GATEWAY_ENABLED bool = deployAppGateway

@description('Application Gateway resource name.')
output AZURE_APP_GATEWAY_NAME string = deployAppGateway ? appGateway!.outputs.name : ''

@description('Public host name of the web app behind the gateway.')
output AZURE_APP_GATEWAY_HOSTNAME string = deployAppGateway ? appGatewayHost : ''

@description('Azure-provided FQDN of the gateway public IP; the CNAME target for your own host name.')
output AZURE_APP_GATEWAY_FQDN string = deployAppGateway ? appGateway!.outputs.fqdn : ''

@description('Public IP address of the gateway.')
output AZURE_APP_GATEWAY_PUBLIC_IP string = deployAppGateway ? appGateway!.outputs.publicIpAddress : ''

// --- Microsoft 365 Copilot agent (empty when enableM365Agent is false) ---

@description('Microsoft App ID of the Azure Bot; consumed by scripts/package_m365_agent.ps1.')
output AZURE_M365_AGENT_BOT_APP_ID string = enableM365Agent ? m365Agent!.outputs.botAppId : ''

@description('Azure Bot resource name.')
output AZURE_M365_AGENT_BOT_NAME string = enableM365Agent ? m365Agent!.outputs.botName : ''

@description('Messaging endpoint registered on the Azure Bot.')
output AZURE_M365_AGENT_MESSAGING_ENDPOINT string = enableM365Agent ? m365Agent!.outputs.messagingEndpoint : ''

@description('Internal URL of the Function App; reachable only from apps in the same Container Apps environment.')
output AZURE_FUNCTION_APP_URL string = isAvm ? avmDeployment!.outputs.AZURE_FUNCTION_APP_URL : bicepDeployment!.outputs.AZURE_FUNCTION_APP_URL

@description('Function App resource name.')
output AZURE_FUNCTION_APP_NAME string = isAvm ? avmDeployment!.outputs.AZURE_FUNCTION_APP_NAME : bicepDeployment!.outputs.AZURE_FUNCTION_APP_NAME

@description('Container Registry login server.')
output AZURE_CONTAINER_REGISTRY_ENDPOINT string = isAvm ? avmDeployment!.outputs.AZURE_CONTAINER_REGISTRY_ENDPOINT : bicepDeployment!.outputs.AZURE_CONTAINER_REGISTRY_ENDPOINT

@description('Container Registry resource name.')
output AZURE_CONTAINER_REGISTRY_NAME string = isAvm ? avmDeployment!.outputs.AZURE_CONTAINER_REGISTRY_NAME : bicepDeployment!.outputs.AZURE_CONTAINER_REGISTRY_NAME

// --- Conditional: monitoring ---

@description('Application Insights connection string. Empty when enableMonitoring=false.')
output AZURE_APP_INSIGHTS_CONNECTION_STRING string = isAvm ? avmDeployment!.outputs.AZURE_APP_INSIGHTS_CONNECTION_STRING : bicepDeployment!.outputs.AZURE_APP_INSIGHTS_CONNECTION_STRING
