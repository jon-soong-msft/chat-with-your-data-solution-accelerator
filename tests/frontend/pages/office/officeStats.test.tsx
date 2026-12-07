/**
 * Vitest checks for the notice-board tallies: day keys, parsing stored
 * tallies safely, tallying a finished answer, counting each answer once,
 * daily reset, pets and colleagues met, and badge awards.
 */
import { describe, expect, it } from "vitest";
import { MessageRole } from "@/models/chat";
import type { ChatMessage } from "@/models/chat";
import { EmployeeId, OfficeBadge } from "@/models/office";
import {
  BADGE_INFO,
  earnedBadges,
  freshStats,
  localDay,
  parseStats,
  recordMeet,
  recordPet,
  recordTurn,
  tallyTurn,
  withBadges,
} from "@/pages/office/officeStats";

const DAY = "2000-01-02";

function answer(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "a1",
    role: MessageRole.Assistant,
    content: "Here is the answer [doc1].",
    streaming: false,
    reasoningPlaceholder: "Searching the knowledge base…",
    toolCalls: [
      { id: "1", name: "knowledge_base_retrieve", arguments: "{}", elapsedMs: 0, stepMs: 0 },
      { id: "2", name: "knowledge_base_retrieve", arguments: "{}", elapsedMs: 0, stepMs: 0 },
      { id: "3", name: "web_search", arguments: "{}", elapsedMs: 0, stepMs: 0 },
    ],
    citations: [
      { id: "c1", title: "A", url: "", snippet: "", score: null, metadata: {} },
      { id: "c2", title: "B", url: "", snippet: "", score: null, metadata: {} },
    ],
    ...overrides,
  };
}

describe("localDay", () => {
  it("formats the local calendar day with zero padding", () => {
    expect(localDay(new Date(2000, 0, 2, 23, 59))).toBe(DAY);
  });
});

describe("parseStats", () => {
  it("starts fresh without stored tallies, on bad JSON or for another day", () => {
    expect(parseStats(null, DAY)).toEqual(freshStats(DAY));
    expect(parseStats("{not json", DAY)).toEqual(freshStats(DAY));
    expect(parseStats(JSON.stringify({ ...freshStats("1999-12-31"), answers: 9 }), DAY)).toEqual(freshStats(DAY));
  });

  it("keeps today's tallies and drops anything malformed", () => {
    const raw = JSON.stringify({
      day: DAY,
      answers: 2,
      books: -1,
      web: "x",
      sources: 3.7,
      pets: 1,
      met: ["hr", "nobody", "assistant"],
      badges: ["deep_diver", "fake"],
      lastTurnId: 5,
    });
    expect(parseStats(raw, DAY)).toEqual({
      day: DAY,
      answers: 2,
      books: 0,
      web: 0,
      sources: 3,
      pets: 1,
      met: [EmployeeId.HumanResources],
      badges: [OfficeBadge.DeepDiver],
      lastTurnId: null,
    });
  });
});

describe("tallyTurn", () => {
  it("counts shelves, web searches and sources of a finished answer", () => {
    expect(tallyTurn(answer())).toEqual({ turnId: "a1", books: 2, web: 1, sources: 2 });
  });

  it("counts one book once the knowledge-base search started, even without tool frames", () => {
    expect(tallyTurn(answer({ toolCalls: [] }))?.books).toBe(1);
    expect(tallyTurn(answer({ toolCalls: [], reasoningPlaceholder: "" }))?.books).toBe(0);
  });

  it("ignores answers still streaming, failed, empty or from the user", () => {
    expect(tallyTurn(answer({ streaming: true }))).toBeNull();
    expect(tallyTurn(answer({ error: "boom" }))).toBeNull();
    expect(tallyTurn(answer({ content: "" }))).toBeNull();
    expect(tallyTurn(answer({ role: MessageRole.User }))).toBeNull();
  });
});

describe("recording", () => {
  const tally = { turnId: "a1", books: 3, web: 1, sources: 4 };

  it("adds an answer once", () => {
    const once = recordTurn(freshStats(DAY), tally, DAY);
    expect(once).toMatchObject({ answers: 1, books: 3, web: 1, sources: 4, lastTurnId: "a1" });
    expect(recordTurn(once, tally, DAY)).toBe(once);
  });

  it("starts a new day fresh", () => {
    const yesterday = { ...freshStats("1999-12-31"), answers: 5 };
    expect(recordTurn(yesterday, tally, DAY)).toMatchObject({ day: DAY, answers: 1 });
    expect(recordPet(yesterday, DAY)).toMatchObject({ day: DAY, pets: 1 });
  });

  it("notes each colleague met once, never the assistant", () => {
    let stats = recordMeet(freshStats(DAY), EmployeeId.ContractLegal, DAY);
    stats = recordMeet(stats, EmployeeId.HumanResources, DAY);
    stats = recordMeet(stats, EmployeeId.HumanResources, DAY);
    stats = recordMeet(stats, EmployeeId.Assistant, DAY);
    expect(stats.met).toEqual([EmployeeId.HumanResources, EmployeeId.ContractLegal]);
  });
});

describe("badges", () => {
  it("awards answer badges from the tally just counted", () => {
    const stats = { ...freshStats(DAY), answers: 1 };
    expect(earnedBadges(stats, { turnId: "a", books: 3, web: 1, sources: 0 }, false)).toEqual([
      OfficeBadge.FirstQuestion,
      OfficeBadge.DeepDiver,
      OfficeBadge.GlobeTrotter,
    ]);
    expect(earnedBadges(stats, { turnId: "a", books: 2, web: 0, sources: 0 }, false)).toEqual([
      OfficeBadge.FirstQuestion,
    ]);
  });

  it("awards daily milestones and the night shift", () => {
    const stats = {
      ...freshStats(DAY),
      sources: 10,
      pets: 5,
      met: [
        EmployeeId.HumanResources,
        EmployeeId.Operations,
        EmployeeId.ContractLegal,
        EmployeeId.ComplianceRisk,
        EmployeeId.CustomerService,
      ],
    };
    expect(earnedBadges(stats, null, true)).toEqual([
      OfficeBadge.SourceCollector,
      OfficeBadge.CatWhisperer,
      OfficeBadge.MeetTheTeam,
      OfficeBadge.NightShift,
    ]);
  });

  it("never awards a badge twice and keeps badges in a stable order", () => {
    const stats = withBadges({ ...freshStats(DAY), answers: 3 }, [OfficeBadge.NightShift, OfficeBadge.FirstQuestion]);
    expect(stats.badges).toEqual([OfficeBadge.FirstQuestion, OfficeBadge.NightShift]);
    expect(earnedBadges(stats, null, true)).toEqual([]);
    expect(withBadges(stats, [])).toBe(stats);
  });

  it("describes every badge", () => {
    for (const badge of Object.values(OfficeBadge)) {
      expect(BADGE_INFO[badge].name.length).toBeGreaterThan(0);
      expect(BADGE_INFO[badge].description.length).toBeGreaterThan(0);
    }
  });
});
