// ============================================================================
// Module: Application Gateway WAF v2 edge
// ----------------------------------------------------------------------------
// Consumed by infra/main.bicep when `enableAppGateway` is true (avm flavors with
// private networking, so the Container Apps environment is internal and this
// gateway is the only way in from the internet).
//
//   Internet -> public IP (DNS label) -> Application Gateway WAF_v2
//     HTTP  :80   -> 301 to HTTPS
//     HTTPS :443  -> /*             -> frontend Container App (SPA + /api proxy,
//                                      Entra ID sign-in)
//                    /api/messages  -> Microsoft 365 agent Container App
//                                      (Bot Framework JWT)
//
// The backend Container App is never a backend pool: its admin gate and per-user
// chat history trust the Easy Auth identity headers, which are only safe after
// Easy Auth on the frontend has replaced any client-supplied copies. For the
// same reason there are no rewrite rules here.
// ============================================================================

@description('Required. Solution suffix used in every resource name.')
param solutionSuffix string

@description('Required. Azure region for the gateway and its public IP.')
param location string

@description('Optional. Tags applied to every resource.')
param tags object = {}

@description('Required. Resource ID of the dedicated Application Gateway subnet.')
param subnetResourceId string

@description('Required. DNS label of the public IP; the gateway answers on <label>.<region>.cloudapp.azure.com.')
param dnsLabel string

@description('Required. FQDN of the frontend Container App (resolved privately through the environment\'s private DNS zone).')
param frontendFqdn string

@description('Optional. FQDN of the Microsoft 365 agent Container App. Empty skips the /api/messages route.')
param agentFqdn string = ''

@secure()
@description('Required. Base64-encoded PFX served by the HTTPS listener.')
param certificateData string

@secure()
@description('Required. Password of the PFX.')
param certificatePassword string

@allowed([
  'Prevention'
  'Detection'
])
@description('Optional. Prevention blocks matching requests; Detection only logs them.')
param wafMode string = 'Prevention'

@description('Optional. ISO 3166-1 alpha-2 country codes allowed to reach the app (for example [\'MY\']). Empty disables geo filtering. The /api/messages route is exempt because Bot Service calls it from Microsoft datacenters.')
param allowedCountryCodes array = []

@description('Optional. Attach DDoS IP Protection to the public IP (billed per protected IP).')
param enableDdosIpProtection bool = false

@description('Optional. Deploy the gateway and its public IP across availability zones 1-3.')
param zoneRedundant bool = false

@minValue(0)
@maxValue(10)
@description('Optional. Minimum instance count. Each reserved instance is billed as 10 capacity units even when idle, and spares traffic spikes the 3-5 minutes autoscaling takes to add an instance. 0 bills only the capacity units the gateway consumes.')
param minCapacity int = 1

@description('Optional. Raise the autoscale maximum to 10 instances; otherwise it is 3, or minCapacity if that is higher.')
param enableScalability bool = false

@description('Optional. Log Analytics workspace for access, performance and firewall logs. Empty skips diagnostics.')
param logAnalyticsWorkspaceResourceId string = ''

var gatewayName = 'agw-${solutionSuffix}'
var gatewayId = resourceId('Microsoft.Network/applicationGateways', gatewayName)
var hasAgent = !empty(agentFqdn)
var zones = zoneRedundant ? ['1', '2', '3'] : []

// Easy Auth sign-in callback (response_mode=form_post). These fields carry the
// authorization code, the ID token and opaque state, which trip SQL-injection
// and anomaly rules, so they are excluded only on this path.
var signInCallbackPath = '/.auth/login/aad/callback'
var signInCallbackFields = [
  'code'
  'id_token'
  'state'
  'session_state'
  'client_info'
]

var managedRuleSets = [
  {
    ruleSetType: 'Microsoft_DefaultRuleSet'
    ruleSetVersion: '2.1'
  }
  {
    ruleSetType: 'Microsoft_BotManagerRuleSet'
    ruleSetVersion: '1.1'
  }
]

// Opaque tokens sent on every request: the Easy Auth session cookie (split into
// numbered chunks when large), its sign-in nonce, and bearer tokens such as the
// Bot Framework JWT on /api/messages.
var tokenExclusions = [
  {
    matchVariable: 'RequestCookieNames'
    selectorMatchOperator: 'StartsWith'
    selector: 'AppServiceAuthSession'
  }
  {
    matchVariable: 'RequestCookieNames'
    selectorMatchOperator: 'StartsWith'
    selector: 'Nonce'
  }
  {
    matchVariable: 'RequestHeaderNames'
    selectorMatchOperator: 'Equals'
    selector: 'Authorization'
  }
]

var signInCallbackExclusions = [
  for field in signInCallbackFields: {
    matchVariable: 'RequestArgNames'
    selectorMatchOperator: 'Equals'
    selector: field
  }
]

// Free text the app never builds SQL from: chat messages (user turns and the
// assistant turns sent back as history, with pasted letters, markdown tables
// and links) and the admin console's prompts. SQL-injection rules flag
// ordinary prose there ("select one option from", "--", quotes), and a message
// that starts with a link trips the off-domain link rule. Every other rule
// group, including XSS, still inspects these fields.
var proseFields = [
  'messages.content'
  'cwyd_agent_instructions'
  'post_answering_prompt'
  'post_answering_filter_message'
]

var offDomainLinkRule = {
  ruleGroupName: 'RFI'
  rules: [
    {
      ruleId: '931130'
    }
  ]
}

var proseExclusions = [
  for field in proseFields: {
    matchVariable: 'RequestArgNames'
    selectorMatchOperator: 'Equals'
    selector: field
    exclusionManagedRuleSets: [
      {
        ruleSetType: 'Microsoft_DefaultRuleSet'
        ruleSetVersion: '2.1'
        ruleGroups: [
          {
            ruleGroupName: 'SQLI'
          }
          {
            ruleGroupName: 'MS-ThreatIntel-SQLI'
          }
          offDomainLinkRule
        ]
      }
    ]
  }
]

// Admin URL ingestion takes an off-domain link by design.
var ingestUrlExclusion = {
  matchVariable: 'RequestArgNames'
  selectorMatchOperator: 'Equals'
  selector: 'url'
  exclusionManagedRuleSets: [
    {
      ruleSetType: 'Microsoft_DefaultRuleSet'
      ruleSetVersion: '2.1'
      ruleGroups: [
        offDomainLinkRule
      ]
    }
  ]
}

var appExclusions = concat(tokenExclusions, proseExclusions, [ingestUrlExclusion])

var policySettings = {
  state: 'Enabled'
  mode: wafMode
  requestBodyCheck: true
  requestBodyInspectLimitInKB: 2000
  requestBodyEnforcement: true
  maxRequestBodySizeInKb: 2000
  // Admin document uploads go up to 200 MiB (multipart/form-data files are
  // governed by this limit, not by maxRequestBodySizeInKb).
  fileUploadEnforcement: true
  fileUploadLimitInMb: 256
}

var geoFilterRules = empty(allowedCountryCodes)
  ? []
  : [
      {
        name: 'BlockOutsideAllowedCountries'
        priority: 10
        state: 'Enabled'
        ruleType: 'MatchRule'
        action: 'Block'
        matchConditions: [
          {
            matchVariables: [
              {
                variableName: 'RemoteAddr'
              }
            ]
            operator: 'GeoMatch'
            negationConditon: true
            matchValues: allowedCountryCodes
          }
          {
            matchVariables: [
              {
                variableName: 'RequestUri'
              }
            ]
            operator: 'BeginsWith'
            negationConditon: true
            matchValues: ['/api/messages']
            transforms: ['Lowercase']
          }
        ]
      }
    ]

resource publicIp 'Microsoft.Network/publicIPAddresses@2024-05-01' = {
  name: 'pip-${gatewayName}'
  location: location
  tags: tags
  zones: zones
  sku: {
    name: 'Standard'
    tier: 'Regional'
  }
  properties: {
    publicIPAllocationMethod: 'Static'
    publicIPAddressVersion: 'IPv4'
    dnsSettings: {
      domainNameLabel: dnsLabel
    }
    ddosSettings: enableDdosIpProtection
      ? {
          protectionMode: 'Enabled'
        }
      : null
  }
}

resource wafPolicy 'Microsoft.Network/ApplicationGatewayWebApplicationFirewallPolicies@2024-05-01' = {
  name: 'waf-${solutionSuffix}'
  location: location
  tags: tags
  properties: {
    policySettings: policySettings
    customRules: geoFilterRules
    managedRules: {
      managedRuleSets: managedRuleSets
      exclusions: appExclusions
    }
  }
}

// Applied only to the sign-in callback path; otherwise identical to wafPolicy.
resource signInWafPolicy 'Microsoft.Network/ApplicationGatewayWebApplicationFirewallPolicies@2024-05-01' = {
  name: 'waf-signin-${solutionSuffix}'
  location: location
  tags: tags
  properties: {
    policySettings: policySettings
    customRules: geoFilterRules
    managedRules: {
      managedRuleSets: managedRuleSets
      exclusions: concat(appExclusions, signInCallbackExclusions)
    }
  }
}

// Applied only to /api/messages. Bot Service activities are machine-generated
// JSON (IDs containing "--", service URLs, the user's text) authenticated by a
// Bot Framework token the agent validates, so the body isn't inspected; the
// URL and headers still are.
resource botWafPolicy 'Microsoft.Network/ApplicationGatewayWebApplicationFirewallPolicies@2024-05-01' = if (hasAgent) {
  name: 'waf-bot-${solutionSuffix}'
  location: location
  tags: tags
  properties: {
    policySettings: union(policySettings, {
      requestBodyCheck: false
    })
    customRules: geoFilterRules
    managedRules: {
      managedRuleSets: managedRuleSets
      exclusions: appExclusions
    }
  }
}

var frontendPool = {
  name: 'frontend'
  properties: {
    backendAddresses: [
      {
        fqdn: frontendFqdn
      }
    ]
  }
}

var agentPool = {
  name: 'm365agent'
  properties: {
    backendAddresses: [
      {
        fqdn: agentFqdn
      }
    ]
  }
}

// Container Apps routes on the Host header, so each backend is called with its
// own FQDN; the Microsoft-managed certificate on the environment domain is
// publicly trusted, so no trusted root certificate is needed.
var frontendProbe = {
  name: 'frontend'
  properties: {
    protocol: 'Https'
    path: '/'
    interval: 30
    timeout: 30
    unhealthyThreshold: 3
    pickHostNameFromBackendHttpSettings: true
    match: {
      // 302 is the sign-in redirect when Easy Auth is on.
      statusCodes: [
        '200-399'
        '401'
      ]
    }
  }
}

var agentProbe = {
  name: 'm365agent'
  properties: {
    protocol: 'Https'
    path: '/health'
    interval: 30
    timeout: 30
    unhealthyThreshold: 3
    pickHostNameFromBackendHttpSettings: true
    match: {
      statusCodes: [
        '200-399'
      ]
    }
  }
}

var frontendSettings = {
  name: 'frontend'
  properties: {
    port: 443
    protocol: 'Https'
    cookieBasedAffinity: 'Disabled'
    pickHostNameFromBackendAddress: true
    // Chat answers stream over SSE and admin uploads can be large.
    requestTimeout: 300
    probe: {
      id: '${gatewayId}/probes/frontend'
    }
  }
}

var agentSettings = {
  name: 'm365agent'
  properties: {
    port: 443
    protocol: 'Https'
    cookieBasedAffinity: 'Disabled'
    pickHostNameFromBackendAddress: true
    requestTimeout: 120
    probe: {
      id: '${gatewayId}/probes/m365agent'
    }
  }
}

var signInCallbackRule = {
  name: 'signin-callback'
  properties: {
    paths: [signInCallbackPath]
    backendAddressPool: {
      id: '${gatewayId}/backendAddressPools/frontend'
    }
    backendHttpSettings: {
      id: '${gatewayId}/backendHttpSettingsCollection/frontend'
    }
    firewallPolicy: {
      id: signInWafPolicy.id
    }
  }
}

var agentRule = {
  name: 'm365agent'
  properties: {
    paths: ['/api/messages']
    backendAddressPool: {
      id: '${gatewayId}/backendAddressPools/m365agent'
    }
    backendHttpSettings: {
      id: '${gatewayId}/backendHttpSettingsCollection/m365agent'
    }
    firewallPolicy: {
      id: botWafPolicy.id
    }
  }
}

resource appGateway 'Microsoft.Network/applicationGateways@2024-05-01' = {
  name: gatewayName
  location: location
  tags: tags
  zones: zones
  properties: {
    sku: {
      name: 'WAF_v2'
      tier: 'WAF_v2'
    }
    autoscaleConfiguration: {
      minCapacity: minCapacity
      maxCapacity: enableScalability ? 10 : max(minCapacity, 3)
    }
    enableHttp2: true
    sslPolicy: {
      policyType: 'Predefined'
      policyName: 'AppGwSslPolicy20220101S'
    }
    // WAF needs the whole request body; responses are passed through as they
    // arrive so the chat answer streams (SSE) instead of arriving all at once.
    globalConfiguration: {
      enableRequestBuffering: true
      enableResponseBuffering: false
    }
    firewallPolicy: {
      id: wafPolicy.id
    }
    gatewayIPConfigurations: [
      {
        name: 'gateway-subnet'
        properties: {
          subnet: {
            id: subnetResourceId
          }
        }
      }
    ]
    frontendIPConfigurations: [
      {
        name: 'public'
        properties: {
          publicIPAddress: {
            id: publicIp.id
          }
        }
      }
    ]
    frontendPorts: [
      {
        name: 'http'
        properties: {
          port: 80
        }
      }
      {
        name: 'https'
        properties: {
          port: 443
        }
      }
    ]
    sslCertificates: [
      {
        name: 'listener'
        properties: {
          data: certificateData
          password: certificatePassword
        }
      }
    ]
    backendAddressPools: hasAgent ? [frontendPool, agentPool] : [frontendPool]
    probes: hasAgent ? [frontendProbe, agentProbe] : [frontendProbe]
    backendHttpSettingsCollection: hasAgent ? [frontendSettings, agentSettings] : [frontendSettings]
    httpListeners: [
      {
        name: 'https'
        properties: {
          frontendIPConfiguration: {
            id: '${gatewayId}/frontendIPConfigurations/public'
          }
          frontendPort: {
            id: '${gatewayId}/frontendPorts/https'
          }
          protocol: 'Https'
          sslCertificate: {
            id: '${gatewayId}/sslCertificates/listener'
          }
        }
      }
      {
        name: 'http'
        properties: {
          frontendIPConfiguration: {
            id: '${gatewayId}/frontendIPConfigurations/public'
          }
          frontendPort: {
            id: '${gatewayId}/frontendPorts/http'
          }
          protocol: 'Http'
        }
      }
    ]
    redirectConfigurations: [
      {
        name: 'http-to-https'
        properties: {
          redirectType: 'Permanent'
          targetListener: {
            id: '${gatewayId}/httpListeners/https'
          }
          includePath: true
          includeQueryString: true
        }
      }
    ]
    urlPathMaps: [
      {
        name: 'routes'
        properties: {
          defaultBackendAddressPool: {
            id: '${gatewayId}/backendAddressPools/frontend'
          }
          defaultBackendHttpSettings: {
            id: '${gatewayId}/backendHttpSettingsCollection/frontend'
          }
          pathRules: hasAgent ? [signInCallbackRule, agentRule] : [signInCallbackRule]
        }
      }
    ]
    requestRoutingRules: [
      {
        name: 'https'
        properties: {
          ruleType: 'PathBasedRouting'
          priority: 100
          httpListener: {
            id: '${gatewayId}/httpListeners/https'
          }
          urlPathMap: {
            id: '${gatewayId}/urlPathMaps/routes'
          }
        }
      }
      {
        name: 'http-to-https'
        properties: {
          ruleType: 'Basic'
          priority: 200
          httpListener: {
            id: '${gatewayId}/httpListeners/http'
          }
          redirectConfiguration: {
            id: '${gatewayId}/redirectConfigurations/http-to-https'
          }
        }
      }
    ]
  }
}

resource gatewayDiagnostics 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = if (!empty(logAnalyticsWorkspaceResourceId)) {
  name: 'send-to-log-analytics'
  scope: appGateway
  properties: {
    workspaceId: logAnalyticsWorkspaceResourceId
    // Resource-specific tables (AGWAccessLogs, AGWFirewallLogs, ...).
    logAnalyticsDestinationType: 'Dedicated'
    logs: [
      {
        categoryGroup: 'allLogs'
        enabled: true
      }
    ]
    metrics: [
      {
        category: 'AllMetrics'
        enabled: true
      }
    ]
  }
}

@description('Application Gateway resource name.')
output name string = appGateway.name

@description('Application Gateway resource ID.')
output resourceId string = appGateway.id

@description('Public IP address of the gateway.')
output publicIpAddress string = publicIp.properties.ipAddress

@description('FQDN of the gateway\'s public IP (<label>.<region>.cloudapp.azure.com).')
output fqdn string = publicIp.properties.dnsSettings.fqdn

@description('Main WAF policy name.')
output wafPolicyName string = wafPolicy.name
