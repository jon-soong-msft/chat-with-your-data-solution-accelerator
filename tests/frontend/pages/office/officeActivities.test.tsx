/**
 * Vitest checks for the activity normalizer: turn starts, shelf
 * rotation for knowledge-base searches (with and without the retrieval
 * placeholder), web and other tools, reasoning coalescing, citations,
 * grounding rejection, every way a turn ends, and query extraction.
 */
import { describe, expect, it } from "vitest";
import { OfficeActivity, ShelfId } from "@/models/office";
import type { ChatMessage } from "@/models/chat";
import {
  KNOWLEDGE_BASE_TOOL,
  WEB_SEARCH_TOOL,
  diffTurn,
  queryFromArguments,
  shelfForSearch,
  snapshotFromMessage,
} from "@/pages/office/officeActivities";
import type { TurnCursor, TurnSnapshot } from "@/pages/office/officeActivities";

function snapshot(overrides: Partial<TurnSnapshot> = {}): TurnSnapshot {
  return {
    turnId: "t1",
    streaming: true,
    retrievalStarted: false,
    reasoning: [],
    toolCalls: [],
    citationCount: 0,
    answered: false,
    error: null,
    errorCode: null,
    groundingRejected: false,
    ...overrides,
  };
}

const kb = (query: string) => ({ name: KNOWLEDGE_BASE_TOOL, arguments: JSON.stringify({ queries: [query] }) });

/** Feed snapshots in order, collecting every activity emitted. */
function run(...snapshots: TurnSnapshot[]) {
  let cursor: TurnCursor | null = null;
  const all = [];
  for (const s of snapshots) {
    const diff = diffTurn(cursor, s);
    cursor = diff.cursor;
    all.push(...diff.activities);
  }
  return { activities: all, cursor };
}

describe("diffTurn: turn start", () => {
  it("emits receive once for a new turn", () => {
    const { activities } = run(snapshot(), snapshot());
    expect(activities).toEqual([{ kind: OfficeActivity.Receive, turnId: "t1" }]);
  });

  it("starts over with receive when the turn id changes", () => {
    const first = diffTurn(null, snapshot({ answered: true }));
    const second = diffTurn(first.cursor, snapshot({ turnId: "t2" }));
    expect(second.activities).toEqual([{ kind: OfficeActivity.Receive, turnId: "t2" }]);
    expect(second.cursor.turnId).toBe("t2");
  });
});

describe("diffTurn: knowledge-base searches", () => {
  it("opens shelf A at the placeholder, then refines it with the first query", () => {
    const { activities } = run(
      snapshot({ retrievalStarted: true }),
      snapshot({ retrievalStarted: true, toolCalls: [kb("annual leave policy")] }),
    );
    expect(activities.slice(1)).toEqual([
      { kind: OfficeActivity.SearchKnowledge, turnId: "t1", shelf: ShelfId.A, query: null, placeholder: true },
      { kind: OfficeActivity.SearchKnowledge, turnId: "t1", shelf: ShelfId.A, query: "annual leave policy" },
    ]);
  });

  it("rotates shelves A, B, C and stays on C for later searches", () => {
    const { activities } = run(snapshot({ toolCalls: [kb("1"), kb("2"), kb("3"), kb("4")] }));
    expect(
      activities
        .filter((a) => a.kind === OfficeActivity.SearchKnowledge)
        .map((a) => (a.kind === OfficeActivity.SearchKnowledge ? a.shelf : null)),
    ).toEqual([ShelfId.A, ShelfId.B, ShelfId.C, ShelfId.C]);
  });

  it("does not repeat the placeholder visit once searches have started", () => {
    const { activities } = run(
      snapshot({ toolCalls: [kb("x")] }),
      snapshot({ toolCalls: [kb("x")], retrievalStarted: true }),
    );
    expect(activities.filter((a) => a.kind === OfficeActivity.SearchKnowledge)).toHaveLength(1);
  });
});

describe("diffTurn: other tools and reasoning", () => {
  it("maps web search and unknown tools", () => {
    const { activities } = run(
      snapshot({
        toolCalls: [
          { name: WEB_SEARCH_TOOL, arguments: JSON.stringify({ query: "learn.microsoft.com leave" }) },
          { name: "calculator", arguments: "" },
        ],
      }),
    );
    expect(activities.slice(1)).toEqual([
      { kind: OfficeActivity.SearchWeb, turnId: "t1", query: "learn.microsoft.com leave" },
      { kind: OfficeActivity.UseTool, turnId: "t1", toolName: "calculator" },
    ]);
  });

  it("coalesces new reasoning deltas into one thought per update", () => {
    const { activities } = run(
      snapshot({ reasoning: ["Comp", "aring rules"] }),
      snapshot({ reasoning: ["Comp", "aring rules", " and policy"] }),
    );
    expect(activities.slice(1)).toEqual([
      { kind: OfficeActivity.Think, turnId: "t1", text: "Comparing rules" },
      { kind: OfficeActivity.Think, turnId: "t1", text: " and policy" },
    ]);
  });

  it("ignores whitespace-only reasoning", () => {
    const { activities } = run(snapshot({ reasoning: ["  ", "\n"] }));
    expect(activities.map((a) => a.kind)).toEqual([OfficeActivity.Receive]);
  });

  it("emits the running citation total only when it grows", () => {
    const { activities } = run(
      snapshot({ citationCount: 2 }),
      snapshot({ citationCount: 2 }),
      snapshot({ citationCount: 4 }),
    );
    expect(activities.slice(1)).toEqual([
      { kind: OfficeActivity.Cite, turnId: "t1", count: 2 },
      { kind: OfficeActivity.Cite, turnId: "t1", count: 4 },
    ]);
  });
});

describe("diffTurn: endings", () => {
  it("delivers the answer and ignores anything after it", () => {
    const { activities, cursor } = run(
      snapshot({ answered: true }),
      snapshot({ answered: true, citationCount: 3, error: "late" }),
    );
    expect(activities.map((a) => a.kind)).toEqual([OfficeActivity.Receive, OfficeActivity.Deliver]);
    expect(cursor?.closed).toBe(true);
  });

  it("shows safety blocks as blocked", () => {
    for (const code of ["content_safety", "rai_blocked"]) {
      const { activities } = run(snapshot({ error: "blocked", errorCode: code, streaming: false }));
      expect(activities[1]).toEqual({ kind: OfficeActivity.Blocked, turnId: "t1" });
    }
  });

  it("shows other errors as an oops with the message", () => {
    const { activities } = run(snapshot({ error: "network down", streaming: false }));
    expect(activities[1]).toEqual({ kind: OfficeActivity.Oops, turnId: "t1", message: "network down" });
  });

  it("treats a stream that ends without answer or error as a stop", () => {
    const { activities } = run(snapshot(), snapshot({ streaming: false }));
    expect(activities.map((a) => a.kind)).toEqual([OfficeActivity.Receive, OfficeActivity.Cancel]);
  });

  it("shows a grounding rejection as a redo, not as a thought", () => {
    const note = "Post-prompt groundedness check failed; replacing answer with filter message.";
    const { activities } = run(
      snapshot({ citationCount: 1, reasoning: ["weighing"] }),
      snapshot({
        citationCount: 1,
        reasoning: ["weighing", note],
        groundingRejected: true,
        answered: true,
      }),
    );
    expect(activities.map((a) => a.kind)).toEqual([
      OfficeActivity.Receive,
      OfficeActivity.Think,
      OfficeActivity.Cite,
      OfficeActivity.Redo,
      OfficeActivity.Deliver,
    ]);
    expect(activities.some((a) => a.kind === OfficeActivity.Think && a.text.includes("groundedness"))).toBe(false);
  });
});

describe("shelfForSearch", () => {
  it("maps the search number to a shelf", () => {
    expect([0, 1, 2, 3, 9].map(shelfForSearch)).toEqual([
      ShelfId.A,
      ShelfId.A,
      ShelfId.B,
      ShelfId.C,
      ShelfId.C,
    ]);
  });
});

describe("queryFromArguments", () => {
  it("reads common query fields", () => {
    expect(queryFromArguments(JSON.stringify({ queries: ["first", "second"] }))).toBe("first");
    expect(queryFromArguments(JSON.stringify({ query: " annual leave " }))).toBe("annual leave");
    expect(queryFromArguments(JSON.stringify({ search_query: "travel expense limits" }))).toBe("travel expense limits");
  });

  it("looks one container deep", () => {
    expect(queryFromArguments(JSON.stringify({ request: { query: "Benefits Guide" } }))).toBe("Benefits Guide");
    expect(queryFromArguments(JSON.stringify({ a: { b: { query: "too deep" } } }))).toBeNull();
  });

  it("accepts short plain text and rejects empty or unrelated payloads", () => {
    expect(queryFromArguments("Employee Handbook overtime")).toBe("Employee Handbook overtime");
    expect(queryFromArguments("x".repeat(201))).toBeNull();
    expect(queryFromArguments("   ")).toBeNull();
    expect(queryFromArguments(JSON.stringify({ mode: "auto", top: 5 }))).toBeNull();
  });
});

describe("snapshotFromMessage", () => {
  it("reads what the office needs from a chat message", () => {
    const message: ChatMessage = {
      id: "m1",
      role: "assistant",
      content: "",
      streaming: true,
      reasoning: ["a", "b"],
      reasoningPlaceholder: "Searching the knowledge base…",
      toolCalls: [{ id: "c1", name: KNOWLEDGE_BASE_TOOL, arguments: "{}", elapsedMs: 10, stepMs: 10 }],
      citations: [{ id: "doc1", title: "", url: "", snippet: "", score: null, metadata: {} }],
      error: "blocked",
      errorCode: "content_safety",
      groundingRejected: true,
    };
    expect(snapshotFromMessage(message)).toEqual({
      turnId: "m1",
      streaming: true,
      retrievalStarted: true,
      reasoning: ["a", "b"],
      toolCalls: [{ name: KNOWLEDGE_BASE_TOOL, arguments: "{}" }],
      citationCount: 1,
      answered: false,
      error: "blocked",
      errorCode: "content_safety",
      groundingRejected: true,
    });
  });

  it("defaults missing fields for a bare message", () => {
    const snap = snapshotFromMessage({ id: "m2", role: "assistant", content: "Answer" });
    expect(snap).toMatchObject({
      streaming: false,
      retrievalStarted: false,
      reasoning: [],
      toolCalls: [],
      citationCount: 0,
      answered: true,
      error: null,
      errorCode: null,
      groundingRejected: false,
    });
  });
});
