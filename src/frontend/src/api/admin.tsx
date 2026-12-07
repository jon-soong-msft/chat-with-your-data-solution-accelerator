/**
 * REST client for the v2 admin surface. Mirrors the hand-rolled
 * `speech.ts` + `streamChat.ts` pattern -- one typed fetch wrapper
 * per endpoint, no OpenAPI generator wired in v2 yet.
 *
 * Backend surface: in deployed (production) environments every route
 * requires the Entra `Admin` app role, read from the Easy Auth principal
 * -- 401 when the caller is not signed in, 403 without the role. Local
 * runs skip the check.
 */
import type {
  AdminActivityResponse,
  AdminConfig,
  AdminConfigPatch,
  AdminStatus,
  AssistantTypePresets,
  DeleteDocumentResponse,
  EffectiveAdminConfig,
  IngestionStatusResponse,
  IngestUrlRequest,
  IngestUrlResponse,
  ListDocumentsResponse,
  ReprocessResponse,
  RuntimeConfig,
  UploadResponse,
} from "@/models/admin";
import { AdminAccess } from "@/models/admin";
import { userIdHeaders } from "@/api/auth";
import { getBackendUrl, loadRuntimeConfig } from "@/api/runtimeConfig";

const ADMIN_STATUS_URL = "/api/admin/status";
const ADMIN_CONFIG_URL = "/api/admin/config";
const ADMIN_CONFIG_EFFECTIVE_URL = "/api/admin/config/effective";
const ADMIN_DOCUMENTS_URL = "/api/admin/documents";
const ADMIN_DOCUMENTS_INGEST_URL = "/api/admin/documents/url";
const ADMIN_DOCUMENTS_REPROCESS_URL = "/api/admin/documents/reprocess";
const ADMIN_DOCUMENTS_STATUS_URL = "/api/admin/documents/status";
const ADMIN_ACTIVITY_URL = "/api/admin/activity";

/**
 * Base for the backend API. Delegates to the runtime `getBackendUrl()`
 * seam, which resolves to an empty string in every deployed topology
 * (the frontend's own `/api/*` reverse proxy handles the backend hop
 * server-side -- see `proxy_backend` in `frontend_app.py`) and falls back
 * to build-time `VITE_BACKEND_URL` only for the Vite dev server, where
 * `/config` doesn't exist. Mirrors the `backendUrl()` seam in
 * `conversationHistory.tsx` and the `apiUrl()` seam in `HistoryPanel.tsx`.
 */
function backendUrl(): string {
  return getBackendUrl();
}

/** Join the backend base (trailing slash trimmed) with an API path.
 * Awaits `loadRuntimeConfig()` so the URL is always resolved against
 * the real backend origin, never the SPA catch-all. */
async function apiUrl(path: string): Promise<string> {
  await loadRuntimeConfig();
  return `${backendUrl().replace(/\/$/, "")}${path}`;
}

/**
 * Structured object form of FastAPI's `detail` field. The backend
 * 422 RAI gate (`backend.routers.admin.patch_config_endpoint`)
 * stamps `{msg, field, reason}` so callers can render a per-field
 * inline rejection without resorting to regex on the message.
 */
export interface AdminApiErrorDetailObject {
  msg?: string;
  field?: string;
  reason?: string;
}

export type AdminApiErrorDetail = string | AdminApiErrorDetailObject;

export interface AdminApiErrorBody {
  detail?: AdminApiErrorDetail;
}

/**
 * Typed Error thrown by `patchAdminConfig` on a non-2xx response.
 * Exposes the raw HTTP status and the parsed JSON body so callers
 * can branch on 422 RAI rejections vs. 401/403 RBAC vs. 5xx.
 *
 * `body` is `null` when the response body was empty or unparseable.
 */
export class AdminApiError extends Error {
  readonly status: number;
  readonly body: AdminApiErrorBody | null;
  constructor(
    operation: string,
    status: number,
    body: AdminApiErrorBody | null,
  ) {
    super(`${operation}: request failed with status ${status}`);
    this.name = "AdminApiError";
    this.status = status;
    this.body = body;
  }
}

async function parseErrorBody(
  response: Response,
): Promise<AdminApiErrorBody | null> {
  const text = await response.text().catch(() => "");
  if (text === "") {
    return null;
  }
  try {
    return JSON.parse(text) as AdminApiErrorBody;
  } catch {
    return null;
  }
}

/**
 * Fetch the sanitized backend status snapshot.
 *
 * @throws AdminApiError when the response status is not 2xx. Its
 * `status` distinguishes 401 (not signed in), 403 (signed in without
 * the Admin role), and 5xx (backend down).
 */
export async function getAdminStatus(): Promise<AdminStatus> {
  const response = await fetch(await apiUrl(ADMIN_STATUS_URL), {
    method: "GET",
    headers: { Accept: "application/json", ...userIdHeaders() },
  });
  if (!response.ok) {
    throw new AdminApiError(
      "getAdminStatus",
      response.status,
      await parseErrorBody(response),
    );
  }
  const body = (await response.json()) as AdminStatus;
  return body;
}

/**
 * Probe whether the current user may use the admin console, by calling
 * `getAdminStatus()`: `Granted` on success, `Denied` on 401/403, and
 * `Unavailable` on any other failure, so a backend outage is not
 * reported to an admin as missing access.
 */
export async function probeAdminAccess(): Promise<AdminAccess> {
  try {
    await getAdminStatus();
    return AdminAccess.Granted;
  } catch (err) {
    if (err instanceof AdminApiError && (err.status === 401 || err.status === 403)) {
      return AdminAccess.Denied;
    }
    return AdminAccess.Unavailable;
  }
}

/**
 * Fetch + parse + embed + index a single URL.
 *
 * `ingestion_job_id` is server-generated -- callers pass just the
 * URL and the backend stamps the correlation id surfaced in logs.
 *
 * @throws Error on non-2xx (422 invalid URL shape, 503 storage /
 * search not configured, 401/403 RBAC, 5xx backend down).
 */
export async function addDocumentUrl(url: string): Promise<IngestUrlResponse> {
  const requestBody: IngestUrlRequest = { url };
  const response = await fetch(await apiUrl(ADMIN_DOCUMENTS_INGEST_URL), {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...userIdHeaders(),
    },
    body: JSON.stringify(requestBody),
  });
  if (!response.ok) {
    throw new Error(
      `addDocumentUrl: request failed with status ${response.status}`,
    );
  }
  const body = (await response.json()) as IngestUrlResponse;
  return body;
}

/**
 * Upload a single document file and enqueue it for indexing.
 *
 * Multipart body with the form key `file` (matches the FastAPI
 * `UploadFile = File(...)` route parameter name).
 *
 * @throws Error on non-2xx (413 oversize, 415 unsupported extension,
 * 422 missing / empty filename, 503 storage not configured,
 * 401/403 RBAC, 5xx backend down).
 */
export async function uploadDocument(file: File): Promise<UploadResponse> {
  const formData = new FormData();
  formData.append("file", file, file.name);
  const response = await fetch(await apiUrl(ADMIN_DOCUMENTS_URL), {
    method: "POST",
    headers: { Accept: "application/json", ...userIdHeaders() },
    body: formData,
  });
  if (!response.ok) {
    throw new Error(
      `uploadDocument: request failed with status ${response.status}`,
    );
  }
  const body = (await response.json()) as UploadResponse;
  return body;
}

/**
 * Fan every blob in the documents container onto the push queue so
 * every existing document is re-parsed, re-embedded, and re-pushed
 * through the same pipeline a freshly-uploaded file traverses.
 *
 * @throws Error on non-2xx (503 storage / queue not configured,
 * 401/403 RBAC, 5xx backend down).
 */
export async function reprocessAll(): Promise<ReprocessResponse> {
  const response = await fetch(await apiUrl(ADMIN_DOCUMENTS_REPROCESS_URL), {
    method: "POST",
    headers: { Accept: "application/json", ...userIdHeaders() },
  });
  if (!response.ok) {
    throw new Error(
      `reprocessAll: request failed with status ${response.status}`,
    );
  }
  const body = (await response.json()) as ReprocessResponse;
  return body;
}

/**
 * List every distinct source currently indexed. Feeds the admin
 * Delete Data grid with one row per source.
 *
 * The response always carries a `documents` array and a `total`
 * count -- an empty index returns `{ documents: [], total: 0 }`
 * (a valid operating state, not an error).
 *
 * @throws Error on non-2xx (503 search not configured, 401/403 RBAC,
 * 5xx backend / search backend down).
 */
export async function listDocuments(): Promise<ListDocumentsResponse> {
  const response = await fetch(await apiUrl(ADMIN_DOCUMENTS_URL), {
    method: "GET",
    headers: { Accept: "application/json", ...userIdHeaders() },
  });
  if (!response.ok) {
    throw new Error(
      `listDocuments: request failed with status ${response.status}`,
    );
  }
  const body = (await response.json()) as ListDocumentsResponse;
  return body;
}

/**
 * List every document in the documents container with its current
 * ingestion stage, newest activity first. Feeds the Ingest Data
 * page's animated pipeline tracker, which polls this while any
 * document is still moving through the pipeline.
 *
 * @throws Error on non-2xx (503 storage not configured, 401/403 RBAC,
 * 5xx backend / storage down).
 */
export async function getIngestionStatus(): Promise<IngestionStatusResponse> {
  const response = await fetch(await apiUrl(ADMIN_DOCUMENTS_STATUS_URL), {
    method: "GET",
    headers: { Accept: "application/json", ...userIdHeaders() },
  });
  if (!response.ok) {
    throw new Error(
      `getIngestionStatus: request failed with status ${response.status}`,
    );
  }
  const body = (await response.json()) as IngestionStatusResponse;
  return body;
}

/**
 * Delete every indexed chunk for a single source (filename or URL
 * set on the `title` field at ingestion time).
 *
 * The `source` parameter is URL-encoded before being interpolated
 * into the path. FastAPI's `:path` route converter decodes encoded
 * slashes so nested source paths (`subdir/file.pdf`) work without
 * special handling at the call site.
 *
 * @throws Error on non-2xx (404 source has no indexed chunks,
 * 503 search not configured, 401/403 RBAC, 5xx backend down).
 */
export async function deleteDocument(
  source: string,
): Promise<DeleteDocumentResponse> {
  const url = await apiUrl(`${ADMIN_DOCUMENTS_URL}/${encodeURIComponent(source)}`);
  const response = await fetch(url, {
    method: "DELETE",
    headers: { Accept: "application/json", ...userIdHeaders() },
  });
  if (!response.ok) {
    throw new Error(
      `deleteDocument: request failed with status ${response.status}`,
    );
  }
  const body = (await response.json()) as DeleteDocumentResponse;
  return body;
}

/**
 * Fetch the override-resolved runtime-toggle config the admin UI loads
 * on mount. Hits `GET /api/admin/config/effective`, which overlays any
 * persisted runtime overrides on top of the env default snapshot, then
 * unwraps the `values` payload. Loading the effective view (rather than
 * the plain env snapshot at `GET /api/admin/config`) is what lets a
 * saved override -- e.g. the orchestrator choice -- show up after a
 * reload instead of reverting to the env default.
 *
 * @throws Error on non-2xx (401/403 RBAC, 5xx backend down).
 */
export async function getAdminConfig(): Promise<AdminConfig> {
  const response = await fetch(await apiUrl(ADMIN_CONFIG_EFFECTIVE_URL), {
    method: "GET",
    headers: { Accept: "application/json", ...userIdHeaders() },
  });
  if (!response.ok) {
    throw new Error(
      `getAdminConfig: request failed with status ${response.status}`,
    );
  }
  const body = (await response.json()) as EffectiveAdminConfig;
  return body.values;
}

/**
 * Fetch the static `{ assistantType: personaBody }` preset map the
 * admin Configuration dropdown uses to repopulate the Answering-prompt
 * textarea when the operator switches Assistant Type. Hits the same
 * `GET /api/admin/config/effective` endpoint as `getAdminConfig` and
 * unwraps the `assistant_type_presets` field. The map is identical
 * across overrides, so the page loads it once on mount and never
 * refetches it on save / reset.
 *
 * @throws Error on non-2xx (401/403 RBAC, 5xx backend down).
 */
export async function getAssistantTypePresets(): Promise<AssistantTypePresets> {
  const response = await fetch(await apiUrl(ADMIN_CONFIG_EFFECTIVE_URL), {
    method: "GET",
    headers: { Accept: "application/json", ...userIdHeaders() },
  });
  if (!response.ok) {
    throw new Error(
      `getAssistantTypePresets: request failed with status ${response.status}`,
    );
  }
  const body = (await response.json()) as EffectiveAdminConfig;
  return body.assistant_type_presets;
}

/**
 * Apply an RFC 7396 JSON Merge Patch to the persisted
 * `RuntimeConfig` and return the merged shape.
 *
 *   * Absent key      -> existing override unchanged.
 *   * Explicit `null` -> override cleared (field reverts to env
 *                       default on next live-reload).
 *   * Explicit value  -> override set or replaced.
 *
 * The request body is `JSON.stringify`-ed verbatim so explicit
 * `null` values survive the wire (the standard JSON serializer
 * preserves `null`; only `undefined` is dropped). Callers that
 * want to clear an override should set the field to `null`;
 * callers that want to leave it untouched should omit the key.
 *
 * @throws Error on non-2xx (422 unknown field / wrong type,
 * 401/403 RBAC, 5xx backend down).
 */
export async function patchAdminConfig(
  patch: AdminConfigPatch,
): Promise<RuntimeConfig> {
  const response = await fetch(await apiUrl(ADMIN_CONFIG_URL), {
    method: "PATCH",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...userIdHeaders(),
    },
    body: JSON.stringify(patch),
  });
  if (!response.ok) {
    const errorBody = await parseErrorBody(response);
    throw new AdminApiError(
      "patchAdminConfig",
      response.status,
      errorBody,
    );
  }
  const body = (await response.json()) as RuntimeConfig;
  return body;
}

/**
 * The all-null `AdminConfigPatch` that clears every persisted runtime
 * override in one RFC 7396 JSON Merge Patch. Typed `Required<...>` so
 * the compiler rejects this literal the moment a new writable field is
 * added to `AdminConfigPatch` without a matching `null` entry here --
 * the lockstep guard the wire-model docstring calls for, enforced at
 * build time instead of by review.
 */
const RESET_ALL_OVERRIDES: Required<AdminConfigPatch> = {
  orchestrator_name: null,
  openai_temperature: null,
  openai_max_tokens: null,
  search_use_semantic_search: null,
  search_top_k: null,
  log_level: null,
  content_safety_enabled: null,
  cwyd_agent_instructions: null,
  ai_assistant_type: null,
  post_answering_prompt: null,
  post_answering_enabled: null,
  post_answering_filter_message: null,
};

/**
 * Clear every persisted runtime override in one request, reverting the
 * effective config to the env / built-in defaults (e.g. the
 * orchestrator falls back to the `agent_framework` default). Sends an
 * RFC 7396 JSON Merge Patch that sets every writable field to `null` --
 * the "clear override" operation -- so the next effective-config load
 * resolves entirely from the env baseline. Delegates to
 * `patchAdminConfig`, inheriting its header shape, RBAC / 422 error
 * ladder, and typed `RuntimeConfig` return. Prompt fields cleared with
 * `null` skip the backend RAI classifier, so the reset costs no Foundry
 * round-trip.
 *
 * @throws AdminApiError on non-2xx (same ladder as `patchAdminConfig`).
 */
export async function resetAdminConfig(): Promise<RuntimeConfig> {
  return patchAdminConfig(RESET_ALL_OVERRIDES);
}

/**
 * Fetch the admin activity log: recent admin actions from the admin
 * audit log, newest first -- configuration changes plus document
 * uploads, URL ingests, reprocess runs and deletions, each with who
 * acted and when. `limit` caps the number of entries (the backend
 * default when omitted; at most 500).
 *
 * @throws AdminApiError on non-2xx (401/403 RBAC, 422 out-of-range
 * `limit`, 503 database unavailable).
 */
export async function listAdminActivity(
  limit?: number,
): Promise<AdminActivityResponse> {
  const query =
    limit === undefined ? "" : `?limit=${encodeURIComponent(String(limit))}`;
  const response = await fetch(await apiUrl(`${ADMIN_ACTIVITY_URL}${query}`), {
    method: "GET",
    headers: { Accept: "application/json", ...userIdHeaders() },
  });
  if (!response.ok) {
    throw new AdminApiError(
      "listAdminActivity",
      response.status,
      await parseErrorBody(response),
    );
  }
  return (await response.json()) as AdminActivityResponse;
}
