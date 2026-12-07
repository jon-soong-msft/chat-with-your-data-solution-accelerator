// ============================================================================
// Module: Microsoft 365 Copilot custom engine agent
// ----------------------------------------------------------------------------
// Flavor-agnostic: consumed by infra/main.bicep for both the `avm*` and
// `bicep` deployment flavors when `enableM365Agent` is true.
//
//   Microsoft 365 Copilot / Teams
//     -> Azure Bot (global, F0, UserAssignedMSI - no client secret)
//       -> [Application Gateway WAF, when enabled: messagingBaseUrl]
//       -> ca-m365agent-<suffix>  POST /api/messages  (Agents SDK host)
//         -> CWYD backend          POST /api/conversation (SSE)
//
// The bot authenticates with a dedicated user-assigned managed identity; the
// same identity is attached to the Container App so the Agents SDK can
// acquire Bot Framework tokens (CONNECTIONS__SERVICE_CONNECTION__*). Image
// pulls use the solution's shared UAMI, which already holds AcrPull.
// ============================================================================

@description('Required. Solution suffix used in every resource name.')
param solutionSuffix string

@description('Required. Azure region for the identity and Container App.')
param location string

@description('Optional. Tags applied to every resource.')
param tags object = {}

@description('Required. Resource ID of the existing Container Apps Environment.')
param containerAppsEnvironmentId string

@description('Required. Login server of the solution container registry.')
param registryLoginServer string

@description('Required. Resource ID of the shared UAMI that holds AcrPull on the registry.')
param registryIdentityResourceId string

@description('Required. Base URL of the CWYD backend (https://<fqdn>). Used only for the agent\'s own server-to-server calls: the backend ingress is internal to the Container Apps environment, so a browser cannot open this URL.')
param backendUrl string

@description('Required. Public URL users reach the web app on (https://<host>): the Application Gateway URL when it is enabled, otherwise the frontend Container App URL. Citation links open GET /api/files/{filename} through it, because the frontend\'s /api/* reverse proxy is the only browser-reachable route to the backend.')
param frontendUrl string

@description('Optional. Public base URL (https://<host>) Bot Service calls /api/messages on. Empty uses the agent Container App\'s own FQDN; set it to the Application Gateway URL when the Container Apps environment is internal.')
param messagingBaseUrl string = ''

@description('Optional. Agent display name shown in the Azure Bot resource.')
param botDisplayName string = 'Chat With Your Data'

@description('Optional. Container image. Defaults to a placeholder until the post-provision ACR build rolls out rag-m365agent.')
param containerImage string = 'mcr.microsoft.com/k8se/quickstart:latest'

var botName = 'bot-${solutionSuffix}'
var botIdentityName = 'id-bot-${solutionSuffix}'
var containerAppName = 'ca-m365agent-${solutionSuffix}'
var containerPort = 8000
var sdkSettingsPrefix = 'CONNECTIONS__SERVICE_CONNECTION__SETTINGS__'

resource botIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: botIdentityName
  location: location
  tags: tags
}

resource agentApp 'Microsoft.App/containerApps@2024-03-01' = {
  name: containerAppName
  location: location
  tags: union(tags, { 'azd-service-name': 'm365agent' })
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${registryIdentityResourceId}': {}
      '${botIdentity.id}': {}
    }
  }
  properties: {
    environmentId: containerAppsEnvironmentId
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: containerPort
        transport: 'auto'
        allowInsecure: false
      }
      registries: [
        {
          server: registryLoginServer
          identity: registryIdentityResourceId
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'm365agent'
          image: containerImage
          resources: {
            cpu: json('0.5')
            memory: '1.0Gi'
          }
          env: [
            { name: 'CWYD_M365_AGENT_BACKEND_URL', value: backendUrl }
            // Users open citation links in a browser, so they use the public
            // frontend origin rather than the internal-only backendUrl.
            { name: 'CWYD_M365_AGENT_DOCUMENT_BASE_URL', value: frontendUrl }
            // Only users from this deployment's tenant may use the agent; the
            // bot id is public in the app manifest and could be sideloaded
            // into any other tenant.
            { name: 'CWYD_M365_AGENT_ALLOWED_TENANT_IDS', value: tenant().tenantId }
            { name: '${sdkSettingsPrefix}AUTHTYPE', value: 'UserManagedIdentity' }
            { name: '${sdkSettingsPrefix}CLIENTID', value: botIdentity.properties.clientId }
            { name: '${sdkSettingsPrefix}TENANTID', value: tenant().tenantId }
          ]
        }
      ]
      // One replica: the Copilot -> CWYD conversation map lives in process
      // memory, and an always-warm replica avoids cold-start timeouts in the
      // Copilot streaming window.
      scale: {
        minReplicas: 1
        maxReplicas: 1
      }
    }
  }
}

resource bot 'Microsoft.BotService/botServices@2022-09-15' = {
  name: botName
  location: 'global'
  tags: tags
  kind: 'azurebot'
  sku: {
    name: 'F0'
  }
  properties: {
    displayName: botDisplayName
    endpoint: '${empty(messagingBaseUrl) ? 'https://${agentApp.properties.configuration.ingress.fqdn}' : messagingBaseUrl}/api/messages'
    msaAppId: botIdentity.properties.clientId
    msaAppType: 'UserAssignedMSI'
    msaAppMSIResourceId: botIdentity.id
    msaAppTenantId: tenant().tenantId
  }
}

resource teamsChannel 'Microsoft.BotService/botServices/channels@2022-09-15' = {
  parent: bot
  name: 'MsTeamsChannel'
  location: 'global'
  properties: {
    channelName: 'MsTeamsChannel'
    properties: {
      isEnabled: true
      // Bot Service only delivers Teams / Microsoft 365 Copilot traffic once
      // the Teams channel terms are accepted (the portal's "Agree" step).
      acceptedTerms: true
      deploymentEnvironment: 'CommercialDeployment'
    }
  }
}

resource m365Channel 'Microsoft.BotService/botServices/channels@2022-09-15' = {
  parent: bot
  name: 'M365Extensions'
  location: 'global'
  properties: {
    channelName: 'M365Extensions'
  }
}

@description('Microsoft App ID of the bot (client id of its managed identity); goes into the Microsoft 365 app manifest.')
output botAppId string = botIdentity.properties.clientId

@description('Azure Bot resource name.')
output botName string = bot.name

@description('Agent Container App name.')
output containerAppName string = agentApp.name

@description('FQDN of the agent Container App (private when the environment is internal).')
output fqdn string = agentApp.properties.configuration.ingress.fqdn

@description('Public messaging endpoint registered on the bot.')
output messagingEndpoint string = bot.properties.endpoint
