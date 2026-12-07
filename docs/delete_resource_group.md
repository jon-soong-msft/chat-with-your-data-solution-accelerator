# Deleting resources after a failed deployment

If you deployed with `azd`, run `azd down --purge` from the repository root to remove every resource this
accelerator created and purge the soft-deleted Azure AI accounts. The manual steps below are for cleaning up a failed
or partial deployment where `azd down` can't complete.

## 1. Delete the resource group

1. Open the [Azure portal](https://portal.azure.com/) and sign in.
2. Search for **Resource groups** and open the resource group of the failed deployment
   (`azd env get-value AZURE_RESOURCE_GROUP` prints its name).
3. Select **Delete resource group**, type the resource group name to confirm, and select **Delete**.

Deleting the resource group removes every resource in it. Container Apps also creates a managed
`<RESOURCE_GROUP>-infra` group for the environment's load balancer, which is removed with the environment.

With the Azure CLI:

```shell
az group delete --name <RESOURCE_GROUP> --yes
```

## 2. Purge soft-deleted Azure AI accounts

Azure AI Foundry, Content Safety and Speech accounts are soft-deleted for 48 hours, and a soft-deleted account keeps
its name and model quota. Purge them so a new deployment can reuse both:

```shell
az cognitiveservices account list-deleted --query "[].{name:name, location:location}" -o table
az cognitiveservices account purge --name <ACCOUNT_NAME> --resource-group <RESOURCE_GROUP> --location <REGION>
```

## 3. Delete the tenant objects

`azd up` creates objects in Microsoft Entra ID and Teams that aren't in the resource group:

- The sign-in app registration (`AZURE_EASY_AUTH_CLIENT_ID`):
  `az ad app delete --id <AZURE_EASY_AUTH_CLIENT_ID>`.
- With the Microsoft 365 agent, its Teams app in your org app catalog. Remove it in the Teams admin center under
  **Teams apps > Manage apps**.

## 4. Delete individual resources (if needed)

To keep the resource group and delete only some resources, open the resource group, select the resources, and select
**Delete**. If a resource fails to delete, check its **Locks** and remove the lock first.

## 5. Verify deletion

After a few minutes, refresh the **Resource groups** page and confirm the group, or the resources you deleted, no
longer appear.
