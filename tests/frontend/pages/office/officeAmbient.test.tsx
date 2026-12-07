/**
 * Vitest checks for the ambient office: everyone starts at home,
 * Customer Service waves visitors in, colleagues run desk routines, two
 * colleagues meet at the pantry only while the assistant is free, the cat naps,
 * wanders and dashes to the laptop on a web search, clicks get
 * reactions, reduced motion keeps everyone home, and the ambient cast
 * merges with the director's scene.
 */
import { describe, expect, it } from "vitest";
import {
  BubbleKind,
  CharacterPose,
  EmployeeId,
  OFFICE_CAT_ID,
  OfficeActivity,
  SceneCue,
  StationId,
} from "@/models/office";
import type { ActorId, ActorState } from "@/models/office";
import {
  advanceAmbient,
  ambientActors,
  ambientBubbles,
  applyAmbientCues,
  composeScene,
  createAmbient,
  pokeAmbient,
} from "@/pages/office/officeAmbient";
import type { AmbientContext, AmbientState } from "@/pages/office/officeAmbient";
import { createDirector, enqueueActivities, advanceDirector } from "@/pages/office/officeDirector";
import { STATIONS } from "@/pages/office/officeLayout";
import { rosterEntry } from "@/pages/office/officeRoster";
import { PERSONA } from "@/persona/persona";

const FREE: AmbientContext = { turnOpen: false, reducedMotion: false };
const BUSY: AmbientContext = { turnOpen: true, reducedMotion: false };
const STEP_MS = 50;

function actor(state: AmbientState, id: ActorId): ActorState {
  const found = ambientActors(state).find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`missing ${id}`);
  return found;
}

function runFor(
  state: AmbientState,
  ms: number,
  context: AmbientContext,
  onTick: (s: AmbientState) => void = () => {},
): AmbientState {
  let s = state;
  for (let t = 0; t < ms; t += STEP_MS) {
    s = advanceAmbient(s, STEP_MS, context);
    onTick(s);
  }
  return s;
}

function runUntil(state: AmbientState, predicate: (s: AmbientState) => boolean, context = FREE, maxMs = 90000) {
  let s = state;
  for (let t = 0; t <= maxMs; t += STEP_MS) {
    if (predicate(s)) return s;
    s = advanceAmbient(s, STEP_MS, context);
  }
  throw new Error("condition not reached");
}

const atStation = (a: ActorState, station: StationId): boolean =>
  Math.hypot(a.at.x - STATIONS[station].at.x, a.at.y - STATIONS[station].at.y) < 0.15 &&
  Math.abs(a.at.z - STATIONS[station].at.z) < 0.05;

const DESK_COLLEAGUES = [
  EmployeeId.HumanResources,
  EmployeeId.Operations,
  EmployeeId.ContractLegal,
  EmployeeId.ComplianceRisk,
];

describe("createAmbient", () => {
  it("starts everyone at home: colleagues resting, the cat napping on the sofa", () => {
    const s = createAmbient();
    for (const id of DESK_COLLEAGUES) {
      expect(atStation(actor(s, id), rosterEntry(id).home)).toBe(true);
      expect(actor(s, id).pose).toBe(CharacterPose.Sit);
    }
    expect(actor(s, EmployeeId.CustomerService).pose).toBe(CharacterPose.Idle);
    expect(actor(s, OFFICE_CAT_ID)).toMatchObject({ pose: CharacterPose.Nap, at: STATIONS[StationId.CatSofa].at });
  });

  it("is deterministic for a seed", () => {
    expect(runFor(createAmbient(3), 20000, FREE)).toEqual(runFor(createAmbient(3), 20000, FREE));
  });

  it("lists the assistant first, resting at its desk, for the director to replace", () => {
    expect(ambientActors(createAmbient())[0]).toMatchObject({ id: EmployeeId.Assistant, seated: true });
  });
});

describe("colleagues", () => {
  it("has Customer Service wave visitors in with the reception greeting", () => {
    const s = runFor(createAmbient(), 1300, FREE);
    expect(actor(s, EmployeeId.CustomerService).pose).toBe(CharacterPose.Wave);
    expect(ambientBubbles(s)).toContainEqual({
      actorId: EmployeeId.CustomerService,
      kind: BubbleKind.Speech,
      text: `${PERSONA.office.receptionTitle} 👋`,
    });
  });

  it("runs each colleague's own desk routine", () => {
    const seen = new Map<ActorId, Set<CharacterPose>>();
    runFor(createAmbient(), 30000, BUSY, (s) => {
      for (const id of DESK_COLLEAGUES) {
        const poses = seen.get(id) ?? new Set<CharacterPose>();
        poses.add(actor(s, id).pose);
        seen.set(id, poses);
      }
    });
    for (const id of DESK_COLLEAGUES) {
      expect(seen.get(id)?.has(rosterEntry(id).look.deskPose)).toBe(true);
    }
  });

  it("never starts a pantry chat while the assistant is working", () => {
    let walked = false;
    runFor(createAmbient(), 60000, BUSY, (s) => {
      if (s.banter !== null) walked = true;
      for (const id of DESK_COLLEAGUES) if (actor(s, id).pose === CharacterPose.Walk) walked = true;
    });
    expect(walked).toBe(false);
  });

  it("sends two colleagues to the pantry to chat, then back to their desks", () => {
    let s = runUntil(createAmbient(), (state) => state.banter !== null);
    const banter = s.banter;
    if (banter === null) throw new Error("no banter");
    s = runUntil(s, (state) => atStation(actor(state, banter.speaker), StationId.PantryLeft));
    s = runUntil(s, (state) => ambientBubbles(state).some((b) => b.actorId === banter.speaker && b.text === banter.lines[0]));
    s = runUntil(s, (state) => ambientBubbles(state).some((b) => b.actorId === banter.listener && b.text === banter.lines[1]));
    s = runUntil(s, (state) => state.banter === null);
    for (const id of [banter.speaker, banter.listener]) {
      const home = id === OFFICE_CAT_ID ? StationId.CatSofa : rosterEntry(id).home;
      expect(atStation(actor(s, id), home)).toBe(true);
    }
  });
});

describe("the office cat", () => {
  it("wakes from its nap, wanders the floor and returns to nap on the sofa", () => {
    let s = runUntil(createAmbient(), (state) => actor(state, OFFICE_CAT_ID).pose === CharacterPose.Walk);
    s = runUntil(s, (state) => actor(state, OFFICE_CAT_ID).at.z === 0);
    s = runUntil(s, (state) => actor(state, OFFICE_CAT_ID).pose === CharacterPose.Nap);
    expect(atStation(actor(s, OFFICE_CAT_ID), StationId.CatSofa)).toBe(true);
  });

  it("dashes to the warm laptop when the assistant starts a web search", () => {
    let s = applyAmbientCues(createAmbient(), [{ id: 1, cue: SceneCue.CatCurious }]);
    expect(ambientBubbles(runFor(s, 100, BUSY)).map((b) => b.text)).toContain("Zoomies! 💨");
    s = runUntil(s, (state) => atStation(actor(state, OFFICE_CAT_ID), StationId.CatLaptop), BUSY, 20000);
    s = runFor(s, 200, BUSY);
    expect(ambientBubbles(s).map((b) => b.text)).toContain("Warm laptop! 🐾");
  });

  it("ignores unrelated cues", () => {
    const s = createAmbient();
    expect(applyAmbientCues(s, [{ id: 1, cue: SceneCue.DrinkPour }])).toBe(s);
  });
});

describe("click reactions", () => {
  it("makes a colleague wave for a moment", () => {
    let s = pokeAmbient(createAmbient(), EmployeeId.ContractLegal);
    expect(actor(s, EmployeeId.ContractLegal).pose).toBe(CharacterPose.Wave);
    s = runFor(s, 1600, BUSY);
    expect(actor(s, EmployeeId.ContractLegal).pose).not.toBe(CharacterPose.Wave);
  });

  it("makes the napping cat sit up and purr", () => {
    const s = pokeAmbient(createAmbient(), OFFICE_CAT_ID);
    expect(actor(s, OFFICE_CAT_ID).pose).toBe(CharacterPose.Sit);
    expect(ambientBubbles(s)[0]?.actorId).toBe(OFFICE_CAT_ID);
  });

  it("ignores clicks on the assistant, which the director handles", () => {
    const s = createAmbient();
    expect(pokeAmbient(s, EmployeeId.Assistant)).toBe(s);
  });
});

describe("reduced motion", () => {
  it("keeps everyone resting at home", () => {
    let moved = false;
    const s = runFor(createAmbient(), 60000, { turnOpen: false, reducedMotion: true }, (state) => {
      if (ambientActors(state).some((a) => a.pose === CharacterPose.Walk)) moved = true;
    });
    expect(moved).toBe(false);
    expect(s.banter).toBeNull();
    expect(actor(s, OFFICE_CAT_ID).pose).toBe(CharacterPose.Nap);
  });
});

describe("composeScene", () => {
  it("draws the assistant from the director and everyone else from the ambient office", () => {
    const ambient = pokeAmbient(createAmbient(), EmployeeId.HumanResources);
    const scene = composeScene(createDirector(), ambient);
    expect(scene.actors.map((a) => a.id)).toEqual([
      EmployeeId.Assistant,
      EmployeeId.HumanResources,
      EmployeeId.Operations,
      EmployeeId.ContractLegal,
      EmployeeId.ComplianceRisk,
      EmployeeId.CustomerService,
      OFFICE_CAT_ID,
    ]);
    expect(scene.actors[1]?.pose).toBe(CharacterPose.Wave);
  });

  it("adds ambient bubbles but lets the director's bubble win for the same character", () => {
    let director = enqueueActivities(createDirector(), [{ kind: OfficeActivity.Greet, turnId: null }]);
    director = advanceDirector(director, 50);
    const ambient = pokeAmbient(createAmbient(), OFFICE_CAT_ID);
    const scene = composeScene(director, ambient);
    expect(scene.bubbles.map((b) => b.actorId)).toEqual([EmployeeId.Assistant, OFFICE_CAT_ID]);
  });
});

describe("purity", () => {
  it("never mutates the state it is given", () => {
    const before = createAmbient();
    const snapshot = JSON.stringify(before);
    advanceAmbient(before, 500, FREE);
    pokeAmbient(before, OFFICE_CAT_ID);
    applyAmbientCues(before, [{ id: 1, cue: SceneCue.CatCurious }]);
    expect(JSON.stringify(before)).toBe(snapshot);
  });
});
