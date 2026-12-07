"""Tests for src/functions/function_app.py."""

from functions.function_app import app


def test_app_registers_no_http_triggers() -> None:
    # Security (RMiT assessment gap G-03): the ingestion Function app is
    # queue-triggered only. The backend runs the shared ingestion code
    # in-process, so an HTTP route here only adds attack surface. A route
    # that is genuinely needed must require Microsoft Entra ID
    # authentication and change this test deliberately.
    http_functions = [
        fn.get_function_name() for fn in app.get_functions() if fn.is_http_function()
    ]
    assert http_functions == []
