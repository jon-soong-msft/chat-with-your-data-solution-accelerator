/**
 * Renders an assistant-supplied markdown string as HTML. Both the answer
 * body and the reasoning panel feed their text through here so the
 * model's markdown -- bold, lists, headings, fenced code, and the
 * GitHub-flavoured extensions (tables, strikethrough, task lists,
 * autolinks) -- displays as formatted HTML instead of literal source.
 *
 * Rendering goes through `react-markdown` with `remark-gfm` and no
 * raw-HTML rehype pass (`rehype-raw` is deliberately omitted), so any
 * literal HTML embedded in the model output is escaped rather than
 * mounted as live nodes. Anchor links are forced to open in a new tab
 * with `rel="noreferrer"` so a cited destination cannot reach back into
 * the app through `window.opener`.
 *
 * When `citations` is supplied, the `[K](#cite-K)` link tokens emitted
 * by `parseAnswer` resolve against `citations[K - 1]` and render as an
 * inline superscript `[K]` with the document title as the hover
 * tooltip. With `onCitationClick` the superscript is a button that hands
 * the citation to the caller (the chat opens its source detail side
 * panel); without it, the superscript is a link that opens the cited
 * document (via `deriveDocumentHref`) in a new tab, or plain text when
 * the citation has no resolvable document.
 *
 * When `enableSupersub` is set, `remark-supersub` is added to the remark
 * pipeline so `^text^` renders as a `<sup>` (and `~text~` as a `<sub>`).
 * The reasoning panel enables it to render the `^N^` tokens emitted by
 * `superscriptReasoningCitations`; a stray `^..^` pair in
 * chain-of-thought therefore renders as a `<sup>` (accepted, cosmetic).
 */
import { createContext, useContext, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import supersub from "remark-supersub";
import type { Citation } from "@/models/chat";
import { deriveDocumentHref } from "./CitationDetailPanel/documentHref";
import { CITATION_HREF_PREFIX } from "./parseAnswer";
import styles from "./MarkdownContent.module.css";

const REMARK_PLUGINS = [remarkGfm];
const REMARK_PLUGINS_WITH_SUPERSUB = [remarkGfm, supersub];

function resolveCitation(
  href: string | undefined,
  citations: readonly Citation[] | undefined,
): { displayNumber: number; citation: Citation } | null {
  if (
    href === undefined ||
    citations === undefined ||
    !href.startsWith(CITATION_HREF_PREFIX)
  ) {
    return null;
  }
  const displayNumber = Number.parseInt(
    href.slice(CITATION_HREF_PREFIX.length),
    10,
  );
  const citation =
    displayNumber >= 1 ? citations[displayNumber - 1] : undefined;
  return citation === undefined ? null : { displayNumber, citation };
}

interface CitationLinkContextValue {
  citations: readonly Citation[] | undefined;
  onCitationClick: ((citation: Citation) => void) | undefined;
}

const CitationLinkContext = createContext<CitationLinkContextValue>({
  citations: undefined,
  onCitationClick: undefined,
});

// The renderer map must keep a stable identity: react-markdown uses each
// entry as a component type, so a fresh `a` function per render would
// remount every citation marker and swallow clicks whenever the
// transcript re-renders between mousedown and mouseup.
const COMPONENTS: Components = {
  a: function MarkdownLink({ href, children }) {
    const { citations, onCitationClick } = useContext(CitationLinkContext);
    const resolved = resolveCitation(href, citations);
    if (resolved === null) {
      return (
        <a href={href} target="_blank" rel="noreferrer">
          {children}
        </a>
      );
    }
    const { displayNumber, citation } = resolved;
    const label =
      citation.title.length > 0 ? citation.title : `Citation ${displayNumber}`;
    if (onCitationClick !== undefined) {
      // An inline `role="button"` span (not a <button>, which is always
      // inline-block) so the no-break space from parseAnswer keeps the
      // marker on the same line as the preceding word.
      const activate = (): void => {
        onCitationClick(citation);
      };
      return (
        <sup className={styles.citation}>
          <span
            role="button"
            tabIndex={0}
            className={styles.citationButton}
            title={label}
            aria-label={`Source ${displayNumber}: ${label}`}
            data-testid={`inline-citation-${displayNumber}`}
            onClick={activate}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                activate();
              }
            }}
          >
            [{displayNumber}]
          </span>
        </sup>
      );
    }
    const documentHref = deriveDocumentHref(citation);
    return (
      <sup className={styles.citation}>
        {documentHref === null ? (
          <span
            title={label}
            data-testid={`inline-citation-${displayNumber}`}
          >
            [{displayNumber}]
          </span>
        ) : (
          <a
            href={documentHref}
            target="_blank"
            rel="noreferrer"
            title={label}
            aria-label={`Source ${displayNumber}: ${label}`}
            data-testid={`inline-citation-${displayNumber}`}
          >
            [{displayNumber}]
          </a>
        )}
      </sup>
    );
  },
};

export function MarkdownContent({
  content,
  className,
  enableSupersub = false,
  citations,
  onCitationClick,
}: {
  content: string;
  className?: string | undefined;
  enableSupersub?: boolean | undefined;
  citations?: readonly Citation[] | undefined;
  onCitationClick?: ((citation: Citation) => void) | undefined;
}) {
  const remarkPlugins = enableSupersub
    ? REMARK_PLUGINS_WITH_SUPERSUB
    : REMARK_PLUGINS;
  const linkContext = useMemo(
    () => ({ citations, onCitationClick }),
    [citations, onCitationClick],
  );
  return (
    <div className={className}>
      <CitationLinkContext.Provider value={linkContext}>
        <ReactMarkdown remarkPlugins={remarkPlugins} components={COMPONENTS}>
          {content}
        </ReactMarkdown>
      </CitationLinkContext.Provider>
    </div>
  );
}