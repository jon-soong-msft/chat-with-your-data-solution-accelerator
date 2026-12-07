/**
 * Citation-token utility for the reasoning panel
 * (`superscriptReasoningCitations`), which rewrites its markers into the
 * `^N^` token that `remark-supersub` turns into a `<sup>` and then
 * collapses runs of the same superscript (separated only by whitespace)
 * down to one.
 */

// Runs of the same superscript token, separated only by whitespace, that
// collapse to a single `<sup>`.
const CONSECUTIVE_DUPLICATE_SUP = /\^(\d+)\^(?:\s*\^\1\^)+/g;

/**
 * Collapse consecutive duplicate `^N^` superscript tokens (separated only
 * by whitespace) into a single `^N^`. Text with no such run is returned
 * unchanged.
 */
export function collapseConsecutiveSuperscripts(text: string): string {
  return text.replace(CONSECUTIVE_DUPLICATE_SUP, "^$1^");
}
