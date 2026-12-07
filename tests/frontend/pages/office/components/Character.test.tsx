/**
 * Vitest checks for `Character`: placement on the isometric floor,
 * pose/facing/seating attributes, mirroring for left-facing views (the
 * cat is drawn facing the other way), the held prop only in carrying
 * poses, and keyboard plus pointer activation.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CharacterPose, EmployeeId, Facing, HeldProp, OFFICE_CAT_ID } from "@/models/office";
import type { ActorState } from "@/models/office";
import { Character } from "@/pages/office/components/Character";
import { toScreen } from "@/pages/office/iso";
import { actorLabel, rosterEntry } from "@/pages/office/officeRoster";
import type { EmployeeLook } from "@/pages/office/officeRoster";

const ASSISTANT = rosterEntry(EmployeeId.Assistant);
/** The assistant's look carrying a tablet, whatever the persona hands it. */
const LOOK: EmployeeLook = { ...ASSISTANT.look, heldProp: HeldProp.Tablet };
const ASSISTANT_LABEL = actorLabel(EmployeeId.Assistant, false);
const CAT_LABEL = actorLabel(OFFICE_CAT_ID, false);

function actor(overrides: Partial<ActorState> = {}): ActorState {
  return {
    id: EmployeeId.Assistant,
    at: { x: 4, y: 3, z: 0 },
    facing: Facing.FrontRight,
    pose: CharacterPose.Idle,
    seated: false,
    ...overrides,
  };
}

function renderCharacter(state: ActorState, cat = false, onActivate = vi.fn()) {
  const utils = render(
    <svg>
      <Character
        actor={state}
        label={cat ? CAT_LABEL : ASSISTANT_LABEL}
        look={cat ? null : LOOK}
        tag={ASSISTANT.name.toUpperCase()}
        bookColor="#2e3c6e"
        beckon={false}
        onActivate={onActivate}
      />
    </svg>,
  );
  const button = screen.getByRole("button", { name: cat ? CAT_LABEL : ASSISTANT_LABEL });
  const flip = button.firstElementChild;
  return { ...utils, button, flip, onActivate };
}

describe("Character", () => {
  it("stands at the projected tile position and exposes its state", () => {
    const state = actor({ at: { x: 6, y: 2, z: 1 }, facing: Facing.BackRight, pose: CharacterPose.Climb });
    const { button } = renderCharacter(state);
    const feet = toScreen(state.at);
    expect(button).toHaveAttribute("transform", `translate(${feet.x.toFixed(2)} ${feet.y.toFixed(2)})`);
    expect(button).toHaveAttribute("data-actor", EmployeeId.Assistant);
    expect(button).toHaveAttribute("data-pose", CharacterPose.Climb);
    expect(button).toHaveAttribute("data-facing", Facing.BackRight);
    expect(button).toHaveAttribute("data-back", "true");
    expect(button).toHaveAttribute("data-seated", "false");
    expect(button).toHaveAttribute("tabindex", "0");
  });

  it("mirrors robots facing left but not right", () => {
    expect(renderCharacter(actor({ facing: Facing.FrontLeft })).flip).toHaveAttribute("transform", "scale(-1 1)");
  });

  it("does not mirror a robot facing right", () => {
    expect(renderCharacter(actor({ facing: Facing.FrontRight })).flip).not.toHaveAttribute("transform");
  });

  it("mirrors the cat the other way because it is drawn facing left", () => {
    const cat = actor({ id: OFFICE_CAT_ID, facing: Facing.FrontRight, pose: CharacterPose.Nap });
    expect(renderCharacter(cat, true).flip).toHaveAttribute("transform", "scale(-1 1)");
  });

  it("shows the held prop only while idle, seated or walking", () => {
    expect(renderCharacter(actor({ pose: CharacterPose.Sit, seated: true })).button).toHaveAttribute(
      "data-hold",
      HeldProp.Tablet,
    );
  });

  it("puts the held prop away while writing", () => {
    expect(renderCharacter(actor({ pose: CharacterPose.Write, seated: true })).button).not.toHaveAttribute("data-hold");
  });

  it("activates on click, Enter and Space but not other keys", () => {
    const { button, onActivate } = renderCharacter(actor());
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.keyDown(button, { key: " " });
    fireEvent.keyDown(button, { key: "a" });
    expect(onActivate).toHaveBeenCalledTimes(3);
    expect(onActivate).toHaveBeenCalledWith(EmployeeId.Assistant);
  });
});
