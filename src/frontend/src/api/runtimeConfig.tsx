/**
 * Runtime backend-URL seam. `GET /config` (served by `frontend_app.py`)
 * always reports an empty backend URL in production: the frontend
 * reverse-proxies `/api/*` to the backend Container App (see
 * `proxy_backend` in `frontend_app.py`, pointed server-side at
 * `BACKEND_API_URL` -- internal-only in the deployed topology, or any
 * external backend for a standalone `frontend-only` deployment), so every
 * REST wrapper's relative `/api/...` path already resolves correctly
 * against the frontend's own origin. `App.tsx` calls `loadRuntimeConfig()`
 * once at boot; every REST wrapper reads the resolved origin synchronously
 * via `getBackendUrl()`.
 *
 * Fallback order for `getBackendUrl()`:
 *   1. the value fetched from `/config` (empty string, once
 *      `loadRuntimeConfig` resolves);
 *   2. the build-time `VITE_BACKEND_URL` (empty when unset) -- only
 *      reached when `/config` itself is unreachable, which is the normal
 *      state for the Vite dev server (no `frontend_app.py` in that
 *      process at all), keeping local dev and the existing unit tests
 *      working unchanged.
 */

const CONFIG_URL = "/config";

interface FrontendConfig {
  backendUrl: string;
}

let cachedBackendUrl: string | null = null;
let inFlight: Promise<void> | null = null;

/**
 * Backend base URL, read synchronously by every REST wrapper. Returns
 * the `/config` value once loaded, else the build-time env fallback.
 */
export function getBackendUrl(): string {
  if (cachedBackendUrl !== null) {
    return cachedBackendUrl;
  }
  return (import.meta.env.VITE_BACKEND_URL as string | undefined) ?? "";
}

/**
 * Fetch `/config` once and cache `backendUrl`. Idempotent: concurrent
 * and repeat calls share a single in-flight request, and a resolved
 * cache short-circuits without a network round trip. On any failure the
 * cache is left unset so `getBackendUrl()` keeps using the env fallback.
 */
export function loadRuntimeConfig(): Promise<void> {
  if (cachedBackendUrl !== null) {
    return Promise.resolve();
  }
  if (inFlight !== null) {
    return inFlight;
  }
  inFlight = (async () => {
    try {
      const response = await fetch(CONFIG_URL, {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        return;
      }
      const body = (await response.json()) as Partial<FrontendConfig>;
      if (typeof body.backendUrl === "string") {
        cachedBackendUrl = body.backendUrl;
      }
    } catch {
      // Network or parse failure: leave the cache unset so
      // getBackendUrl() falls back to the build-time env value.
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Clear cached state. Test-only seam for isolation between cases. */
export function resetRuntimeConfig(): void {
  cachedBackendUrl = null;
  inFlight = null;
}
