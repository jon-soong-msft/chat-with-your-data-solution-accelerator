"""Per-document ingestion progress, persisted as source-blob metadata.

Every document the pipeline ingests (admin file upload or admin URL
ingest) is stored as a blob in the documents container before it is
parsed. That blob is therefore the natural, durable home for its own
progress record: the admin upload stamps ``queued`` when it writes the
blob, the ``batch_push`` worker stamps each stage it enters, and the
admin ``GET /api/admin/documents/status`` route reads the stamps back
via ``list_blobs(include=["metadata"])``. No extra table, queue, or
infrastructure is needed -- the shared managed identity already holds
Storage Blob Data Contributor on the account.

``set_blob_metadata`` does not raise an Event Grid ``BlobCreated``
event, so stamping progress never re-triggers ingestion.

Wire contract: metadata keys are the ``cwyd_*`` serialization aliases
on :class:`IngestionStatusRecord`; every value is a string (Azure blob
metadata is ``dict[str, str]``) and must be ASCII, which
:func:`describe_error` guarantees for the free-text error field.
"""

import logging
import re
from collections.abc import Mapping
from datetime import UTC, datetime
from enum import StrEnum

from azure.core.exceptions import AzureError
from azure.storage.blob.aio import BlobClient
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_serializer

logger = logging.getLogger(__name__)

# Mirrors ``extensions.queues.maxDequeueCount`` in ``src/functions/host.json``:
# the attempt on which a still-failing message moves to the poison queue.
MAX_INGESTION_ATTEMPTS = 5

# Blob metadata values share an 8 KiB budget per blob; an error summary
# only needs to be long enough for an operator to recognise the cause.
_MAX_ERROR_CHARS = 300

_WHITESPACE_RUN = re.compile(r"\s+")


class IngestionStage(StrEnum):
    """Where a document currently is in the ingestion pipeline.

    Ordered as the pipeline runs: ``queued`` (stored, waiting for a
    worker) -> ``downloading`` (worker fetching the blob) ->
    ``extracting`` (Document Intelligence / text extraction) ->
    ``chunking`` -> ``embedding`` -> ``indexing`` -> ``indexed``.
    ``empty`` is the terminal state for a document with no extractable
    text; ``failed`` is stamped when an attempt raises (the queue may
    still retry it), with ``failed_stage`` naming the stage that was
    running -- ``queued`` there means the worker failed while preparing,
    before the document was touched.
    """

    QUEUED = "queued"
    DOWNLOADING = "downloading"
    EXTRACTING = "extracting"
    CHUNKING = "chunking"
    EMBEDDING = "embedding"
    INDEXING = "indexing"
    INDEXED = "indexed"
    EMPTY = "empty"
    FAILED = "failed"


def _metadata_field(key: str) -> str:
    return f"cwyd_{key}"


class IngestionStatusRecord(BaseModel):
    """One progress stamp, round-tripped through blob metadata.

    Field names are the Python surface; the ``cwyd_*`` aliases are the
    on-blob metadata keys (valid C# identifiers, as Azure requires).
    ``extra="ignore"`` because the blob may carry unrelated metadata.
    """

    model_config = ConfigDict(frozen=True, extra="ignore", populate_by_name=True)

    stage: IngestionStage = Field(
        validation_alias=_metadata_field("stage"),
        serialization_alias=_metadata_field("stage"),
    )
    ingestion_job_id: str | None = Field(
        default=None,
        validation_alias=_metadata_field("job_id"),
        serialization_alias=_metadata_field("job_id"),
    )
    updated_at: str | None = Field(
        default=None,
        validation_alias=_metadata_field("updated_at"),
        serialization_alias=_metadata_field("updated_at"),
    )
    chunk_count: int | None = Field(
        default=None,
        ge=0,
        validation_alias=_metadata_field("chunk_count"),
        serialization_alias=_metadata_field("chunk_count"),
    )
    attempt: int | None = Field(
        default=None,
        ge=1,
        validation_alias=_metadata_field("attempt"),
        serialization_alias=_metadata_field("attempt"),
    )
    max_attempts: int | None = Field(
        default=None,
        ge=1,
        validation_alias=_metadata_field("max_attempts"),
        serialization_alias=_metadata_field("max_attempts"),
    )
    failed_stage: IngestionStage | None = Field(
        default=None,
        validation_alias=_metadata_field("failed_stage"),
        serialization_alias=_metadata_field("failed_stage"),
    )
    error: str | None = Field(
        default=None,
        validation_alias=_metadata_field("error"),
        serialization_alias=_metadata_field("error"),
    )

    @field_serializer("chunk_count", "attempt", "max_attempts")
    def _serialize_count(self, value: int | None) -> str | None:
        # Blob metadata values are strings on the wire.
        return None if value is None else str(value)


STAGE_METADATA_KEY = _metadata_field("stage")


def utcnow_iso() -> str:
    """Current UTC time as an ISO-8601 string (the ``updated_at`` format)."""
    return datetime.now(UTC).isoformat()


def describe_error(exc: Exception) -> str:
    """Summarise ``exc`` as a single ASCII line that fits blob metadata."""
    raw = f"{type(exc).__name__}: {exc}" if str(exc) else type(exc).__name__
    collapsed = _WHITESPACE_RUN.sub(" ", raw).strip()
    ascii_only = collapsed.encode("ascii", "replace").decode("ascii")
    if len(ascii_only) > _MAX_ERROR_CHARS:
        return f"{ascii_only[: _MAX_ERROR_CHARS - 3]}..."
    return ascii_only


def queued_status(ingestion_job_id: str) -> IngestionStatusRecord:
    """The stamp written alongside a freshly stored document."""
    return IngestionStatusRecord(
        stage=IngestionStage.QUEUED,
        ingestion_job_id=ingestion_job_id,
        updated_at=utcnow_iso(),
    )


def parse_status_metadata(
    metadata: Mapping[str, str] | None,
) -> IngestionStatusRecord | None:
    """Read a progress record back from blob metadata.

    Returns ``None`` for a blob the pipeline has never stamped (stored
    before progress tracking existed, or written by another tool). A
    stamp that no longer validates is logged and also treated as
    untracked so one bad blob never fails the whole listing.
    """
    if not metadata or STAGE_METADATA_KEY not in metadata:
        return None
    try:
        return IngestionStatusRecord.model_validate(dict(metadata))
    except ValidationError as exc:
        logger.warning(
            "ignoring unreadable ingestion status metadata",
            extra={
                "operation": "parse_status_metadata",
                "error": str(exc),
            },
        )
        return None


class StatusReporter:
    """No-op progress sink; the default when no blob is attached.

    :class:`BlobStatusReporter` overrides both hooks to persist each
    stamp. Pipeline code calls :meth:`report` on entering a stage and
    :meth:`fail` when an attempt raises.
    """

    async def report(
        self, stage: IngestionStage, *, chunk_count: int | None = None
    ) -> None:
        return None

    async def fail(self, exc: Exception) -> None:
        return None


class BlobStatusReporter(StatusReporter):
    """Persist progress stamps onto the source blob's metadata.

    Remembers the last stage entered so :meth:`fail` can record *where*
    the attempt broke, and carries the queue attempt number so the
    admin UI can tell a retrying failure from a final one.
    """

    def __init__(
        self,
        blob_client: BlobClient,
        *,
        ingestion_job_id: str,
        attempt: int = 1,
        max_attempts: int = MAX_INGESTION_ATTEMPTS,
    ) -> None:
        self._blob_client = blob_client
        self._ingestion_job_id = ingestion_job_id
        self._attempt = attempt
        self._max_attempts = max_attempts
        self._stage = IngestionStage.QUEUED
        self._chunk_count: int | None = None

    async def report(
        self, stage: IngestionStage, *, chunk_count: int | None = None
    ) -> None:
        self._stage = stage
        if chunk_count is not None:
            self._chunk_count = chunk_count
        await self._write(
            IngestionStatusRecord(
                stage=stage,
                ingestion_job_id=self._ingestion_job_id,
                updated_at=utcnow_iso(),
                chunk_count=self._chunk_count,
                attempt=self._attempt,
                max_attempts=self._max_attempts,
            )
        )

    async def fail(self, exc: Exception) -> None:
        await self._write(
            IngestionStatusRecord(
                stage=IngestionStage.FAILED,
                ingestion_job_id=self._ingestion_job_id,
                updated_at=utcnow_iso(),
                chunk_count=self._chunk_count,
                attempt=self._attempt,
                max_attempts=self._max_attempts,
                failed_stage=self._stage,
                error=describe_error(exc),
            )
        )

    async def _write(self, record: IngestionStatusRecord) -> None:
        try:
            await self._blob_client.set_blob_metadata(
                metadata=record.model_dump(
                    mode="json", by_alias=True, exclude_none=True
                )
            )
        except AzureError:
            logger.exception(
                "ingestion status write failed",
                extra={
                    "operation": "set_blob_metadata",
                    "blob_filename": self._blob_client.blob_name,
                    "ingestion_job_id": self._ingestion_job_id,
                    "stage": record.stage,
                },
            )
            raise
