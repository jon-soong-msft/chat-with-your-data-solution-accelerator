/**
 * Vitest checks for the office domain model: every closed set maps its
 * members to the expected wire strings and stays read-only at the type
 * layer, the `Activity` union narrows on `kind` so each activity only
 * exposes its own fields, and a full `SceneState` literal type-checks.
 */
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  Accessory,
  BubbleKind,
  CharacterPose,
  ChatView,
  EasterEgg,
  Emblem,
  EmployeeId,
  EmployeeStatus,
  Facing,
  HeldProp,
  IdleRoutine,
  OFFICE_CAT_ID,
  OfficeActivity,
  OfficeBadge,
  OverlayEffectKind,
  SceneCue,
  ShelfId,
  StationId,
} from "@/models/office";
import type { Activity, ActorId, OfficeStats, SceneState } from "@/models/office";

const sortedValues = (set: Record<string, string>): string[] =>
  [...Object.values(set)].sort();

describe("office closed sets", () => {
  it("OfficeActivity covers every activity shown in the office", () => {
    expect(sortedValues(OfficeActivity)).toEqual(
      [
        "greet",
        "receive",
        "search_knowledge",
        "search_web",
        "use_tool",
        "think",
        "compose",
        "cite",
        "deliver",
        "redo",
        "blocked",
        "oops",
        "cancel",
      ].sort(),
    );
  });

  it("IdleRoutine covers the assistant's between-turn routines", () => {
    expect(sortedValues(IdleRoutine)).toEqual(
      ["pantry_break", "read_tablet", "tidy_shelf"],
    );
  });

  it("ShelfId maps the three library shelves", () => {
    expect(ShelfId.A).toBe("a");
    expect(ShelfId.B).toBe("b");
    expect(ShelfId.C).toBe("c");
    expectTypeOf<ShelfId>().toEqualTypeOf<"a" | "b" | "c">();
  });

  it("CharacterPose covers every drawable pose", () => {
    expect(sortedValues(CharacterPose)).toEqual(
      [
        "idle",
        "sit",
        "walk",
        "reach",
        "read",
        "type",
        "write",
        "think",
        "wave",
        "cheer",
        "shrug",
        "climb",
        "scratch",
        "stop",
        "inspect",
        "sip",
        "phone",
        "stamp",
        "nap",
      ].sort(),
    );
  });

  it("Facing has two front and two back directions", () => {
    expect(sortedValues(Facing)).toEqual(
      ["back_left", "back_right", "front_left", "front_right"],
    );
  });

  it("StationId names every spot characters walk to", () => {
    expect(sortedValues(StationId)).toEqual(
      [
        "assistant_desk",
        "shelf_a",
        "shelf_b",
        "shelf_c",
        "laptop",
        "cabinet",
        "pantry_machine",
        "pantry_left",
        "pantry_right",
        "hr_desk",
        "ops_desk",
        "legal_desk",
        "compliance_desk",
        "reception",
        "cat_sofa",
        "cat_laptop",
      ].sort(),
    );
  });

  it("EmployeeId uses the assistant plus short department acronyms", () => {
    expect(EmployeeId.Assistant).toBe("assistant");
    expect(EmployeeId.HumanResources).toBe("hr");
    expect(EmployeeId.Operations).toBe("ops");
    expect(EmployeeId.ContractLegal).toBe("cl");
    expect(EmployeeId.ComplianceRisk).toBe("cr");
    expect(EmployeeId.CustomerService).toBe("cs");
  });

  it("EmployeeStatus distinguishes available and joining-soon staff", () => {
    expect(sortedValues(EmployeeStatus)).toEqual(["available", "joining_soon"]);
  });

  it("BubbleKind covers speech, thought and sign bubbles", () => {
    expect(sortedValues(BubbleKind)).toEqual(["sign", "speech", "thought"]);
  });

  it("Accessory, Emblem and HeldProp cover the cast's looks", () => {
    expect(sortedValues(Accessory)).toEqual(
      ["antenna", "cap", "glasses", "headset", "heart_antenna", "helmet", "pencil"],
    );
    expect(sortedValues(Emblem)).toEqual(
      ["folder", "lanyard", "scales", "shield", "smile", "star"],
    );
    expect(sortedValues(HeldProp)).toEqual(["clipboard", "folder", "scroll", "tablet"]);
  });

  it("ActorId is the cast plus the office cat", () => {
    expect(OFFICE_CAT_ID).toBe("cat");
    expectTypeOf<ActorId>().toEqualTypeOf<
      "assistant" | "hr" | "ops" | "cl" | "cr" | "cs" | "cat"
    >();
  });

  it("every closed set is read-only at the type layer (`as const`)", () => {
    // Never invoked: the assignments only need to fail type-checking,
    // and must not mutate the shared objects at runtime.
    const mutations = [
      () => {
        // @ts-expect-error -- `as const` maps must be readonly at compile time.
        OfficeActivity.Greet = "mutated";
      },
      () => {
        // @ts-expect-error -- `as const` maps must be readonly at compile time.
        CharacterPose.Idle = "mutated";
      },
      () => {
        // @ts-expect-error -- `as const` maps must be readonly at compile time.
        StationId.Laptop = "mutated";
      },
    ];
    expect(mutations).toHaveLength(3);
  });
});

describe("Activity union", () => {
  const summarize = (activity: Activity): string => {
    switch (activity.kind) {
      case OfficeActivity.SearchKnowledge:
        return `shelf ${activity.shelf}: ${activity.query ?? "(pending)"}`;
      case OfficeActivity.SearchWeb:
        return `web: ${activity.query ?? "(pending)"}`;
      case OfficeActivity.UseTool:
        return `tool: ${activity.toolName}`;
      case OfficeActivity.Think:
        return `think: ${activity.text}`;
      case OfficeActivity.Cite:
        return `cite: ${String(activity.count)}`;
      case OfficeActivity.Oops:
        return `oops: ${activity.message}`;
      default:
        return activity.kind;
    }
  };

  it("narrows on `kind` to each activity's own fields", () => {
    const activities: Activity[] = [
      { kind: OfficeActivity.Greet, turnId: null },
      { kind: OfficeActivity.Receive, turnId: "t1" },
      { kind: OfficeActivity.SearchKnowledge, turnId: "t1", shelf: ShelfId.B, query: "annual leave policy" },
      { kind: OfficeActivity.SearchWeb, turnId: "t1", query: null },
      { kind: OfficeActivity.UseTool, turnId: "t1", toolName: "calculator" },
      { kind: OfficeActivity.Think, turnId: "t1", text: "comparing" },
      { kind: OfficeActivity.Cite, turnId: "t1", count: 3 },
      { kind: OfficeActivity.Oops, turnId: "t1", message: "boom" },
      { kind: OfficeActivity.Deliver, turnId: "t1" },
    ];
    expect(activities.map(summarize)).toEqual([
      "greet",
      "receive",
      "shelf b: annual leave policy",
      "web: (pending)",
      "tool: calculator",
      "think: comparing",
      "cite: 3",
      "oops: boom",
      "deliver",
    ]);
  });

  it("only a greeting may omit the turn id", () => {
    // @ts-expect-error -- turn-bound activities require a string turnId.
    const orphan: Activity = { kind: OfficeActivity.Deliver, turnId: null };
    expect(orphan.kind).toBe("deliver");
  });

  it("rejects fields that belong to a different activity", () => {
    const receive: Activity = {
      kind: OfficeActivity.Receive,
      turnId: "t1",
      // @ts-expect-error -- `shelf` only exists on knowledge searches.
      shelf: ShelfId.A,
    };
    expect(receive.kind).toBe("receive");
  });
});

describe("SceneState", () => {
  it("accepts a full renderer-agnostic snapshot", () => {
    const scene: SceneState = {
      actors: [
        {
          id: EmployeeId.Assistant,
          at: { x: 6.7, y: 1.4, z: 1 },
          facing: Facing.FrontRight,
          pose: CharacterPose.Read,
          seated: false,
        },
        {
          id: OFFICE_CAT_ID,
          at: { x: 14.9, y: 0.7, z: 1 },
          facing: Facing.FrontLeft,
          pose: CharacterPose.Sit,
          seated: false,
        },
      ],
      bubbles: [
        { actorId: EmployeeId.ComplianceRisk, kind: BubbleKind.Speech, text: "Deep dive!" },
      ],
      activity: OfficeActivity.SearchKnowledge,
      narration: "The assistant is searching Shelf C.",
      pulledShelves: [ShelfId.A, ShelfId.B, ShelfId.C],
      searchNote: { shelf: ShelfId.C, query: "travel expense limits" },
      monitor: null,
      desk: { books: [ShelfId.A, ShelfId.B], paperLines: 0, pinnedSources: 0 },
      cues: [{ id: 1, cue: SceneCue.PlaneToInTray }],
    };
    expect(scene.actors.map((a) => a.id)).toEqual(["assistant", "cat"]);
    expect(scene.searchNote?.shelf).toBe("c");
    expect(scene.monitor).toBeNull();
    expect(scene.desk.books).toHaveLength(2);
    expect(scene.cues[0]?.cue).toBe("plane_to_in_tray");
  });
});

describe("SceneCue enum", () => {
  it("covers every one-shot effect", () => {
    expect(sortedValues(SceneCue)).toEqual(
      ["cat_curious", "drink_pour", "paper_to_bin", "papers_scatter", "plane_to_in_tray", "scroll_to_chat"],
    );
  });
});

describe("EasterEgg and OfficeBadge enums", () => {
  it("EasterEgg names every clickable piece of scenery", () => {
    expect(sortedValues(EasterEgg)).toEqual(
      ["circuit_tree", "employee_of_the_month", "notice_board", "pantry_machine", "window"],
    );
  });

  it("OfficeBadge names every notice-board achievement", () => {
    expect(sortedValues(OfficeBadge)).toEqual([
      "cat_whisperer",
      "deep_diver",
      "first_question",
      "globe_trotter",
      "meet_the_team",
      "night_shift",
      "source_collector",
    ]);
  });

  it("OverlayEffectKind covers flying, floating and pinned-bubble effects", () => {
    expect(sortedValues(OverlayEffectKind)).toEqual(["float", "fly", "say"]);
  });

  it("ChatView names the classic and office views", () => {
    expect(sortedValues(ChatView)).toEqual(["classic", "office"]);
  });
});

describe("OfficeStats", () => {
  it("holds counts, met colleagues and badges for one day", () => {
    const stats: OfficeStats = {
      day: "day-1",
      answers: 2,
      books: 3,
      web: 1,
      sources: 4,
      pets: 0,
      met: [EmployeeId.HumanResources],
      badges: [OfficeBadge.FirstQuestion],
      lastTurnId: "a2",
    };
    expect(stats.met).toEqual(["hr"]);
    expectTypeOf(stats.badges).toEqualTypeOf<readonly OfficeBadge[]>();
  });
});
