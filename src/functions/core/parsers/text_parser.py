"""Plain-text parser (`*.txt`, `*.md`, `*.json`).

Self-registers under keys `"txt"`, `"md"`, and `"json"` per the
registration convention in `base.py` (lowercase file extension, no
leading dot) -- Markdown and JSON are UTF-8 text, so they index
through the same paragraph chunking as plain text (matching v1, which
supported all three). Eager-imported from
`functions/core/parsers/registry.py` so the registration fires at
process start.

Extraction decodes the bytes; chunking is paragraph-based, blank-line
separated, via the shared `ParagraphTextExtraction`. For plain text,
paragraphs are the natural semantic unit -- they match the v1 default,
surface cleanly in downstream embedders, and keep chunk boundaries
deterministic so re-ingesting the same file produces stable,
Search-safe document keys via `make_chunk_id(source, index)`.

Whitespace-only or empty inputs return `[]` so the downstream
embedder + indexer never see zero-content chunks.

Bytes are decoded as UTF-8 with `errors="strict"` -- malformed bytes
propagate as `UnicodeDecodeError` so the Functions runtime retry +
poison-queue path engages (preferred over silent fall-back to
`errors="replace"` which would mask real producer-side corruption).
"""

from backend.core.providers.parsers.base import (
    BaseParser,
    ParagraphTextExtraction,
    ParserKey,
)
from .registry import registry


@registry.register(ParserKey.TXT)
@registry.register(ParserKey.MD)
@registry.register(ParserKey.JSON)
class TextParser(BaseParser):
    """Parse a UTF-8 text file (txt / md / json) into one `Chunk` per paragraph."""

    async def extract(self, content: bytes, *, source: str) -> ParagraphTextExtraction:
        return ParagraphTextExtraction(content.decode("utf-8"), source=source)
