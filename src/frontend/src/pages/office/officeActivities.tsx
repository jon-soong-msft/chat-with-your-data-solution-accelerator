/**
 * Turns the live state of an assistant chat turn into office activities.
 * The SSE stream lands on `ChatMessage` as growing arrays (reasoning
 * frames, tool calls, citations) plus flags (answer text, error,
 * streaming). `diffTurn` compares a fresh `TurnSnapshot` with a
 * `TurnCursor` recording what was already turned into activities and
 * returns only the new ones, in the order a turn produces them:
 * receive, retrieval placeholder, tool calls, reasoning, citations,
 * grounding rejection, then the answer, an error or a stop.
 *
 * Knowledge-base searches are shown at shelves A, B, then C. The
 * retrieval placeholder opens the first visit at shelf A, marked as a
 * placeholder; the first real knowledge-base call is also shelf A, which
 * the director merges into that same visit to pin its query.
 */
import { OfficeActivity, ShelfId } from "@/models/office";
import type { Activity } from "@/models/office";
import type { ChatMessage } from "@/models/chat";
import { SHELF_ORDER } from "./officeLayout";

export const KNOWLEDGE_BASE_TOOL = "knowledge_base_retrieve";
export const WEB_SEARCH_TOOL = "web_search";

/** Error codes meaning a safety guard blocked the question. */
const BLOCKING_ERROR_CODES: ReadonlySet<string> = new Set(["content_safety", "rai_blocked"]);

/** Argument keys that hold a search query, most specific first. */
const QUERY_KEYS = ["queries", "query", "search_query", "q", "question", "input"] as const;

/** Containers a query may be nested in, e.g. `{"request": {"query": ...}}`. */
const NESTING_KEYS = ["request", "arguments", "params", "action"] as const;

/** Longest non-JSON argument text accepted as a query. */
const MAX_PLAIN_QUERY_LENGTH = 200;

export interface ToolCallSnapshot {
  readonly name: string;
  readonly arguments: string;
}

/** What the office needs to know about one assistant turn. */
export interface TurnSnapshot {
  /** Id of the assistant `ChatMessage`. */
  readonly turnId: string;
  readonly streaming: boolean;
  /** The retrieval placeholder ("Searching the knowledge base…") was shown. */
  readonly retrievalStarted: boolean;
  readonly reasoning: readonly string[];
  readonly toolCalls: readonly ToolCallSnapshot[];
  readonly citationCount: number;
  readonly answered: boolean;
  readonly error: string | null;
  readonly errorCode: string | null;
  readonly groundingRejected: boolean;
}

/** How much of a turn has already been turned into activities. */
export interface TurnCursor {
  readonly turnId: string;
  readonly retrievalShown: boolean;
  readonly knowledgeSearches: number;
  readonly toolCalls: number;
  readonly reasoningFrames: number;
  readonly citations: number;
  readonly groundingRejected: boolean;
  /** An answer, error or stop has been emitted; nothing follows it. */
  readonly closed: boolean;
}

export interface TurnDiff {
  readonly cursor: TurnCursor;
  readonly activities: readonly Activity[];
}

/** Shelf for the n-th knowledge-base search of a turn (1-based). */
export function shelfForSearch(searchNumber: number): ShelfId {
  const index = Math.min(Math.max(Math.floor(searchNumber), 1), SHELF_ORDER.length) - 1;
  return SHELF_ORDER[index] ?? ShelfId.C;
}

function textQuery(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const query = textQuery(item);
      if (query !== null) return query;
    }
  }
  return null;
}

function queryFromRecord(record: Record<string, unknown>, depth: number): string | null {
  for (const key of QUERY_KEYS) {
    const query = textQuery(record[key]);
    if (query !== null) return query;
  }
  if (depth > 0) return null;
  for (const key of NESTING_KEYS) {
    const nested = record[key];
    if (nested !== null && typeof nested === "object" && !Array.isArray(nested)) {
      const query = queryFromRecord(nested as Record<string, unknown>, depth + 1);
      if (query !== null) return query;
    }
  }
  return null;
}

/**
 * Best-effort search query from a tool call's raw argument payload:
 * the first well-known query field (top level or one container deep),
 * or short plain text when the payload is not JSON. `null` when no
 * query can be found.
 */
export function queryFromArguments(raw: string): string | null {
  const text = raw.trim();
  if (text.length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text.length <= MAX_PLAIN_QUERY_LENGTH ? text : null;
  }
  if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
    return queryFromRecord(parsed as Record<string, unknown>, 0);
  }
  return textQuery(parsed);
}

export function snapshotFromMessage(message: ChatMessage): TurnSnapshot {
  return {
    turnId: message.id,
    streaming: message.streaming === true,
    retrievalStarted: (message.reasoningPlaceholder ?? "").length > 0,
    reasoning: message.reasoning ?? [],
    toolCalls: (message.toolCalls ?? []).map((call) => ({ name: call.name, arguments: call.arguments })),
    citationCount: message.citations?.length ?? 0,
    answered: message.content.length > 0,
    error: message.error ?? null,
    errorCode: message.errorCode ?? null,
    groundingRejected: message.groundingRejected === true,
  };
}

function freshCursor(turnId: string): TurnCursor {
  return {
    turnId,
    retrievalShown: false,
    knowledgeSearches: 0,
    toolCalls: 0,
    reasoningFrames: 0,
    citations: 0,
    groundingRejected: false,
    closed: false,
  };
}

/** New activities for `snapshot` since `cursor`, plus the advanced cursor. */
export function diffTurn(cursor: TurnCursor | null, snapshot: TurnSnapshot): TurnDiff {
  const turnId = snapshot.turnId;
  const activities: Activity[] = [];
  const previous = cursor !== null && cursor.turnId === turnId ? cursor : null;
  if (previous === null) activities.push({ kind: OfficeActivity.Receive, turnId });
  const start = previous ?? freshCursor(turnId);
  if (start.closed) return { cursor: start, activities };

  let retrievalShown = start.retrievalShown;
  let knowledgeSearches = start.knowledgeSearches;
  if (snapshot.retrievalStarted && !retrievalShown && knowledgeSearches === 0) {
    retrievalShown = true;
    activities.push({
      kind: OfficeActivity.SearchKnowledge,
      turnId,
      shelf: shelfForSearch(1),
      query: null,
      placeholder: true,
    });
  }

  for (const call of snapshot.toolCalls.slice(start.toolCalls)) {
    if (call.name === KNOWLEDGE_BASE_TOOL) {
      knowledgeSearches += 1;
      activities.push({
        kind: OfficeActivity.SearchKnowledge,
        turnId,
        shelf: shelfForSearch(knowledgeSearches),
        query: queryFromArguments(call.arguments),
      });
    } else if (call.name === WEB_SEARCH_TOOL) {
      activities.push({ kind: OfficeActivity.SearchWeb, turnId, query: queryFromArguments(call.arguments) });
    } else {
      activities.push({ kind: OfficeActivity.UseTool, turnId, toolName: call.name });
    }
  }

  // The grounding-rejection note arrives as the last reasoning frame of
  // the same update; it is shown as a redo, not as the assistant thinking.
  const rejectionIsNew = snapshot.groundingRejected && !start.groundingRejected;
  const newFrames = snapshot.reasoning.slice(start.reasoningFrames);
  const thought = (rejectionIsNew ? newFrames.slice(0, -1) : newFrames).join("");
  if (thought.trim().length > 0) activities.push({ kind: OfficeActivity.Think, turnId, text: thought });

  if (snapshot.citationCount > start.citations) {
    activities.push({ kind: OfficeActivity.Cite, turnId, count: snapshot.citationCount });
  }
  if (rejectionIsNew) activities.push({ kind: OfficeActivity.Redo, turnId });

  let closed = false;
  if (snapshot.error !== null) {
    closed = true;
    const blocked = snapshot.errorCode !== null && BLOCKING_ERROR_CODES.has(snapshot.errorCode);
    activities.push(
      blocked
        ? { kind: OfficeActivity.Blocked, turnId }
        : { kind: OfficeActivity.Oops, turnId, message: snapshot.error },
    );
  } else if (snapshot.answered) {
    closed = true;
    activities.push({ kind: OfficeActivity.Deliver, turnId });
  } else if (!snapshot.streaming) {
    closed = true;
    activities.push({ kind: OfficeActivity.Cancel, turnId });
  }

  return {
    cursor: {
      turnId,
      retrievalShown,
      knowledgeSearches,
      toolCalls: Math.max(start.toolCalls, snapshot.toolCalls.length),
      reasoningFrames: Math.max(start.reasoningFrames, snapshot.reasoning.length),
      citations: Math.max(start.citations, snapshot.citationCount),
      groundingRejected: start.groundingRejected || snapshot.groundingRejected,
      closed,
    },
    activities,
  };
}
