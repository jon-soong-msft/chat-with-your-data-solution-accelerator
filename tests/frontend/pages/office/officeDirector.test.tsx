/**
 * Vitest checks for the choreography director, driven with a fake
 * clock: each beat (receive, shelf searches including the ladder, web
 * search, quiet-time writing held off during the retrieval placeholder,
 * citations, delivery), merging and coalescing, pacing, interruptions
 * (new question, stop), Compliance's cameos (safety block, grounding
 * rejection), greetings, idle routines, reduced motion, bubble expiry
 * and purity.
 */
import { describe, expect, it } from "vitest";
import {
  BubbleKind,
  CharacterPose,
  EmployeeId,
  Facing,
  OFFICE_CAT_ID,
  OfficeActivity,
  SceneCue,
  ShelfId,
  StationId,
} from "@/models/office";
import type { Activity, ActorState, SceneState } from "@/models/office";
import { LADDER_TOP_Z, STATIONS } from "@/pages/office/officeLayout";
import {
  IDLE_ROUTINE_MS,
  MAX_PINNED_SOURCES,
  QUIET_MS,
  advanceDirector,
  createDirector,
  directorPace,
  directorScene,
  enqueueActivities,
  homeActors,
  isDrafting,
  isSpotlit,
  thoughtText,
} from "@/pages/office/officeDirector";
import type { AdvanceOptions, DirectorState } from "@/pages/office/officeDirector";
import { PERSONA } from "@/persona/persona";

const T1 = "t1";
const NAME = PERSONA.assistant.name;
const STILL: AdvanceOptions = { reducedMotion: false, idleRoutines: false };

const receive = (turnId = T1): Activity => ({ kind: OfficeActivity.Receive, turnId });
const search = (shelf: ShelfId, query: string | null = null, turnId = T1): Activity => ({
  kind: OfficeActivity.SearchKnowledge,
  turnId,
  shelf,
  query,
});
const placeholder = (): Activity => ({
  kind: OfficeActivity.SearchKnowledge,
  turnId: T1,
  shelf: ShelfId.A,
  query: null,
  placeholder: true,
});
const think = (text: string): Activity => ({ kind: OfficeActivity.Think, turnId: T1, text });
const web = (query: string | null): Activity => ({ kind: OfficeActivity.SearchWeb, turnId: T1, query });
const cite = (count: number): Activity => ({ kind: OfficeActivity.Cite, turnId: T1, count });
const deliver = (): Activity => ({ kind: OfficeActivity.Deliver, turnId: T1 });

function scene(state: DirectorState): SceneState {
  return directorScene(state);
}

function actor(state: DirectorState, id: string): ActorState {
  const found = scene(state).actors.find((a) => a.id === id);
  if (found === undefined) throw new Error(`no actor ${id}`);
  return found;
}

const assistant = (state: DirectorState): ActorState => actor(state, EmployeeId.Assistant);

function start(...activities: Activity[]): DirectorState {
  return enqueueActivities(createDirector(), activities);
}

/** Advance in 50 ms ticks until `predicate` holds; fails after `maxMs`. */
function runUntil(
  state: DirectorState,
  predicate: (s: DirectorState) => boolean,
  maxMs = 30000,
  options: AdvanceOptions = STILL,
): DirectorState {
  let s = state;
  for (let t = 0; t <= maxMs; t += 50) {
    if (predicate(s)) return s;
    s = advanceDirector(s, 50, options);
  }
  throw new Error("condition not reached in time");
}

function runFor(state: DirectorState, ms: number, options: AdvanceOptions = STILL): DirectorState {
  let s = state;
  for (let t = 0; t < ms; t += 50) s = advanceDirector(s, 50, options);
  return s;
}

const idle = (s: DirectorState): boolean => s.running === null && s.queue.length === 0;

describe("initial office", () => {
  it("seats the assistant at its desk and puts everyone at home", () => {
    const s = createDirector();
    const actors = scene(s).actors;
    expect(actors.map((a) => a.id)).toEqual([
      EmployeeId.Assistant,
      EmployeeId.HumanResources,
      EmployeeId.Operations,
      EmployeeId.ContractLegal,
      EmployeeId.ComplianceRisk,
      EmployeeId.CustomerService,
      OFFICE_CAT_ID,
    ]);
    expect(assistant(s)).toMatchObject({ at: STATIONS[StationId.AssistantDesk].at, pose: CharacterPose.Sit, seated: true });
    expect(scene(s).activity).toBeNull();
  });

  it("homes the cat napping on the sofa", () => {
    const cat = homeActors().find((a) => a.id === OFFICE_CAT_ID);
    expect(cat).toMatchObject({ at: STATIONS[StationId.CatSofa].at, pose: CharacterPose.Nap });
  });
});

describe("receiving a question", () => {
  it("narrates, fires the paper plane and sits the assistant down to think", () => {
    const s = runUntil(start(receive()), idle);
    expect(s.narration).toBe(`${NAME} received your question.`);
    expect(s.cues.map((c) => c.cue)).toContain(SceneCue.PlaneToInTray);
    expect(assistant(s)).toMatchObject({ seated: true, pose: CharacterPose.Think });
    expect(s.turnOpen).toBe(true);
  });
});

describe("knowledge-base searches", () => {
  it("walks to shelf A, reaches, then reads with the query pinned", () => {
    const s = runUntil(start(receive(), search(ShelfId.A, "annual leave policy")), (x) => assistant(x).pose === CharacterPose.Read);
    const sc = scene(s);
    expect(assistant(s)).toMatchObject({ at: STATIONS[StationId.ShelfA].at, pose: CharacterPose.Read, facing: Facing.FrontLeft });
    expect(sc.pulledShelves).toEqual([ShelfId.A]);
    expect(sc.searchNote).toEqual({ shelf: ShelfId.A, query: "annual leave policy" });
    expect(sc.desk.books).toEqual([ShelfId.A]);
    expect(sc.activity).toBe(OfficeActivity.SearchKnowledge);
  });

  it("merges a refined search into a queued visit to the same shelf", () => {
    let s = start(receive(), search(ShelfId.A));
    s = enqueueActivities(s, [search(ShelfId.A, "travel expense limits")]);
    expect(s.queue).toHaveLength(2);
    s = runUntil(s, (x) => assistant(x).pose === CharacterPose.Read);
    expect(scene(s).searchNote).toEqual({ shelf: ShelfId.A, query: "travel expense limits" });
    expect(scene(s).desk.books).toEqual([ShelfId.A]);
  });

  it("pins the query on the note of a visit already in progress", () => {
    let s = runUntil(
      start(receive(), search(ShelfId.A)),
      (x) => x.running?.job.kind === "activity" && x.running.job.activity.kind === OfficeActivity.SearchKnowledge,
    );
    s = enqueueActivities(s, [search(ShelfId.A, "parental leave")]);
    expect(s.queue).toHaveLength(0);
    expect(scene(s).searchNote).toEqual({ shelf: ShelfId.A, query: "parental leave" });
  });

  it("climbs the ladder for shelf C while a colleague calls out", () => {
    const s = runUntil(start(receive(), search(ShelfId.C, "benefits glossary")), (x) => assistant(x).pose === CharacterPose.Read);
    expect(assistant(s).at.z).toBeCloseTo(LADDER_TOP_Z);
    const callout = scene(s).bubbles.find((b) => b.text === "Deep dive! 📚");
    expect(callout?.actorId).not.toBe(EmployeeId.Assistant);
  });

  it("climbs back down before walking anywhere else", () => {
    let s = runUntil(start(receive(), search(ShelfId.C)), (x) => assistant(x).pose === CharacterPose.Read);
    expect(assistant(s).at.z).toBeCloseTo(LADDER_TOP_Z);
    s = enqueueActivities(s, [web("learn.microsoft.com")]);
    let walkedRaised = false;
    s = runUntil(s, (x) => {
      if (assistant(x).pose === CharacterPose.Walk && assistant(x).at.z > 0.01) walkedRaised = true;
      return assistant(x).pose === CharacterPose.Type;
    });
    expect(walkedRaised).toBe(false);
    expect(assistant(s).at).toEqual(STATIONS[StationId.Laptop].at);
  });
});

describe("web search", () => {
  it("types the query, then shows results and makes the cat curious", () => {
    let s = start(receive(), web("learn.microsoft.com policy"));
    s = runUntil(s, (x) => (scene(x).monitor?.query.length ?? 0) > 0 && !(scene(x).monitor?.showingResults ?? true));
    expect(scene(s).monitor?.query.length).toBeLessThan("learn.microsoft.com policy".length);
    s = runUntil(s, (x) => scene(x).monitor?.showingResults === true);
    expect(scene(s).monitor?.query).toBe("learn.microsoft.com policy");
    expect(assistant(s)).toMatchObject({ pose: CharacterPose.Type, facing: Facing.BackRight });
    expect(s.cues.map((c) => c.cue)).toContain(SceneCue.CatCurious);
  });
});

describe("writing the answer", () => {
  it("sits down to write once the stream has been quiet for a while", () => {
    let elapsed = 0;
    let s = runUntil(start(receive(), search(ShelfId.A)), (x) => {
      elapsed += 50;
      return x.activity === OfficeActivity.Compose && assistant(x).pose === CharacterPose.Write;
    });
    expect(elapsed).toBeGreaterThan(QUIET_MS);
    expect(assistant(s)).toMatchObject({ at: STATIONS[StationId.AssistantDesk].at, seated: true });
    const lines = scene(s).desk.paperLines;
    expect(lines).toBe(0);
    s = runFor(s, 1500);
    expect(scene(s).desk.paperLines).toBeGreaterThan(lines);
  });

  it("stays at the shelves while the chat still shows the retrieval placeholder", () => {
    let s = runFor(start(receive(), placeholder()), QUIET_MS * 3);
    expect(s.props.writing).toBe(false);
    expect(assistant(s)).toMatchObject({ at: STATIONS[StationId.ShelfA].at, pose: CharacterPose.Read });

    s = runFor(enqueueActivities(s, [search(ShelfId.A), search(ShelfId.B)]), QUIET_MS * 3);
    expect(s.props.writing).toBe(false);
    expect(assistant(s)).toMatchObject({ at: STATIONS[StationId.ShelfB].at, pose: CharacterPose.Read });

    s = enqueueActivities(s, [think("weighing annual leave against sick leave")]);
    s = runUntil(s, (x) => x.activity === OfficeActivity.Compose && assistant(x).pose === CharacterPose.Write);
    expect(assistant(s)).toMatchObject({ at: STATIONS[StationId.AssistantDesk].at, seated: true });
  });

  it("does not sit down to write while new searches keep arriving", () => {
    let s = start(receive(), search(ShelfId.A));
    let composed = false;
    const tickFor = (ms: number): void => {
      for (let t = 0; t < ms; t += 50) {
        s = advanceDirector(s, 50, STILL);
        if (s.activity === OfficeActivity.Compose) composed = true;
      }
    };
    tickFor(QUIET_MS - 500);
    s = enqueueActivities(s, [search(ShelfId.B)]);
    tickFor(QUIET_MS - 500);
    expect(composed).toBe(false);
  });

  it("pins at most six numbered sources", () => {
    const s = runUntil(start(receive(), cite(9)), (x) => scene(x).desk.pinnedSources === MAX_PINNED_SOURCES);
    expect(s.narration).toBe(`${NAME} pinned 9 sources.`);
  });

  it("delivers: sends the answer, cheers, then sits and closes the turn", () => {
    let s = start(receive(), web("x"), deliver());
    let cheered = false;
    s = runUntil(s, (x) => {
      if (assistant(x).pose === CharacterPose.Cheer) cheered = true;
      return !x.turnOpen;
    });
    expect(cheered).toBe(true);
    expect(s.cues.map((c) => c.cue)).toContain(SceneCue.ScrollToChat);
    expect(assistant(s)).toMatchObject({ pose: CharacterPose.Sit, seated: true });
    expect(scene(s)).toMatchObject({ activity: null, monitor: null, narration: `${NAME} delivered the answer.` });
  });
});

describe("pacing", () => {
  it("speeds up while jobs are queued and once the answer is in the chat", () => {
    let s = createDirector();
    expect(directorPace(s)).toBe(1);
    s = enqueueActivities(s, [receive()]);
    expect(directorPace(s)).toBe(1.4);
    s = enqueueActivities(s, [search(ShelfId.A), search(ShelfId.B)]);
    expect(directorPace(s)).toBe(3);
    s = enqueueActivities(createDirector(), [receive()]);
    s = runUntil(s, idle);
    s = enqueueActivities(s, [deliver()]);
    expect(directorPace(s)).toBeGreaterThanOrEqual(2.6);
  });

  it("delivers soon after the answer arrives even with beats queued", () => {
    let s = runUntil(start(receive()), idle);
    s = enqueueActivities(s, [search(ShelfId.A), search(ShelfId.B), search(ShelfId.C), web("x"), deliver()]);
    let elapsed = 0;
    s = runUntil(s, (x) => {
      elapsed += 50;
      return !x.turnOpen;
    });
    expect(elapsed).toBeLessThan(12000);
  });
});

describe("interruptions", () => {
  it("ignores activities from an earlier turn", () => {
    let s = start(receive("t1"));
    s = enqueueActivities(s, [receive("t2"), search(ShelfId.A, null, "t1")]);
    expect(s.queue).toEqual([{ kind: "activity", activity: receive("t2") }]);
  });

  it("lets a new question interrupt the previous turn", () => {
    let s = runUntil(start(receive(), search(ShelfId.A)), (x) => assistant(x).pose === CharacterPose.Walk);
    s = enqueueActivities(s, [receive("t2")]);
    expect(s.running).toBeNull();
    expect(s.queue).toEqual([{ kind: "activity", activity: receive("t2") }]);
    expect(s.turnId).toBe("t2");
  });

  it("stops: comes down, shrugs, returns to the desk and closes the turn", () => {
    let s = runUntil(start(receive(), search(ShelfId.C)), (x) => assistant(x).at.z > 0.5);
    s = enqueueActivities(s, [{ kind: OfficeActivity.Cancel, turnId: T1 }]);
    let shrugged = false;
    s = runUntil(s, (x) => {
      if (assistant(x).pose === CharacterPose.Shrug) shrugged = true;
      return !x.turnOpen && idle(x);
    });
    expect(shrugged).toBe(true);
    expect(assistant(s)).toMatchObject({ at: STATIONS[StationId.AssistantDesk].at, seated: true });
    expect(scene(s)).toMatchObject({ narration: "Stopped.", pulledShelves: [] });
  });
});

describe("Compliance & Risk cameos", () => {
  it("safety block: CR stands with a stop sign while the assistant shrugs", () => {
    let s = start(receive(), { kind: OfficeActivity.Blocked, turnId: T1 });
    s = runUntil(s, (x) => assistant(x).pose === CharacterPose.Shrug);
    expect(actor(s, EmployeeId.ComplianceRisk)).toMatchObject({ pose: CharacterPose.Stop, seated: false });
    const sign = scene(s).bubbles.find((b) => b.actorId === EmployeeId.Assistant);
    expect(sign?.kind).toBe(BubbleKind.Sign);
    s = runUntil(s, (x) => !x.turnOpen);
    s = runFor(s, 3000);
    expect(actor(s, EmployeeId.ComplianceRisk)).toMatchObject({ pose: CharacterPose.Sit, seated: true });
  });

  it("grounding rejection: CR inspects and the assistant bins the draft", () => {
    let s = start(receive(), cite(1), { kind: OfficeActivity.Redo, turnId: T1 });
    let inspected = false;
    s = runUntil(s, (x) => {
      if (actor(x, EmployeeId.ComplianceRisk).pose === CharacterPose.Inspect) inspected = true;
      return idle(x);
    });
    expect(inspected).toBe(true);
    expect(s.cues.map((c) => c.cue)).toContain(SceneCue.PaperToBin);
    expect(assistant(s).pose).toBe(CharacterPose.Write);
  });
});

describe("greetings and idle life", () => {
  it("waves and greets when idle", () => {
    const s = runFor(start({ kind: OfficeActivity.Greet, turnId: null }), 200);
    expect(assistant(s).pose).toBe(CharacterPose.Wave);
    expect(PERSONA.office.lines.greetings).toContain(scene(s).bubbles[0]?.text);
  });

  it("says it is busy instead of greeting during a turn", () => {
    let s = start(receive());
    s = enqueueActivities(s, [{ kind: OfficeActivity.Greet, turnId: null }]);
    expect(s.queue).toHaveLength(1);
    expect(scene(s).bubbles.map((b) => b.text)).toContain("Working on it! 🙂");
  });

  it("starts a routine after a quiet spell between turns, when allowed", () => {
    const withRoutines = runFor(createDirector(), IDLE_ROUTINE_MS + 200, { reducedMotion: false, idleRoutines: true });
    expect(withRoutines.running?.job.kind).toBe("routine");
    const without = runFor(createDirector(), IDLE_ROUTINE_MS + 200);
    expect(without.running).toBeNull();
  });

  it("drops a routine as soon as a question arrives", () => {
    let s = runFor(createDirector(), IDLE_ROUTINE_MS + 200, { reducedMotion: false, idleRoutines: true });
    s = enqueueActivities(s, [receive()]);
    expect(s.running).toBeNull();
    expect(s.queue).toEqual([{ kind: "activity", activity: receive() }]);
  });

  it("lets speech bubbles expire", () => {
    const s = runFor(start({ kind: OfficeActivity.Greet, turnId: null }), 3000);
    expect(scene(s).bubbles).toEqual([]);
  });
});

describe("reduced motion", () => {
  it("moves the assistant without walking or climbing", () => {
    const options: AdvanceOptions = { reducedMotion: true, idleRoutines: false };
    let s = start(receive(), search(ShelfId.C));
    let walked = false;
    s = runUntil(
      s,
      (x) => {
        if (assistant(x).pose === CharacterPose.Walk || assistant(x).pose === CharacterPose.Climb) walked = true;
        return idle(x);
      },
      30000,
      options,
    );
    expect(walked).toBe(false);
    expect(assistant(s).at).toEqual({ ...STATIONS[StationId.ShelfC].at, z: LADDER_TOP_Z });
  });
});

describe("purity and helpers", () => {
  it("never mutates the state it is given", () => {
    const before = start(receive(), search(ShelfId.B, "x"));
    const snapshot = JSON.stringify(before);
    advanceDirector(before, 500, STILL);
    enqueueActivities(before, [web("y")]);
    expect(JSON.stringify(before)).toBe(snapshot);
  });

  it("summarizes reasoning as a few distinct long words", () => {
    expect(thoughtText("Comparing resolutions with governance requirements")).toBe(
      "💭 resolutions · governance · requirements",
    );
    expect(thoughtText("ok then")).toBe("💭 hmm…");
  });

  it("treats the draft as on the desk while the assistant writes or it has lines or tabs", () => {
    const idle = directorScene(createDirector());
    expect(isDrafting(idle)).toBe(false);
    const writing: SceneState = {
      ...idle,
      actors: idle.actors.map((a) => (a.id === EmployeeId.Assistant ? { ...a, pose: CharacterPose.Write } : a)),
    };
    expect(isDrafting(writing)).toBe(true);
    expect(isDrafting({ ...idle, desk: { books: [], paperLines: 2, pinnedSources: 0 } })).toBe(true);
    expect(isDrafting({ ...idle, desk: { books: [], paperLines: 0, pinnedSources: 1 } })).toBe(true);
  });

  it("spotlights the assistant while it works on a turn, but not for a greeting", () => {
    const idleScene = directorScene(createDirector());
    expect(isSpotlit(idleScene)).toBe(false);
    expect(isSpotlit(scene(runFor(start(receive()), 50)))).toBe(true);
    expect(isSpotlit({ ...idleScene, activity: OfficeActivity.Greet })).toBe(false);
    expect(isSpotlit(scene(runUntil(start(receive(), deliver()), idle)))).toBe(false);
  });
});
