"""Request model for :func:`functions.batch_start.handler.batch_start_handler`.

``batch_start`` kicks off (or re-kicks) ingestion for a blob-storage
prefix by fanning work out onto a queue consumed by the ``batch_push``
blueprint. The backend's admin reprocess route calls the handler
in-process (there is no HTTP trigger); this module owns its request
DTO.

Field-name fidelity: v1 ``code/backend/batch/batch_start_processing.py``
takes no body and reads the container name from environment via
``env_helper.AZURE_BLOB_CONTAINER_NAME``. v2 passes the container name
explicitly so one caller can drive multiple containers / prefixes
without redeploying. The ``container_name`` field name matches v1's
snake_case usage in
``code/backend/batch/utilities/helpers/azure_blob_storage_client.py``.
"""

from pydantic import BaseModel, ConfigDict, Field


class BatchStartRequest(BaseModel):
    """Request to start (or re-start) ingestion for a blob-storage prefix.

    The DTO is storage-shape agnostic: ``batch_start_handler`` is
    responsible for translating it into queue messages for
    ``batch_push``.
    """

    model_config = ConfigDict(frozen=True, extra="forbid", str_strip_whitespace=True)

    container_name: str = Field(min_length=1)
    prefix: str | None = None
    force_reindex: bool = False
