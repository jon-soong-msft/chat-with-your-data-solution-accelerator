"""Tests for src/functions/core/telemetry.py."""

import logging

import pytest

from functions.core.telemetry import configure_telemetry


def test_configure_telemetry_noop_without_connection_string(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """No APPLICATIONINSIGHTS_CONNECTION_STRING -> telemetry stays off:
    configure_azure_monitor is never called and the helper returns False."""
    monkeypatch.delenv("APPLICATIONINSIGHTS_CONNECTION_STRING", raising=False)
    calls: list[str] = []
    monkeypatch.setattr(
        "functions.core.telemetry.configure_azure_monitor",
        lambda **kw: calls.append(kw["connection_string"]),
    )
    assert configure_telemetry() is False
    assert calls == []


def test_configure_telemetry_configures_when_connection_string_set(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The Functions host provides APPLICATIONINSIGHTS_CONNECTION_STRING;
    when set, the worker configures Azure Monitor with that value."""
    conn = (
        "InstrumentationKey=00000000-0000-0000-0000-000000000000;"
        "IngestionEndpoint=https://uksouth.in.applicationinsights.azure.com/"
    )
    monkeypatch.setenv("APPLICATIONINSIGHTS_CONNECTION_STRING", conn)
    captured: dict[str, str] = {}
    monkeypatch.setattr(
        "functions.core.telemetry.configure_azure_monitor",
        lambda **kw: captured.update(kw),
    )
    assert configure_telemetry() is True
    assert captured["connection_string"] == conn


def test_configure_telemetry_holds_azure_sdk_logs_at_warning(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The worker runs the root logger at INFO; the Azure SDK's INFO HTTP
    logs (the exporter's own uploads included) must not reach the
    exporter, or each upload logs the next in an endless loop."""
    monkeypatch.setenv("APPLICATIONINSIGHTS_CONNECTION_STRING", "InstrumentationKey=x")
    monkeypatch.setattr(
        "functions.core.telemetry.configure_azure_monitor", lambda **_kw: None
    )
    logging.getLogger("azure").setLevel(logging.NOTSET)
    assert configure_telemetry() is True
    assert logging.getLogger("azure").level == logging.WARNING
    http_logger = logging.getLogger("azure.core.pipeline.policies.http_logging_policy")
    assert not http_logger.isEnabledFor(logging.INFO)


def test_configure_telemetry_leaves_azure_logs_alone_when_disabled(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("APPLICATIONINSIGHTS_CONNECTION_STRING", raising=False)
    logging.getLogger("azure").setLevel(logging.NOTSET)
    assert configure_telemetry() is False
    assert logging.getLogger("azure").level == logging.NOTSET
