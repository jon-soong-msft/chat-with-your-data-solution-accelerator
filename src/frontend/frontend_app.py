"""Production frontend ASGI app: serve the Vite-built SPA.

Single-runtime container: FastAPI serves the contents of `dist/`. A
catch-all route returns the requested file when it exists on disk and
falls back to `index.html` for every other path, so client-side
BrowserRouter deep links (for example `/admin/ingest`) and hard
refreshes resolve to the SPA entry point instead of a 404.

It also reverse-proxies `/api/*` to the backend Container App (see
`proxy_backend` below) and exposes `GET /config`, which always reports
an empty `backendUrl` so the SPA's own fetch calls stay same-origin
relative paths resolved by that proxy -- the backend's own ingress is
internal-only (unreachable from the public internet), so there is no
backend origin to hand the browser in the first place. `BACKEND_API_URL`
still flows into this container (unchanged), but now only this server
process reads it, to know where to forward proxied requests.

The dev profile keeps using Vite's HMR server unchanged (its own
`server.proxy` config in `vite.config.ts` does the equivalent same-origin
forwarding for local development); in production this module runs under
uvicorn (see the `containers[].command` on the frontend Container App in
`infra/bicep/main.bicep` / `infra/avm/main.bicep`).
"""

import base64
import json
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import FastAPI, Header, Request
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.background import BackgroundTask

# `DIST_DIR` env var lets tests point at a fixture without rebuilding.
# Default resolves next to this module so it serves unchanged on App
# Service (server + `dist/` co-located under the app root) and in the
# Docker prod stage (both under `/usr/src/app`).
_DIST_DIR = Path(
    os.environ.get("DIST_DIR", str(Path(__file__).resolve().parent / "dist"))
)

# Backend base URL for the server-side proxy only -- never exposed to the
# browser (see `get_config`). Read once at import time; tests re-import
# this module after setting the env var (see `tests/frontend_app/`).
_BACKEND_API_URL = os.environ.get("BACKEND_API_URL", "").rstrip("/")

# Whether Container Apps Easy Auth fronts this app. With it on, the platform
# sets the `x-ms-client-principal*` identity headers after sign-in and drops
# any copy a client sends, so the proxy can forward them for the backend's
# per-user history and Admin role check. With it off nothing vouches for
# those headers, so the proxy strips them. Set by infra and the postprovision
# Easy Auth hook to match the platform setting.
_EASY_AUTH_ENABLED = os.environ.get("EASY_AUTH_ENABLED", "").strip().lower() in {
    "1",
    "true",
    "yes",
}
_IDENTITY_HEADER_PREFIX = "x-ms-client-principal"

# Hop-by-hop headers (RFC 9110 §7.6.1) plus Host: each side of a proxy
# hop recomputes these itself, so forwarding them verbatim is wrong.
_HOP_BY_HOP_HEADERS = frozenset(
    {
        "connection",
        "keep-alive",
        "proxy-authenticate",
        "proxy-authorization",
        "te",
        "trailer",
        "transfer-encoding",
        "upgrade",
        "host",
        "content-length",
    }
)

_proxy_client = httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=10.0))


@asynccontextmanager
async def _lifespan(_: FastAPI) -> AsyncIterator[None]:
    yield
    await _proxy_client.aclose()


app = FastAPI(title="cwyd-frontend", lifespan=_lifespan)


class FrontendConfig(BaseModel):
    """Runtime config the SPA fetches once at boot from `GET /config`.

    `backend_url` is always empty (serialized to the wire as
    `backendUrl`): the SPA's API calls are same-origin relative paths,
    proxied internally by `proxy_backend` to the backend's own URL,
    which this process never hands to the browser.
    """

    model_config = ConfigDict(frozen=True, extra="forbid")

    backend_url: str = Field(default="", serialization_alias="backendUrl")


@app.get("/config")
def get_config() -> FrontendConfig:
    """Return the browser-facing runtime config (always an empty backend URL)."""
    return FrontendConfig()


@app.api_route(
    "/api/{path:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
)
async def proxy_backend(path: str, request: Request) -> Response:
    """Reverse-proxy ``/api/*`` to the backend Container App.

    The backend's ingress is internal-only, so this process is the only
    thing that can reach it. With Easy Auth on, this process sits behind
    its sign-in gate, so a request reaching this handler is already
    authenticated. The ``x-ms-client-principal*`` identity headers are
    forwarded only when ``EASY_AUTH_ENABLED`` says Easy Auth set them;
    otherwise they are dropped so a browser cannot claim another user's
    identity or the Admin role. All other headers are forwarded as-is.
    Both the request and response bodies stream through in constant
    memory, so this works for the chat SSE stream and large document
    uploads/downloads alike.
    """
    if not _BACKEND_API_URL:
        return JSONResponse(
            {"detail": "Backend is not configured for this deployment."},
            status_code=503,
        )
    upstream_request = _proxy_client.build_request(
        request.method,
        f"{_BACKEND_API_URL}/api/{path}",
        headers=[
            (name, value)
            for name, value in request.headers.items()
            if name.lower() not in _HOP_BY_HOP_HEADERS
            and (
                _EASY_AUTH_ENABLED
                or not name.lower().startswith(_IDENTITY_HEADER_PREFIX)
            )
        ],
        params=request.query_params.multi_items(),
        content=request.stream(),
    )
    upstream_response = await _proxy_client.send(upstream_request, stream=True)
    return StreamingResponse(
        upstream_response.aiter_raw(),
        status_code=upstream_response.status_code,
        headers={
            name: value
            for name, value in upstream_response.headers.items()
            if name.lower() not in _HOP_BY_HOP_HEADERS
        },
        background=BackgroundTask(upstream_response.aclose),
    )


@app.get("/.auth/me")
def auth_me(
    principal: str = Header(default="", alias="x-ms-client-principal"),
    principal_id: str = Header(default="", alias="x-ms-client-principal-id"),
    principal_name: str = Header(default="", alias="x-ms-client-principal-name"),
) -> JSONResponse:
    """Serve the Easy Auth /.auth/me claims payload.

    Container Apps Easy Auth injects ``X-MS-CLIENT-PRINCIPAL`` (base64-
    encoded JSON with the full claim set), ``X-MS-CLIENT-PRINCIPAL-ID``
    (user object id or UPN), and ``X-MS-CLIENT-PRINCIPAL-NAME`` into every
    request from an authenticated user.  For unauthenticated requests Easy
    Auth blocks the call before it reaches this handler (``RedirectToLoginPage``
    mode).  We decode those headers and return the same array shape that App
    Service Easy Auth produces, so the SPA's ``getUserInfo()`` works without
    any browser-side changes.
    """
    if not principal:
        return JSONResponse(content=[])
    try:
        # base64 padding may be stripped -- add == to be safe.
        decoded = json.loads(
            base64.b64decode(principal + "==").decode("utf-8", errors="replace")
        )
        claims: list[dict[str, str]] = decoded.get("claims", [])
        provider_name: str = decoded.get("auth_typ", "aad")
    except Exception:
        return JSONResponse(content=[])
    return JSONResponse(
        content=[
            {
                "user_id": principal_id or principal_name,
                "user_claims": claims,
                "provider_name": provider_name,
            }
        ]
    )


@app.get("/{full_path:path}")
def serve_spa(full_path: str) -> FileResponse:
    """Serve a built file when it exists, else the SPA `index.html`.

    The on-disk file is returned only when the resolved candidate stays
    inside `dist/` (guards against `..` path traversal); every other
    request (unknown client routes, deep links, refreshes) resolves
    to `index.html` so the browser-side router can take over.

    Cache-control policy:
    - ``index.html``: ``no-store`` so the browser always re-fetches it,
      ensuring a new deployment is picked up immediately.
    - Hashed assets (``/assets/*``): ``max-age=31536000, immutable``
      so long-lived cache hits are safe (Vite embeds a content hash in
      every asset filename).
    """
    dist_root = _DIST_DIR.resolve()
    normalized_path = os.path.normpath(full_path).lstrip("/\\")
    if (
        normalized_path in ("", ".")
        or normalized_path.startswith("../")
        or normalized_path.startswith("..\\")
    ):
        return FileResponse(
            dist_root / "index.html",
            headers={"Cache-Control": "no-store, no-cache, must-revalidate"},
        )
    candidate = (dist_root / normalized_path).resolve()
    if candidate.is_file() and candidate.is_relative_to(dist_root):
        # Vite hashes asset filenames — safe to cache for a year.
        cache = (
            "public, max-age=31536000, immutable"
            if normalized_path.startswith("assets/")
            else "no-store, no-cache, must-revalidate"
        )
        return FileResponse(candidate, headers={"Cache-Control": cache})
    return FileResponse(
        dist_root / "index.html",
        headers={"Cache-Control": "no-store, no-cache, must-revalidate"},
    )
