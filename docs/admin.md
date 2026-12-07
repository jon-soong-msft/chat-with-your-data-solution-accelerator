---
title: Admin and configuration
description: Manage documents and application settings from the admin pages built into the Chat with Your Data web app, and review the audit trail of admin and user activity.
ms.date: 2026-11-16
ms.topic: how-to
---

[Back to *Chat with your data* README](../README.md)

![Supporting documentation](images/supportingDocuments.png)

## Overview

Administration is part of the web app. There is no separate admin site to deploy or sign in to. The admin area appears in the same application under `/admin`, which redirects to the Ingest page at `/admin/ingest`. From there you can ingest documents, remove them, and adjust application settings.

> [!NOTE]
> Replace the images below with screenshots of your deployment.

## Access control

Anyone in your tenant can sign in through the Container Apps built-in authentication (Easy Auth) and chat, but only users who hold the **Admin** app role can open the admin area at `/admin` or call the admin API behind it. Other users don't see the **Admin** button, and opening an admin link shows an "Admin access required" message. The account that runs `azd up` gets the role automatically. To give others admin access, see [Admin role](authentication_setup.md#admin-role).

## Admin pages

The admin area has four pages.

| Page | Route | Purpose |
|------|-------|---------|
| Ingest | `/admin/ingest` | Upload documents or submit a URL to add content to the index. |
| Delete | `/admin/delete` | Remove documents from the index and their source blobs. |
| Configuration | `/admin/config` | Review and adjust application settings, including the chat orchestrator. |
| Activity log | `/admin/activity` | See who changed the configuration or the documents, and when. |

## Ingest documents

Use the Ingest page to upload files or submit a URL. Uploaded content is stored, queued, and processed by the ingestion worker, which parses, chunks, embeds, and indexes it. For the pipeline details, see [Document ingestion](document_ingestion.md). For the file types you can upload, see [Supported file types](supported_file_types.md).

Uploads and URLs share one **Ingestion pipeline** panel that shows where each document is: uploading, queued, downloading, Document Intelligence (or text extraction), chunking, embedding, indexing, or indexed. Each document is a single status row by default; select it (or **Expand all**) to see the animated pipeline stations, error details, and job information. The panel refreshes every 2 seconds while anything is in progress and every 15 seconds otherwise. Filter it by **In progress**, **Indexed**, or **Needs attention**. A failure shows the stage it broke in (or that it failed before processing started, or while downloading) and its error, and is marked as retrying while the queue still has attempts left. Uploads or URL fetches that fail in the browser offer **Retry**.

![Ingest data page with a live pipeline card for each document](images/screenshot-ingestion.png)

## Delete documents

Use the Delete page to remove a document from the index along with its source blob, so it no longer appears in chat answers or citations.

## Configuration

Use the Configuration page to review and adjust application settings for the deployment. Among those settings is the orchestrator selector, which chooses how chat answers are produced.

The selector offers the two orchestrators, `agent_framework` and `langgraph`. Switching between them takes effect at runtime, with no redeploy. The value shown by default reflects the deployed default, which follows the `databaseType` choice made at deployment: `postgresql` starts on `langgraph`, and `cosmosdb` starts on `agent_framework`. You can switch to the other orchestrator, and it is served on whichever index store the deployment uses. For the difference between the two, see [Architecture overview](architecture.md#orchestrators).

![Configuration page with the assistant type, instructions and orchestrator settings](images/screenshot-admin-config.png)

The store is fixed at deployment and is not an admin-page choice. The orchestrator, by contrast, is the runtime setting you change on this page. The two together decide the retrieval path: in `cosmosdb` mode the `agent_framework` orchestrator grounds through the Azure AI Foundry knowledge base (Foundry IQ), while every other combination retrieves with app-side search (`BaseSearch.search`). The following diagram traces that flow.

```mermaid
flowchart TD
    Deploy["Deploy time: databaseType / DATABASE_TYPE<br/>fixes the store, cosmosdb or postgresql.<br/>Not selectable on the admin page."]
    Default["Deploy-time default orchestrator, databaseType-derived:<br/>postgresql starts on langgraph, cosmosdb starts on agent_framework"]
    Admin["Admin Configuration page:<br/>select the orchestrator at runtime, no redeploy"]
    Request["Chat request routed to the selected orchestrator"]
    OrchDecision{"Selected orchestrator?"}
    StoreDecision{"Deployed store?"}
    Foundry["Azure AI Foundry knowledge base (Foundry IQ)"]
    AppSearchAF["App-side search, BaseSearch.search"]
    AppSearchLG["App-side search, BaseSearch.search"]

    Deploy --> Default --> Admin --> Request --> OrchDecision
    OrchDecision -->|agent_framework| StoreDecision
    OrchDecision -->|langgraph, either store| AppSearchLG
    StoreDecision -->|cosmosdb| Foundry
    StoreDecision -->|postgresql, pgvector| AppSearchAF
```

## Activity log

The Activity log page lists the latest 100 admin actions, newest first. Each row shows when the action happened (in your browser's time zone), who did it (their sign-in name; hover over it to see their Microsoft Entra object ID), and what it was:

* **Changed configuration**, with each setting that changed and its old and new value. `default` means the setting had no saved value and followed the deployment default. Long values such as prompts are shortened; hover over one to see the full text.
* **Uploaded document**, with the file name and size.
* **Added document from URL**, with the URL.
* **Reprocessed all documents**, with how many documents were queued.
* **Deleted document**, with how many indexed chunks were removed and whether the source file was deleted.

Only actions that succeeded are listed. Actions recorded before sign-in names were captured show the object ID instead of a name.

![Activity log listing admin actions with who, when and what](images/screenshot-activity-log.png)

## Audit trail

The app keeps two append-only audit logs in its database, next to chat history. The app has no way to edit or delete them.

| Log | What is recorded | Where it's stored |
|-----|------------------|-------------------|
| Admin audit log | Configuration changes (who, and the before and after values) and document uploads, URL ingests, reprocess runs and deletions (who, which document, and the result). | Cosmos DB: items with `type` `admin_audit` in the `_system` partition. PostgreSQL: the `admin_audit` table. |
| User audit log | Chat deletions (who, the chat's title, when it was created and how many messages it had) and messages a safety guard blocked (who, the blocked message, the guard and the flagged categories). | Cosmos DB: items with `type` `user_audit` in each user's partition. PostgreSQL: the `user_audit` table. |

Each row records the user's Microsoft Entra object ID and, when the request came through the web app, their sign-in name. Requests relayed by the Microsoft 365 agent carry only the object ID.

Other records complete the trail:

* **Sign-ins**: the Microsoft Entra ID sign-in logs for the app registration used for sign-in.
* **Chats**: the conversations and messages in chat history, stored under each user's object ID. See [Chat history](chat_history.md).
* **Denied admin requests**: Application Insights traces with the message `admin request denied`, including the user and the reason.
* **Changes to Azure resources**: the Azure activity log.

Application Insights telemetry, container logs and resource diagnostic logs are kept for 365 days by default; set `LOG_ANALYTICS_RETENTION_DAYS` to change this (see [Customizing azd parameters](customizing_azd_parameters.md)). The audit logs in the database are kept until someone deletes them.

### Query the audit logs

With private networking turned on, the database and Log Analytics accept connections only from inside the virtual network, so run these queries from the jumpbox VM through Azure Bastion.

In Cosmos DB Data Explorer, on the chat history container:

```sql
SELECT c.createdAt, c.actorName, c.actor, c.action, c.target, c.metadata
FROM c WHERE c.type = 'admin_audit' ORDER BY c.createdAt DESC
```

```sql
SELECT c.createdAt, c.userName, c.userId, c.action, c.conversationId, c.content, c.metadata
FROM c WHERE c.type = 'user_audit' ORDER BY c.createdAt DESC
```

In PostgreSQL:

```sql
SELECT created_at, actor_name, actor, action, target, metadata
FROM admin_audit ORDER BY created_at DESC;

SELECT created_at, user_name, user_id, action, conversation_id, content, metadata
FROM user_audit ORDER BY created_at DESC;
```

In Application Insights, under **Logs**, for denied admin requests:

```kusto
AppTraces
| where Message == "admin request denied"
| project TimeGenerated, UserId = tostring(Properties.user_id), Reason = tostring(Properties.reason), Path = tostring(Properties.path)
```

## Related documentation

* [App authentication setup](authentication_setup.md)
* [Chat history](chat_history.md)
* [Document ingestion](document_ingestion.md)
* [Supported file types](supported_file_types.md)
