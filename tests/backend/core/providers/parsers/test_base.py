"""Tests for `BaseParser` shared helpers."""

import hashlib
import re

import pytest

from backend.core.providers.parsers.base import (
    BaseParser,
    ExtractedDocument,
    ParagraphTextExtraction,
    ParserKey,
    make_chunk_id,
)
from backend.core.types import Chunk

# Azure AI Search document-key charset: letters, digits, `_`, `-`, `=`.
_SEARCH_KEY_SAFE = re.compile(r"[A-Za-z0-9_\-=]+")


def _is_search_key_safe(key: str) -> bool:
    return _SEARCH_KEY_SAFE.fullmatch(key) is not None


def test_parser_key_members_are_bare_extensions() -> None:
    # Each member's value is the lowercase extension with no leading dot,
    # so a value computed from a blob path matches a member-keyed entry.
    assert ParserKey.PDF == "pdf"
    assert ParserKey.DOCX == "docx"
    assert {member.value for member in ParserKey} == {
        "txt",
        "md",
        "json",
        "html",
        "pdf",
        "docx",
        "jpeg",
        "jpg",
        "png",
    }


def test_parser_key_is_str_for_registry_lookups() -> None:
    # StrEnum members hash + compare equal to their plain-string value, so
    # a dict keyed by ParserKey.PDF is found by a "pdf" lookup.
    by_member = {ParserKey.PDF: object()}
    assert "pdf" in by_member
    assert by_member[ParserKey.PDF] is by_member["pdf"]  # type: ignore[index]


def test_base_parser_does_not_require_ai_services_by_default() -> None:
    assert BaseParser.requires_ai_services is False


def test_make_chunk_id_is_deterministic() -> None:
    assert BaseParser.make_chunk_id("doc.pdf", 0) == BaseParser.make_chunk_id(
        "doc.pdf", 0
    )


def test_make_chunk_id_is_search_key_safe_for_dotted_source() -> None:
    # The raw `Benefit_Options.pdf__0` form is rejected by Azure Search
    # because of the extension dot; the hashed key must be accepted.
    assert _is_search_key_safe(BaseParser.make_chunk_id("Benefit_Options.pdf", 0))


def test_make_chunk_id_is_search_key_safe_for_pathological_sources() -> None:
    for source in ("a b/c.pdf", "resume (final).docx", "x.y.z", "weird:name*?.txt"):
        assert _is_search_key_safe(BaseParser.make_chunk_id(source, 3)), source


def test_make_chunk_id_distinguishes_source_and_index() -> None:
    a0 = BaseParser.make_chunk_id("doc.pdf", 0)
    a1 = BaseParser.make_chunk_id("doc.pdf", 1)
    b0 = BaseParser.make_chunk_id("other.pdf", 0)
    assert len({a0, a1, b0}) == 3


def test_make_chunk_id_is_sha256_of_readable_key() -> None:
    expected = hashlib.sha256(b"doc.pdf__7").hexdigest()
    assert BaseParser.make_chunk_id("doc.pdf", 7) == expected


def test_base_parser_make_chunk_id_delegates_to_module_function() -> None:
    assert BaseParser.make_chunk_id("doc.pdf", 2) == make_chunk_id("doc.pdf", 2)


def test_paragraph_extraction_chunks_on_blank_lines_and_drops_empties() -> None:
    extraction = ParagraphTextExtraction(
        "first para\n\n  \n\nsecond para\r\n\r\nthird", source="doc.txt"
    )

    chunks = extraction.chunk()

    assert [c.content for c in chunks] == ["first para", "second para", "third"]
    assert [c.index for c in chunks] == [0, 1, 2]
    assert chunks[1].id == make_chunk_id("doc.txt", 1)
    assert all(c.source == "doc.txt" for c in chunks)


def test_paragraph_extraction_of_blank_text_has_no_chunks() -> None:
    assert ParagraphTextExtraction("  \n\n \t ", source="x.txt").chunk() == []


class _RecordingExtraction(ExtractedDocument):
    def __init__(self, log: list[str]) -> None:
        self._log = log

    def chunk(self) -> list[Chunk]:
        self._log.append("chunk")
        return [Chunk(id="id", content="c", source="s", index=0)]


class _RecordingParser(BaseParser):
    def __init__(self, log: list[str]) -> None:
        super().__init__()
        self._log = log

    async def extract(self, content: bytes, *, source: str) -> ExtractedDocument:
        self._log.append("extract")
        return _RecordingExtraction(self._log)


@pytest.mark.asyncio
async def test_parse_runs_extract_then_chunk() -> None:
    log: list[str] = []

    chunks = await _RecordingParser(log).parse(b"x", source="s")

    assert log == ["extract", "chunk"]
    assert [c.content for c in chunks] == ["c"]


def test_extract_is_the_only_abstract_parser_step() -> None:
    assert BaseParser.__abstractmethods__ == frozenset({"extract"})
    assert ExtractedDocument.__abstractmethods__ == frozenset({"chunk"})
