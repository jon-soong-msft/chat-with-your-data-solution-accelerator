/**
 * Vitest checks for `useOfficeStats`: loads and saves today's tallies,
 * counts a live answer once it finishes (never replaying history),
 * records pets and colleagues met, reports newly earned badges, and
 * awards "Night shift" in the dark theme.
 */
import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MessageRole } from "@/models/chat";
import { EmployeeId, OfficeBadge } from "@/models/office";
import { ChatActionType, ChatProvider, useChat } from "@/pages/chat/ChatContext";
import { STATS_STORAGE_KEY, freshStats, localDay } from "@/pages/office/officeStats";
import { useOfficeStats } from "@/pages/office/useOfficeStats";
import type { OfficeStatsOptions } from "@/pages/office/useOfficeStats";

function wrapper({ children }: { children: ReactNode }) {
  return <ChatProvider>{children}</ChatProvider>;
}

function setup(options: OfficeStatsOptions = { night: false }) {
  return renderHook(
    (props: OfficeStatsOptions) => ({ chat: useChat(), office: useOfficeStats(props) }),
    { wrapper, initialProps: options },
  );
}

function stored(): unknown {
  return JSON.parse(window.localStorage.getItem(STATS_STORAGE_KEY) ?? "null");
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  window.localStorage.clear();
});

describe("useOfficeStats", () => {
  it("loads today's stored tallies", () => {
    window.localStorage.setItem(
      STATS_STORAGE_KEY,
      JSON.stringify({ ...freshStats(localDay(new Date())), answers: 4 }),
    );
    expect(setup().result.current.office.stats.answers).toBe(4);
  });

  it("counts a live answer once it finishes, then saves it", () => {
    const onBadge = vi.fn();
    const h = setup({ night: false, onBadge });
    act(() => {
      h.result.current.chat.dispatch({
        type: ChatActionType.Add,
        message: {
          id: "a1",
          role: MessageRole.Assistant,
          content: "",
          streaming: true,
          requestStartedAt: Date.now(),
          reasoningPlaceholder: "Searching the knowledge base…",
        },
      });
    });
    expect(h.result.current.office.stats.answers).toBe(0);
    act(() => {
      h.result.current.chat.dispatch({ type: ChatActionType.AppendAnswer, id: "a1", chunk: "Answer." });
      h.result.current.chat.dispatch({ type: ChatActionType.FinishStream, id: "a1" });
    });
    expect(h.result.current.office.stats).toMatchObject({ answers: 1, books: 1, lastTurnId: "a1" });
    expect(onBadge).toHaveBeenCalledWith(OfficeBadge.FirstQuestion);
    expect(stored()).toMatchObject({ answers: 1 });

    h.rerender({ night: false, onBadge });
    expect(h.result.current.office.stats.answers).toBe(1);
    expect(onBadge).toHaveBeenCalledTimes(1);
  });

  it("does not count conversations loaded from history", () => {
    const h = setup();
    act(() => {
      h.result.current.chat.dispatch({
        type: ChatActionType.LoadConversation,
        conversationId: "c1",
        messages: [{ id: "old", role: MessageRole.Assistant, content: "Earlier answer" }],
      });
    });
    expect(h.result.current.office.stats.answers).toBe(0);
  });

  it("records cat pets and colleagues met", () => {
    const h = setup();
    act(() => {
      h.result.current.office.recordPet();
      h.result.current.office.recordMeet(EmployeeId.Operations);
    });
    expect(h.result.current.office.stats).toMatchObject({ pets: 1, met: [EmployeeId.Operations] });
  });

  it("awards the night shift in the dark theme", () => {
    const onBadge = vi.fn();
    const h = setup({ night: true, onBadge });
    expect(h.result.current.office.stats.badges).toContain(OfficeBadge.NightShift);
    expect(onBadge).toHaveBeenCalledWith(OfficeBadge.NightShift);
  });
});
