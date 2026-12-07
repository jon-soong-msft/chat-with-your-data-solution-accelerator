"""Adapt a CWYD answer + citations to the Microsoft 365 Copilot citation surface.

The Agents SDK `StreamingResponse` rewrites inline `[docN]` markers to `[N]`
and numbers `set_citations(...)` entries by list position (1..K). CWYD
emits `[docN]` markers whose `N` is the backend's source index, and the
answer may cite only a subset (e.g. `[doc2]`, `[doc5]`). This module
renumbers the referenced markers densely so marker `[N]` always points at
the N-th citation shown in Copilot. Marker detection and ordering reuse the
backend's shared helpers in `backend.core.tools.citations`; no second
citation format is introduced.
"""

import re
from collections.abc import Sequence
from urllib.parse import quote, unquote, urlparse

from microsoft_agents.hosting.core import Citation as CopilotCitation
from pydantic import BaseModel, ConfigDict

from backend.core.tools.citations import doc_marker, filter_to_referenced
from backend.core.types import Citation

_DOC_MARKER_RE = re.compile(r"\[doc\d+\]")
_WEB_SCHEMES = ("http://", "https://")
_BLOB_HOST = "blob.core.windows.net"
FILES_ROUTE = "/api/files/"
# Teams rejects citations whose `appearance.abstract` exceeds 480 chars. The
# SDK's own `CitationUtil.snippet(..., 480)` can overshoot by appending "..."
# after a word-boundary cut, so content is clipped here first.
COPILOT_ABSTRACT_MAX = 480
_ELLIPSIS = "…"


class CopilotAnswer(BaseModel):
    """Answer text with `[docK]` markers aligned to `citations` order."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    text: str
    citations: list[Citation]


def align_citations(answer: str, citations: Sequence[Citation]) -> CopilotAnswer:
    """Renumber referenced `[docN]` markers to `[doc1]..[docK]`.

    Markers without a matching citation are removed. When the answer cites
    nothing inline, every citation is kept so Copilot still lists the
    sources.
    """
    referenced = filter_to_referenced(answer, citations)
    if not referenced:
        return CopilotAnswer(
            text=_DOC_MARKER_RE.sub("", answer), citations=list(citations)
        )

    new_marker = {c.id: doc_marker(i) for i, c in enumerate(referenced, start=1)}
    text = _DOC_MARKER_RE.sub(lambda m: new_marker.get(m.group(0), ""), answer)
    return CopilotAnswer(text=text, citations=referenced)


def to_copilot_citation(
    citation: Citation, document_base_url: str | None = None
) -> CopilotCitation:
    """Map a CWYD `Citation` to the Agents SDK citation model.

    `document_base_url` is the origin a user's browser opens for deep links to
    ingested files through `GET /api/files/{filename}`; see `document_href`.
    """
    return CopilotCitation(
        content=_clip(citation.snippet or citation.title or citation.id),
        title=citation.title or None,
        url=document_href(citation, document_base_url),
    )


def document_href(citation: Citation, document_base_url: str | None) -> str | None:
    """Resolve the link a citation should open, mirroring the CWYD web UI.

    Same rules as the frontend's `deriveDocumentHref`:

    * blob-storage URL in `url` -> file route for its last path segment (the
      raw blob URL needs a SAS token the user doesn't hold);
    * any other http(s) `url` -> used verbatim;
    * empty `url`, http(s) `title` -> externally added document;
    * empty `url`, plain `title` -> blob name, served by the file route;
    * otherwise (or no `document_base_url` for a blob document) -> `None`.

    The file route is served from `document_base_url`, which must be reachable
    from the user's browser. When the backend ingress is internal-only, that is
    the frontend origin, whose `/api/*` reverse proxy forwards to the backend.
    """
    url = citation.url
    if url.startswith(_WEB_SCHEMES):
        parsed = urlparse(url)
        if not _is_blob_host(parsed.hostname or ""):
            return url
        filename = unquote(parsed.path.rstrip("/").rsplit("/", 1)[-1])
        return _files_href(document_base_url, filename)
    title = citation.title
    if title.startswith(_WEB_SCHEMES):
        return title
    return _files_href(document_base_url, title)


def _is_blob_host(host: str) -> bool:
    host = host.lower()
    return host == _BLOB_HOST or host.endswith(f".{_BLOB_HOST}")


def _files_href(document_base_url: str | None, filename: str) -> str | None:
    if not document_base_url or not filename:
        return None
    return f"{document_base_url.rstrip('/')}{FILES_ROUTE}{quote(filename, safe='')}"


def _clip(text: str, limit: int = COPILOT_ABSTRACT_MAX) -> str:
    """Return `text` cut at a word boundary so the result is <= `limit` chars."""
    if len(text) <= limit:
        return text
    head = text[: limit - len(_ELLIPSIS)]
    space = head.rfind(" ")
    if space > 0:
        head = head[:space]
    return head.rstrip() + _ELLIPSIS
