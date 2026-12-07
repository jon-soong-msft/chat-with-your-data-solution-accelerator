/**
 * Vitest checks for the overlay anchors: the viewBox around the room,
 * head points (seated characters and the cat sit lower), shelf note
 * anchors and the SVG-to-frame percentage conversion.
 */
import { describe, expect, it } from "vitest";
import { CharacterPose, EmployeeId, Facing, OFFICE_CAT_ID, ShelfId } from "@/models/office";
import type { ActorState } from "@/models/office";
import { roomViewBox, toScreen } from "@/pages/office/iso";
import {
  CAT_HEAD_HEIGHT,
  OFFICE_VIEW_BOX,
  ROBOT_HEAD_HEIGHT,
  SEATED_HEAD_DROP,
  framePosition,
  headAnchor,
  shelfNoteAnchor,
  tileFramePosition,
} from "@/pages/office/officeAnchors";
import { ROOM, SHELVES } from "@/pages/office/officeLayout";

const standing: ActorState = {
  id: EmployeeId.Assistant,
  at: { x: 4, y: 3, z: 0 },
  facing: Facing.FrontLeft,
  pose: CharacterPose.Idle,
  seated: false,
};

describe("OFFICE_VIEW_BOX", () => {
  it("frames the whole room with a 40-unit margin", () => {
    expect(OFFICE_VIEW_BOX).toEqual({ x: -424, y: -176, width: 976, height: 664 });
    expect(OFFICE_VIEW_BOX).toEqual(roomViewBox(ROOM.width, ROOM.depth, ROOM.wallHeight, 40));
  });
});

describe("headAnchor", () => {
  it("sits a robot's head above its feet", () => {
    const feet = toScreen(standing.at);
    expect(headAnchor(standing)).toEqual({ x: feet.x, y: feet.y - ROBOT_HEAD_HEIGHT });
  });

  it("drops the head of a seated character", () => {
    const feet = toScreen(standing.at);
    expect(headAnchor({ ...standing, seated: true }).y).toBe(feet.y - ROBOT_HEAD_HEIGHT + SEATED_HEAD_DROP);
  });

  it("uses the cat's shorter height", () => {
    const feet = toScreen(standing.at);
    expect(headAnchor({ ...standing, id: OFFICE_CAT_ID }).y).toBe(feet.y - CAT_HEAD_HEIGHT);
  });
});

describe("shelfNoteAnchor", () => {
  it("pins notes above the middle of the shelf crown", () => {
    expect(shelfNoteAnchor(ShelfId.B)).toEqual({ x: SHELVES[ShelfId.B].x0 + 1, y: 0.7, z: 2.75 });
  });
});

describe("framePosition", () => {
  it("maps the viewBox corners to 0% and 100%", () => {
    const box = { x: -100, y: -50, width: 400, height: 200 };
    expect(framePosition({ x: -100, y: -50 }, box)).toEqual({ x: 0, y: 0 });
    expect(framePosition({ x: 300, y: 150 }, box)).toEqual({ x: 100, y: 100 });
    expect(framePosition({ x: 100, y: 50 }, box)).toEqual({ x: 50, y: 50 });
  });

  it("converts tile points through the projection", () => {
    const point = { x: 2, y: 5, z: 1 };
    expect(tileFramePosition(point)).toEqual(framePosition(toScreen(point)));
  });
});
