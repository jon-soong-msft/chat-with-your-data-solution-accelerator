"""HTML parser (`*.html`).

Self-registers under key `"html"` per the registration convention in
`base.py` (lowercase file extension, no leading dot). Eager-imported
from `functions/core/parsers/registry.py` so the registration fires at
process start.

Extraction pulls the page's visible text with BeautifulSoup (dropping
`script` / `style` / `noscript` so the index isn't polluted with
markup); chunking then splits it into paragraphs on blank lines via the
shared `ParagraphTextExtraction`, the same semantic unit `TextParser`
uses. Mirrors v1's
`download_url_and_upload_to_blob` admin path, which ran the fetched
page through BeautifulSoup `.get_text()` before indexing.

`html.parser` (Python's built-in) is used so no extra native parser
(lxml) is required. Whitespace-only or empty inputs return `[]` so the
downstream embedder + indexer never see zero-content chunks.
"""

from bs4 import BeautifulSoup

from backend.core.providers.parsers.base import (
    BaseParser,
    ParagraphTextExtraction,
    ParserKey,
)

from .registry import registry

_NON_CONTENT_TAGS = ("script", "style", "noscript")


@registry.register(ParserKey.HTML)
class HtmlParser(BaseParser):
    """Parse an HTML page into one `Chunk` per paragraph of extracted text."""

    async def extract(self, content: bytes, *, source: str) -> ParagraphTextExtraction:
        soup = BeautifulSoup(content, "html.parser")
        for element in soup(_NON_CONTENT_TAGS):
            element.decompose()
        return ParagraphTextExtraction(soup.get_text(separator="\n"), source=source)
