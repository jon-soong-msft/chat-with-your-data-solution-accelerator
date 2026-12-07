"""Tests for the prod frontend ASGI app (debt #Q3)."""

import importlib
import os
import sys
from pathlib import Path

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient


def _load_app(dist_dir: Path):
    """(Re)import the module with DIST_DIR pointed at a fixture."""
    os.environ["DIST_DIR"] = str(dist_dir)
    # Make src/frontend importable as a top-level module.
    frontend_src = Path(__file__).resolve().parents[2] / "src" / "frontend"
    sys.path.insert(0, str(frontend_src))
    sys.modules.pop("frontend_app", None)
    try:
        return importlib.import_module("frontend_app")
    finally:
        sys.path.remove(str(frontend_src))


def test_default_dist_dir_is_module_relative(tmp_path: Path) -> None:
    """With DIST_DIR unset the default resolves next to the module file.

    App Service deploys the server + `dist/` together under the app root
    (`/home/site/wwwroot`); the Docker prod stage co-locates them under
    `/usr/src/app`. A module-relative default serves both unchanged.
    """
    os.environ.pop("DIST_DIR", None)
    frontend_src = Path(__file__).resolve().parents[2] / "src" / "frontend"
    sys.path.insert(0, str(frontend_src))
    sys.modules.pop("frontend_app", None)
    try:
        module = importlib.import_module("frontend_app")
    finally:
        sys.path.remove(str(frontend_src))

    expected = (Path(module.__file__).resolve().parent / "dist").resolve()
    assert module._DIST_DIR.resolve() == expected


def test_serves_index_html_at_root(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<html><body>cwyd v2</body></html>")
    module = _load_app(tmp_path)
    client = TestClient(module.app)

    response = client.get("/")

    assert response.status_code == 200
    assert "cwyd v2" in response.text


def test_serves_static_asset(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<html></html>")
    assets = tmp_path / "assets"
    assets.mkdir()
    (assets / "app.js").write_text("console.log('hi');")
    module = _load_app(tmp_path)
    client = TestClient(module.app)

    response = client.get("/assets/app.js")

    assert response.status_code == 200
    assert "console.log" in response.text


def test_serves_index_html_for_spa_deep_link(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<html><body>cwyd v2 spa</body></html>")
    module = _load_app(tmp_path)
    client = TestClient(module.app)

    response = client.get("/admin/ingest")

    assert response.status_code == 200
    assert "cwyd v2 spa" in response.text


def test_unknown_nested_route_falls_back_to_index(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<html><body>fallback</body></html>")
    (tmp_path / "assets").mkdir()
    module = _load_app(tmp_path)
    client = TestClient(module.app)

    response = client.get("/assets/does-not-exist.js")

    assert response.status_code == 200
    assert "fallback" in response.text


def test_config_returns_empty_backend_url_even_when_env_is_set(tmp_path: Path) -> None:
    """GET /config never echoes BACKEND_API_URL -- that var is proxy-only.

    The SPA's API calls are same-origin relative paths resolved by
    `proxy_backend`; handing the browser a backend origin would be both
    useless (the backend's ingress is internal-only) and a needless
    information disclosure.
    """
    (tmp_path / "index.html").write_text("<html></html>")
    os.environ["BACKEND_API_URL"] = "https://backend.example.com"
    try:
        module = _load_app(tmp_path)
        client = TestClient(module.app)
        response = client.get("/config")
    finally:
        os.environ.pop("BACKEND_API_URL", None)

    assert response.status_code == 200
    assert response.json() == {"backendUrl": ""}


def test_config_defaults_to_empty_when_env_unset(tmp_path: Path) -> None:
    """With BACKEND_API_URL unset, /config returns an empty backendUrl."""
    (tmp_path / "index.html").write_text("<html></html>")
    os.environ.pop("BACKEND_API_URL", None)
    module = _load_app(tmp_path)
    client = TestClient(module.app)

    response = client.get("/config")

    assert response.status_code == 200
    assert response.json() == {"backendUrl": ""}


def test_config_route_takes_precedence_over_spa_catch_all(tmp_path: Path) -> None:
    """A `config` file in dist/ must not shadow the JSON /config route."""
    (tmp_path / "index.html").write_text("<html></html>")
    (tmp_path / "config").write_text("static file that must not win")
    os.environ.pop("BACKEND_API_URL", None)
    module = _load_app(tmp_path)
    client = TestClient(module.app)

    response = client.get("/config")

    assert response.status_code == 200
    assert response.json() == {"backendUrl": ""}


def _load_app_with_backend(tmp_path: Path, backend_app, *, easy_auth: bool = False):
    """(Re)import the module wired to an in-process fake backend ASGI app.

    Sets ``BACKEND_API_URL`` to an arbitrary base before importing (so
    `proxy_backend` builds request URLs against it), then swaps the
    module's shared `httpx.AsyncClient` for one whose transport is the
    fake backend app itself (`httpx.ASGITransport`) -- no real socket,
    no network, the request is dispatched in-process exactly like a real
    proxied call. ``easy_auth`` sets ``EASY_AUTH_ENABLED`` for the import.
    """
    os.environ["BACKEND_API_URL"] = "http://backend.internal"
    if easy_auth:
        os.environ["EASY_AUTH_ENABLED"] = "true"
    try:
        module = _load_app(tmp_path)
    finally:
        os.environ.pop("BACKEND_API_URL", None)
        os.environ.pop("EASY_AUTH_ENABLED", None)
    module._proxy_client = httpx.AsyncClient(
        transport=httpx.ASGITransport(app=backend_app),
        base_url="http://backend.internal",
    )
    return module


def test_proxy_forwards_get_request_and_response_body(tmp_path: Path) -> None:
    """GET /api/health reaches the fake backend and its body round-trips."""
    backend = FastAPI()

    @backend.get("/api/health")
    def health():
        return {"status": "pass"}

    (tmp_path / "index.html").write_text("<html></html>")
    module = _load_app_with_backend(tmp_path, backend)
    client = TestClient(module.app)

    response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {"status": "pass"}


def test_proxy_forwards_method_and_json_body(tmp_path: Path) -> None:
    """POST body and method reach the backend unchanged."""
    backend = FastAPI()

    @backend.post("/api/echo")
    async def echo(request: Request):
        return {"method": request.method, "body": await request.json()}

    (tmp_path / "index.html").write_text("<html></html>")
    module = _load_app_with_backend(tmp_path, backend)
    client = TestClient(module.app)

    response = client.post("/api/echo", json={"messages": ["hi"]})

    assert response.status_code == 200
    assert response.json() == {"method": "POST", "body": {"messages": ["hi"]}}


_IDENTITY_HEADERS = {
    "x-ms-client-principal-id": "6b2e1f54-1c2d-4a8b-9f0e-1234567890ab",
    "x-ms-client-principal-name": "user@contoso.com",
    "x-ms-client-principal": "eyJjbGFpbXMiOltdfQ==",
}


def _identity_echo_backend() -> FastAPI:
    backend = FastAPI()

    @backend.get("/api/history/conversations")
    def history(request: Request):
        return {name: request.headers.get(name) for name in _IDENTITY_HEADERS}

    return backend


def test_proxy_forwards_identity_headers_when_easy_auth_enabled(
    tmp_path: Path,
) -> None:
    """With Easy Auth on, the platform set the identity headers, so they
    pass through unchanged for the backend's history and Admin role check."""
    (tmp_path / "index.html").write_text("<html></html>")
    module = _load_app_with_backend(tmp_path, _identity_echo_backend(), easy_auth=True)
    client = TestClient(module.app)

    response = client.get("/api/history/conversations", headers=_IDENTITY_HEADERS)

    assert response.status_code == 200
    assert response.json() == _IDENTITY_HEADERS


def test_proxy_strips_identity_headers_when_easy_auth_disabled(
    tmp_path: Path,
) -> None:
    """Without Easy Auth nothing vouches for the identity headers, so a
    browser-supplied principal (for example a forged Admin role) is dropped."""
    (tmp_path / "index.html").write_text("<html></html>")
    module = _load_app_with_backend(tmp_path, _identity_echo_backend())
    client = TestClient(module.app)

    response = client.get("/api/history/conversations", headers=_IDENTITY_HEADERS)

    assert response.status_code == 200
    assert response.json() == dict.fromkeys(_IDENTITY_HEADERS)


def test_proxy_forwards_query_params(tmp_path: Path) -> None:
    backend = FastAPI()

    @backend.get("/api/admin/documents")
    def documents(request: Request):
        return {"query": dict(request.query_params)}

    (tmp_path / "index.html").write_text("<html></html>")
    module = _load_app_with_backend(tmp_path, backend)
    client = TestClient(module.app)

    response = client.get("/api/admin/documents", params={"status": "indexed"})

    assert response.status_code == 200
    assert response.json() == {"query": {"status": "indexed"}}


def test_proxy_forwards_backend_status_code(tmp_path: Path) -> None:
    backend = FastAPI()

    @backend.get("/api/admin/documents/missing")
    def not_found():
        return JSONResponse({"detail": "not found"}, status_code=404)

    (tmp_path / "index.html").write_text("<html></html>")
    module = _load_app_with_backend(tmp_path, backend)
    client = TestClient(module.app)

    response = client.get("/api/admin/documents/missing")

    assert response.status_code == 404
    assert response.json() == {"detail": "not found"}


def test_proxy_returns_503_when_backend_not_configured(tmp_path: Path) -> None:
    """With BACKEND_API_URL unset, /api/* 503s instead of hitting the SPA catch-all."""
    (tmp_path / "index.html").write_text("<html></html>")
    os.environ.pop("BACKEND_API_URL", None)
    module = _load_app(tmp_path)
    client = TestClient(module.app)

    response = client.get("/api/health")

    assert response.status_code == 503
    assert "detail" in response.json()
