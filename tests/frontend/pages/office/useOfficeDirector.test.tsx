/**
 * Vitest checks for `useOfficeDirector`: a live chat turn drives the
 * office, conversations loaded from history are not replayed, greeting,
 * `prefers-reduced-motion`, throttled narration, pausing while the tab
 * is hidden, and the ambient office (colleagues, click reactions, the
 * cat's dash to the laptop on a web search). Time is faked; the hook's
 * stall watchdog advances the office whenever animation frames do not
 * run.
 */
import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MessageRole } from "@/models/chat";
import type { ChatMessage } from "@/models/chat";
import { CharacterPose, EmployeeId, OFFICE_CAT_ID, OfficeActivity, StationId } from "@/models/office";
import type { ActorId, ActorState } from "@/models/office";
import { ChatActionType, ChatProvider, useChat } from "@/pages/chat/ChatContext";
import { STATIONS } from "@/pages/office/officeLayout";
import {
  NARRATION_THROTTLE_MS,
  latestLiveAssistant,
  useOfficeDirector,
} from "@/pages/office/useOfficeDirector";
import type { OfficeDirectorOptions } from "@/pages/office/useOfficeDirector";
import { PERSONA } from "@/persona/persona";

const RECEIVED = `${PERSONA.assistant.name} received your question.`;
const SHELF_A = `Shelf ${PERSONA.office.shelves[0].letter}`;

function wrapper({ children }: { children: ReactNode }) {
  return <ChatProvider>{children}</ChatProvider>;
}

function setup(options: OfficeDirectorOptions = { idleRoutines: false }) {
  return renderHook(
    () => ({ chat: useChat(), office: useOfficeDirector(options) }),
    { wrapper },
  );
}
type Harness = ReturnType<typeof setup>;

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function advanceUntil(predicate: () => boolean, maxMs = 15000): void {
  for (let t = 0; t <= maxMs; t += 100) {
    if (predicate()) return;
    advance(100);
  }
  throw new Error("condition not reached in time");
}

function assistant(h: Harness): ActorState {
  return actorOf(h, EmployeeId.Assistant);
}

function actorOf(h: Harness, id: ActorId): ActorState {
  const found = h.result.current.office.scene.actors.find((a) => a.id === id);
  if (found === undefined) throw new Error(`${id} missing from the scene`);
  return found;
}

function liveAssistant(id: string): ChatMessage {
  return {
    id,
    role: MessageRole.Assistant,
    content: "",
    reasoning: [],
    streaming: true,
    requestStartedAt: Date.now(),
  };
}

function startTurn(h: Harness, id = "a1"): void {
  act(() => {
    h.result.current.chat.dispatch({
      type: ChatActionType.Add,
      message: { id: `u-${id}`, role: MessageRole.User, content: "What is the annual leave policy?" },
    });
    h.result.current.chat.dispatch({ type: ChatActionType.Add, message: liveAssistant(id) });
  });
}

function searchKnowledge(h: Harness, id = "a1"): void {
  act(() => {
    h.result.current.chat.dispatch({
      type: ChatActionType.AppendToolCall,
      id,
      toolCall: {
        id: "call-1",
        name: "knowledge_base_retrieve",
        arguments: JSON.stringify({ queries: ["annual leave policy"] }),
        elapsedMs: 0,
        stepMs: 0,
      },
    });
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "visibilityState");
});

describe("latestLiveAssistant", () => {
  it("returns the last assistant message only if it streamed in this session", () => {
    const live = liveAssistant("a2");
    const loaded: ChatMessage = { id: "a1", role: MessageRole.Assistant, content: "old" };
    const user: ChatMessage = { id: "u1", role: MessageRole.User, content: "hi" };
    expect(latestLiveAssistant([loaded, user, live, user])).toBe(live);
    expect(latestLiveAssistant([live, user, loaded])).toBeNull();
    expect(latestLiveAssistant([user])).toBeNull();
  });
});

describe("useOfficeDirector", () => {
  it("starts with the assistant seated at its desk and nothing to narrate", () => {
    const h = setup();
    expect(assistant(h)).toMatchObject({ at: STATIONS[StationId.AssistantDesk].at, pose: CharacterPose.Sit });
    expect(h.result.current.office.scene.activity).toBeNull();
    expect(h.result.current.office.narration).toBe("");
  });

  it("plays a live turn: receives the question, then searches shelf A", () => {
    const h = setup();
    startTurn(h);
    advanceUntil(() => h.result.current.office.narration === RECEIVED);
    expect(h.result.current.office.scene.activity).toBe(OfficeActivity.Receive);

    searchKnowledge(h);
    advanceUntil(() => assistant(h).pose === CharacterPose.Read);
    expect(assistant(h).at).toEqual(STATIONS[StationId.ShelfA].at);
    expect(h.result.current.office.scene.searchNote).toEqual({ shelf: "a", query: "annual leave policy" });
  });

  it("does not replay a conversation loaded from history", () => {
    const h = setup();
    act(() => {
      h.result.current.chat.dispatch({
        type: ChatActionType.LoadConversation,
        conversationId: "c1",
        messages: [
          { id: "u1", role: MessageRole.User, content: "Earlier question" },
          { id: "a1", role: MessageRole.Assistant, content: "Earlier answer" },
        ],
      });
    });
    advance(3000);
    expect(h.result.current.office.scene.activity).toBeNull();
    expect(h.result.current.office.narration).toBe("");
  });

  it("makes the assistant wave when greeted", () => {
    const h = setup();
    act(() => {
      h.result.current.office.greet();
    });
    advanceUntil(() => assistant(h).pose === CharacterPose.Wave, 2000);
    expect(h.result.current.office.scene.bubbles[0]?.actorId).toBe(EmployeeId.Assistant);
  });

  it("honours prefers-reduced-motion by never walking", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const h = setup();
    expect(h.result.current.office.reducedMotion).toBe(true);
    startTurn(h);
    searchKnowledge(h);
    let walked = false;
    advanceUntil(() => {
      if (assistant(h).pose === CharacterPose.Walk) walked = true;
      return assistant(h).pose === CharacterPose.Read;
    });
    expect(walked).toBe(false);
  });

  it("throttles narration so quick beats are not read out line by line", () => {
    const h = setup();
    startTurn(h);
    advanceUntil(() => h.result.current.office.narration === RECEIVED);
    searchKnowledge(h);
    advanceUntil(() => h.result.current.office.scene.narration.includes(SHELF_A), 3000);
    expect(h.result.current.office.narration).toBe(RECEIVED);
    advance(NARRATION_THROTTLE_MS + 100);
    expect(h.result.current.office.narration).toContain(SHELF_A);
  });

  it("pauses while the tab is hidden", () => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    const h = setup();
    startTurn(h);
    advance(3000);
    expect(h.result.current.office.scene.activity).toBeNull();

    Reflect.deleteProperty(document, "visibilityState");
    advanceUntil(() => h.result.current.office.scene.activity === OfficeActivity.Receive, 3000);
  });
});

describe("useOfficeDirector ambient office", () => {
  it("brings the colleagues to life: Customer Service waves visitors in", () => {
    const h = setup();
    advanceUntil(() => actorOf(h, EmployeeId.CustomerService).pose === CharacterPose.Wave, 3000);
  });

  it("keeps everyone else still when ambient life is off", () => {
    const h = setup({ idleRoutines: false, ambient: false });
    advance(3000);
    expect(actorOf(h, EmployeeId.CustomerService).pose).toBe(CharacterPose.Idle);
    act(() => {
      h.result.current.office.poke(EmployeeId.HumanResources);
    });
    expect(actorOf(h, EmployeeId.HumanResources).pose).toBe(CharacterPose.Sit);
  });

  it("makes a clicked colleague wave", () => {
    const h = setup();
    act(() => {
      h.result.current.office.poke(EmployeeId.HumanResources);
    });
    expect(actorOf(h, EmployeeId.HumanResources).pose).toBe(CharacterPose.Wave);
  });

  it("sends the cat to the warm laptop when the assistant searches the web", () => {
    const h = setup();
    startTurn(h);
    act(() => {
      h.result.current.chat.dispatch({
        type: ChatActionType.AppendToolCall,
        id: "a1",
        toolCall: {
          id: "call-web",
          name: "web_search",
          arguments: JSON.stringify({ query: "learn.microsoft.com leave policy" }),
          elapsedMs: 0,
          stepMs: 0,
        },
      });
    });
    const laptop = STATIONS[StationId.CatLaptop].at;
    advanceUntil(() => {
      const cat = actorOf(h, OFFICE_CAT_ID).at;
      return Math.hypot(cat.x - laptop.x, cat.y - laptop.y) < 0.15 && Math.abs(cat.z - laptop.z) < 0.05;
    }, 30000);
  });
});
