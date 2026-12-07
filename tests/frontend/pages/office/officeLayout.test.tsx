/**
 * Vitest checks for the office floor plan: every station is defined,
 * inside the room and (for floor stations) standing on walkable floor;
 * shelves, perch approaches, wander spots and obstacles are consistent;
 * shelf lettering and pod desk signs come from the persona.
 */
import { describe, expect, it } from "vitest";
import { EmployeeId, ShelfId, StationId } from "@/models/office";
import { createNavGrid, isWalkable } from "@/pages/office/officeNav";
import {
  CAT_WANDER_SPOTS,
  OBSTACLES,
  PERCH_APPROACH,
  PODS,
  POD_DEPTH,
  POD_WIDTH,
  ROOM,
  SHELF_ORDER,
  SHELVES,
  STATIONS,
} from "@/pages/office/officeLayout";
import { rosterEntry } from "@/pages/office/officeRoster";
import { PERSONA } from "@/persona/persona";

const grid = createNavGrid(ROOM, OBSTACLES);

describe("STATIONS", () => {
  it("defines every station under its own id", () => {
    for (const id of Object.values(StationId)) {
      expect(STATIONS[id].id).toBe(id);
    }
  });

  it("keeps every station inside the room", () => {
    for (const station of Object.values(STATIONS)) {
      expect(station.at.x).toBeGreaterThan(0);
      expect(station.at.x).toBeLessThan(ROOM.width);
      expect(station.at.y).toBeGreaterThan(0);
      expect(station.at.y).toBeLessThan(ROOM.depth);
      expect(station.at.z).toBeGreaterThanOrEqual(0);
    }
  });

  it("puts every floor station on walkable floor", () => {
    const blocked = Object.values(STATIONS)
      .filter((station) => station.at.z === 0 && !isWalkable(grid, station.at))
      .map((station) => station.id);
    expect(blocked).toEqual([]);
  });

  it("gives every raised station a walkable floor approach", () => {
    const raised = Object.values(STATIONS).filter((station) => station.at.z > 0);
    expect(raised.map((station) => station.id).sort()).toEqual(
      [StationId.CatLaptop, StationId.CatSofa].sort(),
    );
    for (const station of raised) {
      const approach = PERCH_APPROACH[station.id];
      expect(approach).toBeDefined();
      if (approach !== undefined) expect(isWalkable(grid, approach)).toBe(true);
    }
  });

  it("seats people at desks and stands them elsewhere", () => {
    expect(STATIONS[StationId.AssistantDesk].seated).toBe(true);
    expect(STATIONS[StationId.HrDesk].seated).toBe(true);
    expect(STATIONS[StationId.Reception].seated).toBe(false);
    expect(STATIONS[StationId.ShelfC].seated).toBe(false);
  });
});

describe("SHELVES", () => {
  it("visits shelves A, B then C", () => {
    expect(SHELF_ORDER).toEqual([ShelfId.A, ShelfId.B, ShelfId.C]);
  });

  it("keys each shelf by its own id and station", () => {
    for (const id of SHELF_ORDER) {
      expect(SHELVES[id].id).toBe(id);
      expect(STATIONS[SHELVES[id].station]).toBeDefined();
    }
  });

  it("needs the ladder only for shelf C", () => {
    expect(SHELF_ORDER.filter((id) => SHELVES[id].ladder)).toEqual([ShelfId.C]);
  });

  it("letters, labels and colours the shelves from the persona, in visiting order", () => {
    const lettering = SHELF_ORDER.map((id) => {
      const { letter, label, fullName, bookColor } = SHELVES[id];
      return { letter, label, fullName, bookColor };
    });
    expect(lettering).toEqual([...PERSONA.office.shelves]);
  });
});

describe("floor furniture", () => {
  it("defines well-formed footprints inside the room", () => {
    for (const o of OBSTACLES) {
      expect(o.x0).toBeLessThan(o.x1);
      expect(o.y0).toBeLessThan(o.y1);
      expect(o.x0).toBeGreaterThanOrEqual(0);
      expect(o.y0).toBeGreaterThanOrEqual(0);
      expect(o.x1).toBeLessThanOrEqual(ROOM.width);
      expect(o.y1).toBeLessThanOrEqual(ROOM.depth);
    }
  });

  it("lets the cat wander only on walkable floor", () => {
    for (const spot of CAT_WANDER_SPOTS) {
      expect(isWalkable(grid, spot)).toBe(true);
    }
  });
});

describe("PODS", () => {
  it("gives each desk-based colleague one pod, seated just behind it", () => {
    expect(PODS.map((pod) => pod.employee).sort()).toEqual(
      [EmployeeId.Operations, EmployeeId.ComplianceRisk, EmployeeId.ContractLegal, EmployeeId.HumanResources].sort(),
    );
    for (const pod of PODS) {
      const seat = STATIONS[rosterEntry(pod.employee).home];
      expect(seat.seated).toBe(true);
      expect(seat.at.x).toBeGreaterThan(pod.x0);
      expect(seat.at.x).toBeLessThan(pod.x0 + POD_WIDTH);
      expect(seat.at.y).toBeLessThan(pod.y0);
      expect(pod.y0 - seat.at.y).toBeLessThan(POD_DEPTH);
    }
  });

  it("blocks walking through every pod desk", () => {
    for (const pod of PODS) {
      expect(isWalkable(grid, { x: pod.x0 + POD_WIDTH / 2, y: pod.y0 + POD_DEPTH / 2, z: 0 })).toBe(false);
    }
  });

  it("signs each pod with the colleague's desk label in their vest colour", () => {
    const desks = [EmployeeId.HumanResources, EmployeeId.Operations, EmployeeId.ContractLegal, EmployeeId.ComplianceRisk];
    expect(PODS.map((pod) => [pod.employee, pod.label, pod.color])).toEqual(
      desks.map((id) => [id, PERSONA.office.colleagues[id].deskLabel, PERSONA.office.colleagues[id].look.vest]),
    );
  });
});
