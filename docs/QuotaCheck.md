---
title: Check quota availability
description: Verify Azure OpenAI model quota in Azure AI Foundry before deploying Chat with Your Data.
ms.date: 2026-12-07
ms.topic: how-to
---

[Back to *Chat with your data* README](../README.md)

![Supporting documentation](images/supportingDocuments.png)

## Check quota availability before deployment

Before deploying the accelerator, make sure your subscription has enough model quota in the region you pick for the
AI services (`AZURE_AI_SERVICE_LOCATION`). The default deployments need:

| Model | Quota name | Default capacity (azd env var) |
|---|---|---|
| `gpt-5.6-sol`, Global Standard | `OpenAI.GlobalStandard.gpt-5.6-sol` | 50K tokens per minute (`AZURE_GPT_MODEL_CAPACITY=50`) |
| `text-embedding-3-small`, Standard | `OpenAI.Standard.text-embedding-3-small` | 100K tokens per minute (`AZURE_EMBEDDING_MODEL_CAPACITY=100`) |

If you set `AZURE_EMBEDDING_MODEL_DEPLOYMENT_TYPE=GlobalStandard`, check `OpenAI.GlobalStandard.text-embedding-3-small`
instead. For Global Standard `gpt-5.6-sol`, plan for at least 50K tokens per minute of capacity; more users need more
(see [Azure OpenAI model quota settings](azure_openai_model_quota_settings.md)).

## Let `azd up` check for you

When `AZURE_AI_SERVICE_LOCATION` isn't set, `azd up` asks for it and lists only regions with enough quota for both
models at the default capacities, using the `usageName` metadata on the `azureAiServiceLocation` parameter in
[infra/main.bicep](../infra/main.bicep).

## Check with the Azure CLI

Sign in, then list the free quota for both models in a region (replace `<REGION>`, for example `japaneast`):

```shell
az login
az cognitiveservices usage list --location <REGION> \
  --query "[?contains(name.value, 'gpt-5.6-sol') || contains(name.value, 'text-embedding-3-small')].{quota:name.value, used:currentValue, limit:limit}" \
  -o table
```

The free capacity for a deployment type is `limit - used`, in thousands of tokens per minute. Repeat for each candidate
region; the allowed regions are listed in the [Deployment Guide](DeploymentGuide.md#12-check-service-availability--quota).
In PowerShell, replace the trailing `\` line continuations with backticks (`` ` ``).

You can also see quota per region in the [Azure AI Foundry portal](https://ai.azure.com) under
**Management center > Quota**.

## If quota is short

- Pick another region with enough free quota for `AZURE_AI_SERVICE_LOCATION`.
- Lower the capacity before deploying, for example `azd env set AZURE_GPT_MODEL_CAPACITY 30`.
- Switch the embedding deployment to Global Standard (`azd env set AZURE_EMBEDDING_MODEL_DEPLOYMENT_TYPE GlobalStandard`),
  which uses a separate quota pool.
- [Request more quota](https://aka.ms/oai/stuquotarequest).

## Related documentation

* [Deploy with azd](DeploymentGuide.md)
* [Azure OpenAI model quota settings](azure_openai_model_quota_settings.md)
* [Troubleshooting](TroubleShootingSteps.md)
