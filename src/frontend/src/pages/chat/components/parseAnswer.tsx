/**
 * Pure transform that prepares an assistant answer for inline citation
 * links. The model emits citation markers as bracketed plain text
 * (`[doc1]`, `[doc2]`, …) positionally keyed to the message's
 * `citations` array on the wire -- 1-based, so `[doc1]` maps to
 * `citations[0]`. This walks those markers left to right, deduplicates
 * the sources they point at, renumbers them `1..K` in first-appearance
 * order, and rewrites each marker (and any spaces before it) into a
 * no-break space plus a `[K](#cite-K)` markdown link token.
 * `MarkdownContent` (given the returned `citations`) resolves
 * that token into a superscript `[K]` link that opens the cited
 * document in a new tab, with the document title on hover. Consecutive
 * duplicate tokens collapse to one. Markers whose index does not
 * resolve against the citation list are left verbatim so the wire
 * content is never destroyed.
 *
 * The returned `citations` list is the deduplicated, renumbered subset
 * the answer actually references, so token `K` resolves to
 * `citations[K - 1]`.
 */
import type { Citation } from "@/models/chat";

const DOC_MARKER_PATTERN = /[ \t]*\[doc(\d+)\]/g;

export const CITATION_HREF_PREFIX = "#cite-";

// Glues each citation link to the preceding word so a `[K]` never wraps
// onto a line of its own.
const NO_BREAK_SPACE = "\u00A0";

// Runs of the same citation link token, separated only by whitespace,
// that collapse to a single token.
const CONSECUTIVE_DUPLICATE_LINK = /\[(\d+)\]\(#cite-\1\)(?:\s*\[\1\]\(#cite-\1\))+/g;

export interface ParsedAnswer {
  markdownText: string;
  citations: Citation[];
}

export function citationLinkToken(displayNumber: number): string {
  return `[${displayNumber}](${CITATION_HREF_PREFIX}${displayNumber})`;
}

export function parseAnswer(
  content: string,
  citations: Citation[] | undefined,
): ParsedAnswer {
  if (citations === undefined || citations.length === 0) {
    return { markdownText: content, citations: [] };
  }

  const renumbered: Citation[] = [];
  const displayNumberById = new Map<string, number>();

  const rewritten = content.replace(
    DOC_MARKER_PATTERN,
    (raw: string, oneBasedStr: string): string => {
      const oneBased = Number.parseInt(oneBasedStr, 10);
      const citation =
        oneBased >= 1 && oneBased <= citations.length
          ? citations[oneBased - 1]
          : undefined;
      if (citation === undefined) {
        // Out-of-bounds marker -- keep the literal text visible.
        return raw;
      }
      let displayNumber = displayNumberById.get(citation.id);
      if (displayNumber === undefined) {
        displayNumber = renumbered.length + 1;
        displayNumberById.set(citation.id, displayNumber);
        renumbered.push(citation);
      }
      return `${NO_BREAK_SPACE}${citationLinkToken(displayNumber)}`;
    },
  );

  const collapsed = rewritten.replace(
    CONSECUTIVE_DUPLICATE_LINK,
    (_match: string, displayNumber: string): string =>
      citationLinkToken(Number.parseInt(displayNumber, 10)),
  );

  return { markdownText: collapsed, citations: renumbered };
}