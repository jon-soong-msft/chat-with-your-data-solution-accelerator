/**
 * React binding for the notice board: loads today's office tallies from
 * local storage (per browser, reset each local day), counts each live
 * answer once it finishes, records cat pets and colleagues met, awards
 * badges (including "Night shift" in the dark theme) and reports each
 * new badge through `onBadge`, then saves the tallies back. Storage
 * failures (private browsing, quota) only mean the tallies are not kept.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { EmployeeId, OfficeBadge, OfficeStats } from "@/models/office";
import { useChat } from "@/pages/chat/ChatContext";
import {
  STATS_STORAGE_KEY,
  earnedBadges,
  localDay,
  parseStats,
  recordMeet,
  recordPet,
  recordTurn,
  tallyTurn,
  withBadges,
} from "./officeStats";
import type { TurnTally } from "./officeStats";
import { latestLiveAssistant } from "./useOfficeDirector";

export interface OfficeStatsOptions {
  /** The office is shown at night (dark theme). */
  readonly night: boolean;
  /** Called once for each badge newly earned. */
  readonly onBadge?: (badge: OfficeBadge) => void;
}

export interface OfficeStatsApi {
  readonly stats: OfficeStats;
  readonly recordPet: () => void;
  readonly recordMeet: (id: EmployeeId) => void;
}

function today(): string {
  return localDay(new Date());
}

function loadStats(): OfficeStats {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STATS_STORAGE_KEY);
  } catch {
    raw = null;
  }
  return parseStats(raw, today());
}

export function useOfficeStats({ night, onBadge }: OfficeStatsOptions): OfficeStatsApi {
  const { state: chat } = useChat();
  const [stats, setStats] = useState<OfficeStats>(loadStats);
  const statsRef = useRef(stats);
  const nightRef = useRef(night);
  const onBadgeRef = useRef(onBadge);

  useEffect(() => {
    nightRef.current = night;
    onBadgeRef.current = onBadge;
  }, [night, onBadge]);

  const commit = useCallback((next: OfficeStats, tally: TurnTally | null): void => {
    const earned = earnedBadges(next, tally, nightRef.current);
    const settled = withBadges(next, earned);
    statsRef.current = settled;
    setStats(settled);
    for (const badge of earned) onBadgeRef.current?.(badge);
  }, []);

  const live = latestLiveAssistant(chat.messages);
  useEffect(() => {
    const tally = live === null ? null : tallyTurn(live);
    if (tally === null || tally.turnId === statsRef.current.lastTurnId) return;
    commit(recordTurn(statsRef.current, tally, today()), tally);
  }, [live, commit]);

  useEffect(() => {
    if (night) commit(statsRef.current, null);
  }, [night, commit]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
    } catch {
      // Storage unavailable: today's tallies stay in memory only.
    }
  }, [stats]);

  const pet = useCallback((): void => {
    commit(recordPet(statsRef.current, today()), null);
  }, [commit]);

  const meet = useCallback(
    (id: EmployeeId): void => {
      commit(recordMeet(statsRef.current, id, today()), null);
    },
    [commit],
  );

  return { stats, recordPet: pet, recordMeet: meet };
}
