---
title: Document ingestion
description: How Chat with Your Data turns uploaded documents and URLs into a searchable vector index.
ms.date: 2026-11-11
ms.topic: concept
---

[Back to *Chat with your data* README](../README.md)

![Supporting documentation](images/supportingDocuments.png)

## Overview

Ingestion turns your documents into a searchable vector index. When an admin uploads a file or submits a URL, the content is stored, queued, and processed by the ingestion worker, which parses, chunks, embeds, and writes it to the index. The pipeline runs on queues, so large batches process reliably and retry on failure.

The ingestion worker is an Azure Functions app that runs only queue triggers. It exposes no HTTP endpoints, and its ingress is internal to the Container Apps environment. Uploads, URL ingestion, and reprocessing all go through the backend admin API.

## Pipeline

```mermaid
flowchart LR
  UP[Admin uploads doc or URL<br/>frontend admin page] --> BLOB[(Storage blob)]
  BLOB -->|default: direct_enqueue| Q2[[doc-processing queue]]
  BLOB -.optional: event_grid.-> EG[Event Grid] --> Q1[[blob-events queue]]
  Q1 --> BE[blob_event] --> Q2
  RP[Admin reprocess<br/>batch_start fan-out] --> Q2
  Q2 --> BP[batch_push<br/>parse, chunk, embed]
  BP --> IDX[(Vector index<br/>AI Search or pgvector)]
```

## Stages

1. **Upload.** An admin uploads a document or submits a URL from the admin pages. Files, and the content downloaded from a URL, land in a storage blob.
2. **Detect.** How a new blob is picked up depends on the `ingestionTrigger` deploy-time setting. By default (`direct_enqueue`), the backend enqueues the document-processing message itself when it writes the blob, with no Event Grid in the path. In the optional `event_grid` mode, a storage Event Grid subscription raises a blob event onto the blob-events queue, which the ingestion worker translates into a processing message.
3. **Batch.** The pipeline expands a blob or batch into per-document work items on the processing queue.
4. **Process.** The ingestion worker parses each document, splits it into chunks, generates embeddings, and writes the chunks to the vector index.
5. **Index.** Processed chunks are written to Azure AI Search in `cosmosdb` mode, or to PostgreSQL with `pgvector` in `postgresql` mode.

## Reliability

The pipeline uses storage queues between stages. If a stage fails, the message is retried, and messages that fail repeatedly move to a poison queue for inspection instead of blocking the batch.

## Progress tracking

Each document's progress is recorded as metadata on its own source blob, so status survives restarts and needs no extra infrastructure. The admin upload stamps `queued` when it stores the blob. The ingestion worker then stamps each stage immediately before that stage's work starts: `downloading` (fetching the blob), `extracting` (Document Intelligence or plain-text extraction), `chunking`, `embedding`, `indexing`, and finally `indexed`. Extraction and chunking are separate parser steps, so each is reported while it actually runs. A document with no extractable text ends as `empty`. When an attempt fails, the worker stamps `failed` with the stage that was running, a short error summary, and the queue attempt number (`cwyd_attempt` of `cwyd_max_attempts`), so you can tell a failure that will be retried from one that went to the poison queue. A failure stamped while still `queued` means the worker failed while preparing (for example, search index setup), before it touched the document. Writing metadata doesn't raise a `BlobCreated` event, so tracking never retriggers ingestion.

`GET /api/admin/documents/status` returns every document in the documents container with its current stage, newest activity first. The **Ingestion pipeline** panel on the admin Ingest page reads it to animate each upload and URL through the stages. Documents stored before progress tracking existed show **No pipeline record** until they're reprocessed.

![The Ingestion pipeline panel following each document from upload to indexed](images/screenshot-ingestion.png)

## Supported content

For the file formats you can ingest, see [Supported file types](supported_file_types.md). To add content, see [Admin and configuration](admin.md).

## Related documentation

* [Architecture overview](architecture.md)
* [Admin and configuration](admin.md)
* [Supported file types](supported_file_types.md)
