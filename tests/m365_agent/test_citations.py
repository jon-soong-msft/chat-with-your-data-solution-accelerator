"""Tests for `m365_agent.citations`."""

import pytest
from microsoft_agents.hosting.core import CitationUtil

from backend.core.types import Citation
from m365_agent.citations import (
    COPILOT_ABSTRACT_MAX,
    align_citations,
    document_href,
    to_copilot_citation,
)


_BACKEND = "https://backend.example.com"


def _c(marker: str, title: str = "") -> Citation:
    return Citation(id=marker, title=title or marker)


def test_renumbers_referenced_subset_densely_in_answer_order() -> None:
    citations = [_c("[doc1]"), _c("[doc2]", "B"), _c("[doc3]"), _c("[doc5]", "E")]

    result = align_citations("X [doc5] then Y [doc2] and again [doc5].", citations)

    assert result.text == "X [doc1] then Y [doc2] and again [doc1]."
    assert [c.title for c in result.citations] == ["E", "B"]
    # The SDK then rewrites [docK] -> [K]; K must index result.citations.
    assert (
        CitationUtil.format_citations_response(result.text)
        == "X [1] then Y [2] and again [1]."
    )


def test_drops_markers_without_a_citation() -> None:
    result = align_citations("A [doc1] B [doc9].", [_c("[doc1]", "One")])

    assert result.text == "A [doc1] B ."
    assert [c.title for c in result.citations] == ["One"]


def test_keeps_all_citations_when_answer_cites_nothing_inline() -> None:
    citations = [_c("[doc1]", "One"), _c("[doc2]", "Two")]

    result = align_citations("Plain answer [doc7].", citations)

    assert result.text == "Plain answer ."
    assert result.citations == citations


def test_no_citations_leaves_plain_text_unchanged() -> None:
    assert align_citations("Hello", []).text == "Hello"


def test_to_copilot_citation_clips_long_snippets_within_teams_limit() -> None:
    # Word boundary lands right before the SDK limit -- the case where the
    # SDK's own snippet() overshoots 480 by appending "...".
    text = ("a" * 477 + " ") + "b" * 100
    citation = to_copilot_citation(Citation(id="[doc1]", snippet=text))

    assert len(citation.content) <= COPILOT_ABSTRACT_MAX
    assert citation.content.endswith("…")
    assert len(CitationUtil.snippet(citation.content, 480)) <= COPILOT_ABSTRACT_MAX


def test_to_copilot_citation_maps_fields_and_links_blob_via_backend() -> None:
    blob = to_copilot_citation(
        Citation(
            id="[doc1]",
            title="AAOIFI SS 8",
            url="https://example.blob.core.windows.net/docs/ss%208.pdf",
            snippet="Murabaha requires…",
        ),
        _BACKEND,
    )
    unnamed = to_copilot_citation(Citation(id="[doc2]", url="ss8.pdf"))

    assert blob.title == "AAOIFI SS 8"
    assert blob.content == "Murabaha requires…"
    assert blob.url == f"{_BACKEND}/api/files/ss%208.pdf"
    assert unnamed.url is None
    assert unnamed.title is None
    assert unnamed.content == "[doc2]"


@pytest.mark.parametrize(
    ("url", "title", "backend", "expected"),
    [
        # Blob URL -> backend file route for the last path segment.
        (
            "https://st.blob.core.windows.net/documents/a b.pdf",
            "",
            _BACKEND,
            f"{_BACKEND}/api/files/a%20b.pdf",
        ),
        # Non-blob web URL -> verbatim.
        (
            "https://www.example.com/policy.pdf",
            "x",
            _BACKEND,
            "https://www.example.com/policy.pdf",
        ),
        # Empty url, http(s) title -> externally added document.
        (
            "",
            "https://docs.example.org/list",
            _BACKEND,
            "https://docs.example.org/list",
        ),
        # Empty url, plain title -> blob name via backend file route.
        (
            "",
            "benefits_handbook_2nd_edition-ENG.pdf",
            _BACKEND + "/",
            f"{_BACKEND}/api/files/benefits_handbook_2nd_edition-ENG.pdf",
        ),
        # Blob document but no backend configured -> no link.
        ("", "doc.pdf", None, None),
        # Nothing usable -> no link.
        ("", "", _BACKEND, None),
    ],
)
def test_document_href_mirrors_frontend_rules(
    url: str, title: str, backend: str | None, expected: str | None
) -> None:
    assert (
        document_href(Citation(id="[doc1]", url=url, title=title), backend) == expected
    )
