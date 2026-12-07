# Azure bill of materials — reference estimate

A worked example of the monthly cost of a production-like deployment of this accelerator: the default WAF-aligned
topology (`avm-waf`, private networking, Cosmos DB with Azure AI Search), plus the optional Microsoft 365 agent and
Application Gateway WAF v2 edge. Prices are public pay-as-you-go retail prices from the
[Azure pricing calculator](https://azure.microsoft.com/pricing/calculator/). Your costs depend on your region, usage,
discounts and agreements, so rebuild the estimate for your own region and volume with the steps in
[section 5](#5-reproducing-this-estimate).

| | |
|---|---|
| **Estimate date** | 2026-11-12 |
| **Region** | Southeast Asia, as a worked example (see [region exceptions](#region-exceptions-in-the-calculator)) |
| **Currency / term** | USD, pay-as-you-go (no reservations / savings plans) |
| **Calculator total** | **$1,739.43 / month** |
| **Items outside the calculator** | Grounding with Bing ≈ $18.90 / month |
| **All-in total** | **≈ $1,758.33 / month (≈ $21,100 / year)** |
| **Share link** | https://azure.com/e/f6420bb7437248039e1cd21a0caad89e (all 21 calculator lines, $1,739.43) |

Source of truth for the topology: [`infra/main.bicep`](../infra/main.bicep) → [`infra/avm/main.bicep`](../infra/avm/main.bicep)
(`deploymentFlavor=avm-waf`), [`infra/modules/m365-agent.bicep`](../infra/modules/m365-agent.bicep),
[`infra/modules/app-gateway.bicep`](../infra/modules/app-gateway.bicep), and
[`infra/main.parameters.json`](../infra/main.parameters.json).

Settings that shape the estimate: `ENABLE_PRIVATE_NETWORKING=true`, `ENABLE_SCALABILITY=true`,
`ENABLE_REDUNDANCY=false`, `ENABLE_MONITORING=true`, `DATABASE_TYPE=cosmosdb`, `ENABLE_M365_AGENT=true`,
`ENABLE_APP_GATEWAY=true`, `APP_GATEWAY_MIN_CAPACITY=1`, `ENABLE_APP_GATEWAY_DDOS_PROTECTION=false`,
`gptModelCapacity=200`, `embeddingModelCapacity=250`.

A development or test deployment with `ENABLE_PRIVATE_NETWORKING=false`, `ENABLE_SCALABILITY=false` and without the
gateway and the Microsoft 365 agent costs much less: it has no Application Gateway, Bastion, jumpbox, private
endpoints or private DNS zones, and uses minimum SKUs.

## 1. Volumetric assumptions

| Driver | Assumption |
|---|---|
| Users | 30 |
| Questions per user per day | 5 → **150 questions/day ≈ 4,500 questions/month** (30 days) |
| Chat model (`gpt-5.6-sol`, Global Standard, short context) | **≈ 16,300 input + 1,000 output tokens per question** (about 2.4 model calls per question), measured with Azure Monitor platform metrics on a test deployment of this accelerator, with no prompt-cache hits → **73.5M input / 4.6M output tokens per month**. Treat the per-question figures as ±20%: the sample was small, and output tokens include reasoning tokens |
| Embeddings (`text-embedding-3-small`) | Steady state ≈ 3.3M tokens per month: about 10% monthly churn of the knowledge base (≈ 2.8M) plus query embeddings (≈ 0.5M). The initial load is a one-off ≈ 28M tokens ≈ $0.55 |
| Knowledge base | ≈ 2 GB of documents (≈ 830 files), ≈ 22,400 index chunks, ≈ 470 MB search index (≈ 155 MB of vectors). Fits one Standard S1 partition comfortably |
| Voice input | Not used: no Speech-to-Text line item (the Speech account bills only on use) |
| Web search | 30% of questions → 1,350 Grounding with Bing transactions per month (assumption) |
| Content Safety | 1 text record per question (only the user prompt is screened) → 4,500 records per month |
| Cosmos DB | Serverless (`enableRedundancy=false`), ~1M RUs per month, 1 GB |
| Container Apps | Backend, frontend, function app and Microsoft 365 agent each run one always-on replica (`minReplicas=1`); active usage stays inside the monthly free grant, so cost is idle-rate dominated |
| Jumpbox VM / Bastion | Running 24x7 (730 h) |
| Internet edge (Application Gateway WAF v2) | `ENABLE_APP_GATEWAY=true`: WAF_v2 in front of the internal Container Apps environment, running 24x7 (730 h). Autoscale is 1-10 instances: `APP_GATEWAY_MIN_CAPACITY=1` keeps one instance warm, billed as **10 capacity units** even when idle, and `ENABLE_SCALABILITY=true` sets the maximum. A lightly loaded gateway consumes about 4 capacity units, well inside the reserved 10, so nothing more is billed. One Standard static public IP, no availability zones (`ENABLE_REDUNDANCY=false`), no DDoS IP Protection |
| Log ingestion | 0.52 GB/day Analytics logs (≈ 15.6 GB/month): 0.5 GB/day for the app plus ≈ 0.02 GB/day for the gateway's access and firewall logs and metrics (assumption) |
| Private networking | 7 private endpoints, 10 private DNS zones (9 `privatelink` zones plus the zone for the internal Container Apps environment's default domain), 5 GB inbound + 5 GB outbound processed per month |
| Out of scope | Microsoft 365 Copilot / Teams licences, internet egress, support plans, Entra ID P1/P2, a publicly trusted certificate and custom domain for the gateway (the default self-signed certificate is free, but the Microsoft 365 agent needs a trusted one) |

## 2. Bill of materials

| # | Service | Configuration | Region | Monthly (USD) |
|---|---|---|---|---:|
| 1 | Azure OpenAI / Foundry — `gpt-5.6-sol` | Global Standard, short context; 73,455K in / 4,614K out tokens | East US 2 (global price) ¹ | 386.10 |
| 2 | Azure OpenAI / Foundry — `text-embedding-3-small` | 3,300K tokens | East US 2 (global price) ¹ | 0.07 |
| 3 | Azure AI Search | Standard S1, 1 unit × 730 h (`enableScalability=true`, 1 replica) | Southeast Asia | 245.28 |
| 4 | Azure Bastion | Standard, 730 h, 5 GB outbound | Southeast Asia | 211.70 |
| 5 | Virtual Machine (jumpbox) | D2s v5, Windows Server, 1 × 730 h | Southeast Asia | 154.76 |
| 6 | Container Apps — backend | Consumption, 1 vCPU / 2 GiB, 1 min replica | Southeast Asia | 31.54 |
| 7 | Container Apps — frontend | Consumption, 0.5 vCPU / 1 GiB, 1 min replica | Southeast Asia | 15.77 |
| 8 | Container Apps — function app | Consumption, 2 vCPU / 4 GiB, 1 min replica | Southeast Asia | 63.07 |
| 9 | Container Apps — Microsoft 365 agent | Consumption, 0.5 vCPU / 1 GiB, 1 min replica | Southeast Asia | 15.77 |
| 10 | Container Registry | Premium, 1 registry × 30 days, no geo-replication | Southeast Asia | 50.00 |
| 11 | Private Link | 7 endpoints × 730 h, 5 GB in / 5 GB out | Southeast Asia | 51.20 |
| 12 | Azure DNS (private zones) | 10 private zones, 1M queries | Global | 5.40 |
| 13 | Azure Monitor | Log Analytics + App Insights, 0.52 GB/day Analytics logs, 1 month retention | Southeast Asia | 31.69 |
| 14 | Managed Disk (jumpbox OS disk) | Premium SSD P10, 128 GiB, LRS | Southeast Asia | 19.71 |
| 15 | Public IP (Bastion + Application Gateway) | Standard (ARM), 2 static IPs × 730 h | Southeast Asia | 7.30 |
| 16 | Content Safety | Standard, 4.5K text records | Japan East ² | 1.69 |
| 17 | Storage Account | StorageV2, Block Blob, Hot, LRS, 2 GB (blob + queues) | Southeast Asia | 1.08 |
| 18 | Cosmos DB (NoSQL) | Serverless, 1M RUs, 1 GB, periodic backup | Southeast Asia | 0.53 |
| 19 | Event Grid | Basic, 100K operations (inside free grant) | Southeast Asia | 0.00 |
| 20 | Azure Bot Service | Free (F0) — Teams + Microsoft 365 channels | Global | 0.00 |
| 21 | Application Gateway | WAF V2: 730 fixed gateway hours ($341.64) + 10 capacity units × 730 h ($105.12) for 1 warm instance (`APP_GATEWAY_MIN_CAPACITY=1`); consumption (≈ 4 CU) stays inside it; 5 GB outbound (free allowance) | Southeast Asia | 446.76 |
| | **Calculator total** ³ | | | **1,739.43** |
| 22 | Grounding with Bing (web search tool) — _not in the calculator_ | 1,350 transactions × $14 / 1,000 (public retail price) | Global | 18.90 |
| | **All-in total** | | | **1,758.33** |

³ The calculator totals unrounded line items; the rounded rows above add up to $1,739.42.

Not priced (no meter or negligible): VNet, subnets, NSGs, private DNS zone links, user-assigned identities, Maintenance
Configuration, Proximity Placement Group, Data Collection Rule, Foundry account / project resources (cost is in
the model tokens), the idle Speech account (it bills only on use), Azure AI Search semantic ranker / agentic
retrieval (≈ $1 per 1,000 queries beyond the free allowance; ~$3 at this volume), the WAF policies (included in the
WAF V2 price), and the Container Apps environment's internal load balancer in the `<RESOURCE_GROUP>-infra`
resource group.

Optional gateway settings, not in the total:

| Setting | Effect | Monthly (USD) |
|---|---|---:|
| `ENABLE_APP_GATEWAY_DDOS_PROTECTION=true` | Azure DDoS IP Protection on the gateway's public IP ($0.2726 / h in Southeast Asia) | +199.00 |
| `APP_GATEWAY_MIN_CAPACITY=0` | No warm instance: only consumed capacity units are billed (≈ 4, $42.05), but a traffic spike waits 3-5 minutes for autoscaling | −63.07 |
| `APP_GATEWAY_MIN_CAPACITY=2` | Two warm instances: 20 capacity units ($210.24) | +105.12 |
| Your own domain and certificate | Removes the browser warning and lets the Microsoft 365 agent receive messages | Outside Azure (certificate authority) |

### Region exceptions in the calculator

1. ¹ The calculator reports "pricing not available" for Global Standard model SKUs in Southeast Asia, because Global
   prices are not region-keyed. They are priced under East US 2; the Global price is identical wherever the
   deployment is created.
2. ² Content Safety Standard pay-as-you-go has no calculator / retail meter in Southeast Asia (only commitment tiers
   at $338 per 1M text records). It is priced in Japan East as the nearest region with a pay-as-you-go meter. Confirm
   the `ContentSafety` account can be created in your region before committing to it.

## 3. Cost drivers

| Rank | Line item | Monthly | % of calculator total | Notes |
|---|---|---:|---:|---|
| 1 | Application Gateway WAF V2 | 446.76 | 25.7% | Fixed. $341.64 is the gateway-hour charge, paid whenever the gateway runs, and it already includes high availability. $105.12 is the warm instance (`APP_GATEWAY_MIN_CAPACITY=1`): 10 capacity units billed even when idle, so a traffic spike doesn't wait 3-5 minutes for autoscaling. `APP_GATEWAY_MIN_CAPACITY=0` saves $63.07 at the cost of that wait. Stopping the gateway stops both charges, but the app is then unreachable because the Container Apps environment is internal. |
| 2 | `gpt-5.6-sol` tokens | 386.10 | 22.2% | Scales linearly with questions. 76% of the line is input tokens (≈ 16K per question, 2.4 model calls per question): prompt caching ($0.40 vs $4.00 per 1M cached input) or trimming retrieved context is the biggest lever. |
| 3 | Azure AI Search S1 | 245.28 | 14.1% | Fixed. Basic would be ≈ $75, but `enableScalability=true` selects Standard. The assumed knowledge base fits one S1 partition. |
| 4 | Azure Bastion Standard | 211.70 | 12.2% | Fixed. The Basic SKU is $138.70 (the module hardcodes Standard); deallocating the jumpbox doesn't stop Bastion billing. |
| 5 | Jumpbox VM (D2s v5, Windows) | 154.76 | 8.9% | Fixed. Stopping/deallocating it outside admin hours cuts the compute and Windows licence. |

The four always-on Container Apps ($126.15, 7.3%) are sixth.

Fixed platform cost is ≈ $1,352 / month (77% of the all-in total). Variable cost (chat tokens, embeddings, web
search, safety) is ≈ $407 / month, about $0.09 per question, almost all of it the chat model. All-in, a question
costs about $0.39 at this volume.

## 4. Pricing notes

- **Application Gateway capacity.** Each warm instance (`APP_GATEWAY_MIN_CAPACITY`) reserves 10 capacity units that
  are billed whenever the gateway runs, and consumption above the reserved units is billed for the hours it occurs
  ([Application Gateway pricing](https://learn.microsoft.com/azure/application-gateway/understanding-pricing)). High
  availability is part of the fixed gateway-hour charge, even with no warm instance. Size the minimum with
  Microsoft's rule of peak compute units ÷ 10.
- **Running hours.** Everything is priced 24x7. Subscription policies that stop the gateway or the jumpbox outside
  working hours lower the bill, but the app is unreachable while the gateway is stopped.
- **Optional protections.** DDoS IP Protection and the gateway's country filter are off by default. DDoS IP
  Protection adds $199.00 / month in Southeast Asia; the country filter is a WAF custom rule with no extra charge.
- **No separate charge** for the WAF policies, the `appgateway` subnet and its NSG, the environment's internal load
  balancer, or the self-signed certificate. A publicly trusted certificate, which the Microsoft 365 agent needs, is
  out of scope.

## 5. Reproducing this estimate

1. Open the share link at the top of this file, which loads all 21 calculator lines with these values. To rebuild it
   from scratch, open <https://azure.microsoft.com/pricing/calculator/> and keep currency USD.
2. Add each service in section 2 with the listed configuration and region (use the regions noted in the exceptions
   above where the calculator has no Southeast Asia price).
3. For Container Apps, use the Consumption plan, switch on "Required minimum replicas" (1) and leave request volumes
   at zero.
4. For Application Gateway, choose Tier **Web Application Firewall V2**, keep 730 fixed gateway hours, and set
   **Compute unit(s) = 10** (1 warm instance × 10 capacity units; the ≈ 4 consumed stay inside it). Keep the default
   1,000 persistent connections, 1 Mb/s throughput and 5 GB outbound data transfer: they stay below 10 capacity units
   and inside the free egress allowance.
5. Set IP Addresses to 2 static IPs, Azure DNS to 10 private zones, and Azure Monitor's Analytics Logs to 0.52 GB per
   day.
6. Adjust the volumes in section 1 to your own users and questions, then **Save estimate**, **Export** and/or
   **Share**.
7. Prices differ by region. The estimate prices Southeast Asia as a worked example; to deploy, choose an allowed
   region for the application resources (`AZURE_LOCATION`) and the AI services (`AZURE_AI_SERVICE_LOCATION`), as
   listed in the [Deployment Guide](DeploymentGuide.md#12-check-service-availability--quota), and rebuild the
   estimate for that region. Set `ENABLE_APP_GATEWAY=true` for the gateway (see
   [Application Gateway WAF edge](app_gateway_waf.md)).
