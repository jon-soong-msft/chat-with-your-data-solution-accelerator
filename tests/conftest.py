"""
Global pytest fixtures for CWYD v2.
"""

import logging
import os
from collections.abc import Iterator

import pytest


@pytest.fixture(autouse=True)
def _reset_env(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """Strip all AZURE_*, CWYD_*, LOAD_*, ORCHESTRATOR-related env so each test
    starts from a deterministic baseline. Tests opt back in via monkeypatch.setenv."""
    for key in list(os.environ):
        if key.startswith(("AZURE_", "CWYD_", "LOAD_")) or key in {
            "ORCHESTRATOR",
            "DATABASE_TYPE",
            "LOG_LEVEL",
        }:
            monkeypatch.delenv(key, raising=False)
    yield


@pytest.fixture(autouse=True)
def _restore_logger_levels() -> Iterator[None]:
    """Undo logger-level changes made by app startup code (the backend
    lifespan raises the `backend` tree; Functions telemetry holds the
    `azure` tree at WARNING) so one test cannot change which log
    records a later test captures."""
    loggers = [logging.getLogger(name) for name in ("backend", "azure")]
    levels = [logger.level for logger in loggers]
    yield
    for logger, level in zip(loggers, levels):
        logger.setLevel(level)
