/**
 * The office notice board's daily tallies and playful badges, kept per
 * browser in local storage and reset each local day. Only counts are
 * stored (answers, books consulted, web searches, sources pinned, cat
 * pets, colleagues met), never question or answer text.
 * - `tallyTurn` reads a finished answer: books follow the shelves the
 *   assistant visited (at least one once the knowledge-base search
 *   started), web searches and pinned sources are counted from the
 *   stream.
 * - `recordTurn` / `recordPet` / `recordMeet` update the day's tallies;
 *   a turn is counted once, and a new day starts fresh.
 * - `earnedBadges` names badges newly earned by the latest change.
 */
import { MessageRole } from "@/models/chat";
import type { ChatMessage } from "@/models/chat";
import { EmployeeId, OfficeBadge } from "@/models/office";
import type { OfficeStats } from "@/models/office";
import { PERSONA } from "@/persona/persona";
import { KNOWLEDGE_BASE_TOOL, WEB_SEARCH_TOOL } from "./officeActivities";

export const STATS_STORAGE_KEY = "cwyd.office.stats";
/** Shelves visited in one answer for the "Deep diver" badge. */
export const DEEP_DIVE_SHELVES = 3;
/** Sources pinned in a day for the "Source collector" badge. */
export const SOURCE_COLLECTOR_TARGET = 10;
/** Pets in a day for the "Cat whisperer" badge. */
export const CAT_WHISPERER_PETS = 5;

export interface BadgeInfo {
  readonly icon: string;
  readonly name: string;
  readonly description: string;
}

export const BADGE_INFO: Readonly<Record<OfficeBadge, BadgeInfo>> = {
  [OfficeBadge.FirstQuestion]: { icon: "🌅", name: "First question", description: "First answer of the day" },
  [OfficeBadge.DeepDiver]: { icon: "📚", name: "Deep diver", description: "Three shelves in one answer" },
  [OfficeBadge.GlobeTrotter]: { icon: "🌐", name: "Globe trotter", description: "An answer that used web search" },
  [OfficeBadge.SourceCollector]: { icon: "🔖", name: "Source collector", description: "10 sources pinned today" },
  [OfficeBadge.CatWhisperer]: {
    icon: "🐱",
    name: "Cat whisperer",
    description: `Petted ${PERSONA.office.mascotName} ${String(CAT_WHISPERER_PETS)} times`,
  },
  [OfficeBadge.MeetTheTeam]: { icon: "🤝", name: "Meet the team", description: "Said hi to every colleague" },
  [OfficeBadge.NightShift]: { icon: "🌙", name: "Night shift", description: "Visited the office at night" },
};

/** What one finished answer adds to the notice board. */
export interface TurnTally {
  readonly turnId: string;
  readonly books: number;
  readonly web: number;
  readonly sources: number;
}

const COLLEAGUES: readonly EmployeeId[] = Object.values(EmployeeId).filter((id) => id !== EmployeeId.Assistant);
const BADGES: readonly OfficeBadge[] = Object.values(OfficeBadge);

/** The local calendar day of `date`, as year-month-day. */
export function localDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${String(date.getFullYear())}-${month}-${day}`;
}

export function freshStats(day: string): OfficeStats {
  return { day, answers: 0, books: 0, web: 0, sources: 0, pets: 0, met: [], badges: [], lastTurnId: null };
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Stored tallies for `day`; anything missing, malformed or from another day starts fresh. */
export function parseStats(raw: string | null, day: string): OfficeStats {
  if (raw === null) return freshStats(day);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return freshStats(day);
  }
  if (!isRecord(parsed) || parsed.day !== day) return freshStats(day);
  const met: readonly unknown[] = Array.isArray(parsed.met) ? parsed.met : [];
  const badges: readonly unknown[] = Array.isArray(parsed.badges) ? parsed.badges : [];
  return {
    day,
    answers: count(parsed.answers),
    books: count(parsed.books),
    web: count(parsed.web),
    sources: count(parsed.sources),
    pets: count(parsed.pets),
    met: COLLEAGUES.filter((id) => met.includes(id)),
    badges: BADGES.filter((badge) => badges.includes(badge)),
    lastTurnId: typeof parsed.lastTurnId === "string" ? parsed.lastTurnId : null,
  };
}

/** The tally of a finished, answered assistant message, or `null` if it is not one. */
export function tallyTurn(message: ChatMessage): TurnTally | null {
  const finished = message.streaming !== true && message.content.length > 0;
  const failed = (message.error ?? "").length > 0;
  if (message.role !== MessageRole.Assistant || !finished || failed) return null;
  const calls = message.toolCalls ?? [];
  const searches = calls.filter((call) => call.name === KNOWLEDGE_BASE_TOOL).length;
  const startedSearching = (message.reasoningPlaceholder ?? "").length > 0;
  return {
    turnId: message.id,
    books: Math.max(searches, startedSearching ? 1 : 0),
    web: calls.filter((call) => call.name === WEB_SEARCH_TOOL).length,
    sources: message.citations?.length ?? 0,
  };
}

function onDay(stats: OfficeStats, day: string): OfficeStats {
  return stats.day === day ? stats : freshStats(day);
}

/** Adds a finished answer to the day's tallies, once. */
export function recordTurn(stats: OfficeStats, tally: TurnTally, day: string): OfficeStats {
  const current = onDay(stats, day);
  if (current.lastTurnId === tally.turnId) return current;
  return {
    ...current,
    answers: current.answers + 1,
    books: current.books + tally.books,
    web: current.web + tally.web,
    sources: current.sources + tally.sources,
    lastTurnId: tally.turnId,
  };
}

export function recordPet(stats: OfficeStats, day: string): OfficeStats {
  const current = onDay(stats, day);
  return { ...current, pets: current.pets + 1 };
}

/** Notes that a colleague's info card was opened. */
export function recordMeet(stats: OfficeStats, id: EmployeeId, day: string): OfficeStats {
  const current = onDay(stats, day);
  if (id === EmployeeId.Assistant || current.met.includes(id)) return current;
  return { ...current, met: COLLEAGUES.filter((colleague) => colleague === id || current.met.includes(colleague)) };
}

/** Badges earned by `stats` (and the answer just counted, if any) that it does not hold yet. */
export function earnedBadges(stats: OfficeStats, tally: TurnTally | null, night: boolean): OfficeBadge[] {
  const earned = new Set<OfficeBadge>();
  if (stats.answers >= 1) earned.add(OfficeBadge.FirstQuestion);
  if (tally !== null && tally.books >= DEEP_DIVE_SHELVES) earned.add(OfficeBadge.DeepDiver);
  if (tally !== null && tally.web >= 1) earned.add(OfficeBadge.GlobeTrotter);
  if (stats.sources >= SOURCE_COLLECTOR_TARGET) earned.add(OfficeBadge.SourceCollector);
  if (stats.pets >= CAT_WHISPERER_PETS) earned.add(OfficeBadge.CatWhisperer);
  if (stats.met.length >= COLLEAGUES.length) earned.add(OfficeBadge.MeetTheTeam);
  if (night) earned.add(OfficeBadge.NightShift);
  return BADGES.filter((badge) => earned.has(badge) && !stats.badges.includes(badge));
}

export function withBadges(stats: OfficeStats, badges: readonly OfficeBadge[]): OfficeStats {
  if (badges.length === 0) return stats;
  return { ...stats, badges: BADGES.filter((badge) => stats.badges.includes(badge) || badges.includes(badge)) };
}
