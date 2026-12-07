"""Tests for src/functions/core/ingestion_status.py."""

from typing import cast

import pytest
from azure.core.exceptions import AzureError
from azure.storage.blob.aio import BlobClient

from functions.core.ingestion_status import (
    MAX_INGESTION_ATTEMPTS,
    BlobStatusReporter,
    IngestionStage,
    IngestionStatusRecord,
    StatusReporter,
    describe_error,
    parse_status_metadata,
    queued_status,
)


class _FakeBlobClient:
    def __init__(self, *, fail: bool = False) -> None:
        self.blob_name = "doc.pdf"
        self.stamps: list[dict[str, str]] = []
        self._fail = fail

    async def set_blob_metadata(self, metadata: dict[str, str]) -> None:
        if self._fail:
            raise AzureError("storage down")
        self.stamps.append(metadata)


def _reporter(fake: _FakeBlobClient, *, attempt: int = 1) -> BlobStatusReporter:
    return BlobStatusReporter(
        cast(BlobClient, fake), ingestion_job_id="job-1", attempt=attempt
    )


def test_record_dumps_to_string_only_cwyd_metadata() -> None:
    record = IngestionStatusRecord(
        stage=IngestionStage.EMBEDDING,
        ingestion_job_id="job-1",
        updated_at="2026-01-01T00:00:00+00:00",
        chunk_count=12,
        attempt=1,
        max_attempts=5,
    )

    dumped = record.model_dump(mode="json", by_alias=True, exclude_none=True)

    assert dumped == {
        "cwyd_stage": "embedding",
        "cwyd_job_id": "job-1",
        "cwyd_updated_at": "2026-01-01T00:00:00+00:00",
        "cwyd_chunk_count": "12",
        "cwyd_attempt": "1",
        "cwyd_max_attempts": "5",
    }


def test_parse_round_trips_a_dumped_record_and_ignores_foreign_keys() -> None:
    record = IngestionStatusRecord(
        stage=IngestionStage.FAILED,
        ingestion_job_id="job-1",
        chunk_count=3,
        attempt=2,
        max_attempts=5,
        failed_stage=IngestionStage.INDEXING,
        error="RuntimeError: boom",
    )
    metadata = record.model_dump(mode="json", by_alias=True, exclude_none=True)
    metadata["owner"] = "someone-else"

    assert parse_status_metadata(metadata) == record


@pytest.mark.parametrize("metadata", [None, {}, {"owner": "x"}])
def test_parse_returns_none_for_untracked_blobs(
    metadata: dict[str, str] | None,
) -> None:
    assert parse_status_metadata(metadata) is None


def test_parse_logs_and_returns_none_for_an_unreadable_stamp(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level("WARNING", logger="functions.core.ingestion_status")

    assert parse_status_metadata({"cwyd_stage": "teleporting"}) is None
    assert any(
        r.message == "ignoring unreadable ingestion status metadata"
        for r in caplog.records
    )


def test_queued_status_carries_the_job_id_and_a_timestamp() -> None:
    record = queued_status("job-9")

    assert record.stage is IngestionStage.QUEUED
    assert record.ingestion_job_id == "job-9"
    assert record.updated_at is not None


def test_describe_error_is_single_line_ascii_and_bounded() -> None:
    message = describe_error(ValueError("bad\n  input \u2014 caf\u00e9 " + "x" * 400))

    assert message.startswith("ValueError: bad input ? caf? ")
    assert message.isascii()
    assert "\n" not in message
    assert len(message) == 300
    assert message.endswith("...")


def test_describe_error_falls_back_to_the_type_name() -> None:
    assert describe_error(TimeoutError()) == "TimeoutError"


@pytest.mark.asyncio
async def test_null_reporter_is_a_no_op() -> None:
    reporter = StatusReporter()

    await reporter.report(IngestionStage.EXTRACTING)
    await reporter.fail(RuntimeError("ignored"))


@pytest.mark.asyncio
async def test_blob_reporter_keeps_chunk_count_across_later_stages() -> None:
    fake = _FakeBlobClient()
    reporter = _reporter(fake, attempt=2)

    await reporter.report(IngestionStage.CHUNKING, chunk_count=7)
    await reporter.report(IngestionStage.INDEXED)

    assert [s["cwyd_stage"] for s in fake.stamps] == ["chunking", "indexed"]
    assert fake.stamps[-1]["cwyd_chunk_count"] == "7"
    assert fake.stamps[-1]["cwyd_attempt"] == "2"
    assert fake.stamps[-1]["cwyd_max_attempts"] == str(MAX_INGESTION_ATTEMPTS)
    assert "cwyd_error" not in fake.stamps[-1]


@pytest.mark.asyncio
async def test_blob_reporter_fail_records_the_stage_it_broke_in() -> None:
    fake = _FakeBlobClient()
    reporter = _reporter(fake)

    await reporter.report(IngestionStage.EMBEDDING)
    await reporter.fail(RuntimeError("quota exceeded"))

    stamp = fake.stamps[-1]
    assert stamp["cwyd_stage"] == "failed"
    assert stamp["cwyd_failed_stage"] == "embedding"
    assert stamp["cwyd_error"] == "RuntimeError: quota exceeded"


@pytest.mark.asyncio
async def test_blob_reporter_logs_and_reraises_storage_errors(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level("ERROR", logger="functions.core.ingestion_status")
    reporter = _reporter(_FakeBlobClient(fail=True))

    with pytest.raises(AzureError, match="storage down"):
        await reporter.report(IngestionStage.EXTRACTING)

    (record,) = [
        r for r in caplog.records if r.name == "functions.core.ingestion_status"
    ]
    assert record.operation == "set_blob_metadata"  # type: ignore[attr-defined]
    assert record.blob_filename == "doc.pdf"  # type: ignore[attr-defined]
    assert record.ingestion_job_id == "job-1"  # type: ignore[attr-defined]
