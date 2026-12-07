"""Modular RAG indexing pipeline host. Registers the queue-triggered
ingestion blueprints: :mod:`functions.batch_push` (``doc-processing``
queue -> parse, chunk, embed, index) and :mod:`functions.blob_event`
(``blob-events`` queue -> ingest or de-index the blob behind a Storage
event).

The app serves no HTTP routes. The backend admin routes run the shared
ingestion code (URL fetch, batch fan-out) in-process, so the Functions
host only needs its queue triggers, and its Container Apps ingress is
internal to the environment. ``tests/functions/test_function_app.py``
fails if an HTTP trigger is registered; any route added later must
require Microsoft Entra ID authentication. ``http_auth_level`` is
``FUNCTION`` (the SDK default) so such a route fails closed rather than
anonymous.
"""

import azure.functions as func

from functions.batch_push.blueprint import bp as batch_push_bp
from functions.blob_event.blueprint import bp as blob_event_bp
from functions.core.telemetry import configure_telemetry

# Wire Azure Monitor export before registering functions (no-op when the
# App Insights connection string is absent). Logic lives in
# functions.core.telemetry so this module stays a thin registration surface.
configure_telemetry()

app = func.FunctionApp(http_auth_level=func.AuthLevel.FUNCTION)
app.register_functions(batch_push_bp)
app.register_functions(blob_event_bp)
