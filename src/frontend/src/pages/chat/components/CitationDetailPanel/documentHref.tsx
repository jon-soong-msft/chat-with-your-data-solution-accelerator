/**
 * Resolve the "Open document" deep-link target for a citation.
 *
 * v2 ingestion records a document's blob name in `Citation.title` and
 * leaves `Citation.url` empty for files uploaded to blob storage; for
 * documents added from an external address the URL is carried in
 * `title` instead. This helper maps either shape onto a single link:
 *
 * - blob storage URL in `url` -> rewrite to the backend file route so
 *   the browser fetches it through `/api/files/<name>` (the raw blob
 *   URL would need a SAS token the browser does not hold);
 * - any other http(s) `url` -> use it verbatim (bring-your-own-data);
 * - empty `url`, http(s) `title` -> external document, use `title`;
 * - empty `url`, plain `title` -> blob document, build the backend
 *   file route from the blob name in `title`;
 * - nothing usable -> `null` (caller omits the link).
 *
 * The backend file route is prefixed with the runtime `getBackendUrl()`
 * origin from `/config` (empty string in every deployed topology, since
 * the frontend's own `/api/*` reverse proxy -- `proxy_backend` in
 * `frontend_app.py` -- resolves it server-side), so the link is always a
 * same-origin relative `/api/files/...` even though this is a top-level
 * navigation, not a `fetch()` call.
 */
import type { Citation } from "@/models/chat";
import { getBackendUrl } from "@/api/runtimeConfig";

const BLOB_HOST_FRAGMENT = ".blob.core.windows.net";

function isHttpUrl(value: string): boolean {
  return value.startsWith("http://") || value.startsWith("https://");
}

function isAzureBlobHost(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === "blob.core.windows.net" || host.endsWith(BLOB_HOST_FRAGMENT);
  } catch {
    return false;
  }
}

function filesHref(filename: string): string {
  return `${getBackendUrl()}/api/files/${encodeURIComponent(filename)}`;
}

function lastPathSegment(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const segments = parsed.pathname
      .split("/")
      .filter((segment) => segment.length > 0);
    return decodeURIComponent(segments.at(-1) ?? "");
  } catch {
    return "";
  }
}

export function deriveDocumentHref(citation: Citation): string | null {
  const url = citation.url;
  if (isHttpUrl(url)) {
    if (isAzureBlobHost(url)) {
      const filename = lastPathSegment(url);
      return filename.length > 0 ? filesHref(filename) : null;
    }
    return url;
  }
  const title = citation.title;
  if (isHttpUrl(title)) {
    return title;
  }
  if (title.length > 0) {
    return filesHref(title);
  }
  return null;
}
