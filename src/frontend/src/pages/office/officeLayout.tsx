/**
 * Floor plan of the office: room size, the library shelves, every
 * station characters walk to, the floor points the cat jumps from to
 * reach raised spots, the colleagues' pod desks, and the furniture
 * footprints that block walking. Coordinates are floor tiles (see
 * `iso.tsx`): x runs along the back-right wall (library, window,
 * research corner) and y along the back-left wall (notice board,
 * pantry). Shelf lettering, book colours and desk signs come from the
 * persona; coordinates here are configuration, not logic.
 */
import { EmployeeId, Facing, ShelfId, StationId } from "@/models/office";
import type { Station, TilePoint } from "@/models/office";
import type { ColleagueId, PersonaShelf } from "@/models/persona";
import { PERSONA } from "@/persona/persona";

export interface RoomSize {
  readonly width: number;
  readonly depth: number;
  readonly wallHeight: number;
}

/** Axis-aligned furniture footprint on the floor, in tiles. */
export interface Footprint {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** A library shelf: the persona's lettering and book colour, placed on the back-right wall. */
export interface ShelfSpec extends PersonaShelf {
  readonly id: ShelfId;
  /** Left edge of the shelf along the back-right wall. */
  readonly x0: number;
  readonly station: StationId;
  /** True when the assistant climbs the ladder to reach it. */
  readonly ladder: boolean;
}

export const ROOM: RoomSize = { width: 16, depth: 12, wallHeight: 3.4 };

export const SHELF_WIDTH = 2;
export const SHELF_DEPTH = 0.7;
export const SHELF_HEIGHT = 2.6;

/** Height the assistant climbs to on the library ladder. */
export const LADDER_TOP_Z = 1;

const [PERSONA_SHELF_A, PERSONA_SHELF_B, PERSONA_SHELF_C] = PERSONA.office.shelves;

export const SHELVES: Readonly<Record<ShelfId, ShelfSpec>> = {
  [ShelfId.A]: { ...PERSONA_SHELF_A, id: ShelfId.A, x0: 0.5, station: StationId.ShelfA, ladder: false },
  [ShelfId.B]: { ...PERSONA_SHELF_B, id: ShelfId.B, x0: 2.8, station: StationId.ShelfB, ladder: false },
  [ShelfId.C]: { ...PERSONA_SHELF_C, id: ShelfId.C, x0: 5.1, station: StationId.ShelfC, ladder: true },
};

/** Shelves in visiting order: first search at A, second at B, later ones at C. */
export const SHELF_ORDER: readonly ShelfId[] = [ShelfId.A, ShelfId.B, ShelfId.C];

function station(
  id: StationId,
  x: number,
  y: number,
  facing: Facing,
  seated = false,
  z = 0,
): Station {
  return { id, at: { x, y, z }, facing, seated };
}

export const STATIONS: Readonly<Record<StationId, Station>> = {
  [StationId.AssistantDesk]: station(StationId.AssistantDesk, 4.3, 3.1, Facing.FrontLeft, true),
  [StationId.ShelfA]: station(StationId.ShelfA, 1.5, 1.38, Facing.BackRight),
  [StationId.ShelfB]: station(StationId.ShelfB, 3.8, 1.38, Facing.BackRight),
  [StationId.ShelfC]: station(StationId.ShelfC, 6.68, 1.42, Facing.BackRight),
  [StationId.Laptop]: station(StationId.Laptop, 14, 1.74, Facing.BackRight),
  [StationId.Cabinet]: station(StationId.Cabinet, 6.4, 4.38, Facing.BackRight),
  [StationId.PantryMachine]: station(StationId.PantryMachine, 1.42, 6.9, Facing.BackLeft),
  [StationId.PantryLeft]: station(StationId.PantryLeft, 1.45, 8.2, Facing.FrontRight),
  [StationId.PantryRight]: station(StationId.PantryRight, 2.3, 7.35, Facing.FrontLeft),
  [StationId.HrDesk]: station(StationId.HrDesk, 10.5, 5.08, Facing.FrontLeft, true),
  [StationId.OpsDesk]: station(StationId.OpsDesk, 13.5, 5.08, Facing.FrontLeft, true),
  [StationId.LegalDesk]: station(StationId.LegalDesk, 10.5, 7.88, Facing.FrontLeft, true),
  [StationId.ComplianceDesk]: station(StationId.ComplianceDesk, 13.5, 7.88, Facing.FrontLeft, true),
  [StationId.Reception]: station(StationId.Reception, 2.9, 9.24, Facing.FrontLeft),
  [StationId.CatSofa]: station(StationId.CatSofa, 12.75, 11.5, Facing.FrontLeft, false, 0.5),
  [StationId.CatLaptop]: station(StationId.CatLaptop, 14.85, 0.66, Facing.FrontLeft, false, 1.01),
};

/** Floor point the cat jumps from to reach a raised station. */
export const PERCH_APPROACH: Readonly<Partial<Record<StationId, TilePoint>>> = {
  [StationId.CatSofa]: { x: 11.72, y: 11.45, z: 0 },
  [StationId.CatLaptop]: { x: 14.85, y: 1.62, z: 0 },
};

/** A colleague's desk in the open-plan pod. */
export interface PodSpec {
  readonly employee: EmployeeId;
  /** Back-left corner of the desk top. */
  readonly x0: number;
  readonly y0: number;
  /** Department sign on the desk front; empty for none. */
  readonly label: string;
  readonly color: string;
}

export const POD_WIDTH = 2.4;
export const POD_DEPTH = 0.8;

/** A pod desk signed with the colleague's desk label and trimmed in their vest colour. */
function pod(employee: ColleagueId, x0: number, y0: number): PodSpec {
  const colleague = PERSONA.office.colleagues[employee];
  return { employee, x0, y0, label: colleague.deskLabel, color: colleague.look.vest };
}

export const PODS: readonly PodSpec[] = [
  pod(EmployeeId.HumanResources, 9.3, 5.6),
  pod(EmployeeId.Operations, 12.3, 5.6),
  pod(EmployeeId.ContractLegal, 9.3, 8.4),
  pod(EmployeeId.ComplianceRisk, 12.3, 8.4),
];

/** Open floor spots the cat wanders between. */
export const CAT_WANDER_SPOTS: readonly TilePoint[] = [
  { x: 8, y: 3, z: 0 },
  { x: 6.6, y: 6.6, z: 0 },
  { x: 2.2, y: 6.2, z: 0 },
  { x: 11.2, y: 10.4, z: 0 },
  { x: 7.6, y: 9.6, z: 0 },
  { x: 5.6, y: 2.2, z: 0 },
];

/** Furniture footprints that block walking (chairs stay walkable). */
export const OBSTACLES: readonly Footprint[] = [
  { x0: 0.35, y0: 0, x1: 7.25, y1: 0.82 }, // library shelves
  { x0: 6.3, y0: 0.7, x1: 7.1, y1: 1.18 }, // ladder foot
  { x0: 7.35, y0: 0.45, x1: 7.95, y1: 1.05 }, // circuit tree plant
  { x0: 12.02, y0: 0.32, x1: 12.62, y1: 0.92 }, // monstera
  { x0: 12.75, y0: 0.1, x1: 15.25, y1: 1.2 }, // research desk
  { x0: 2.95, y0: 3.55, x1: 5.65, y1: 4.65 }, // the assistant's desk
  { x0: 6.05, y0: 3.15, x1: 6.75, y1: 3.85 }, // filing cabinet
  { x0: 2.55, y0: 4.25, x1: 2.95, y1: 4.65 }, // waste bin
  { x0: 9.25, y0: 5.55, x1: 11.75, y1: 6.45 }, // HR desk
  { x0: 12.25, y0: 5.55, x1: 14.75, y1: 6.45 }, // Operations desk
  { x0: 9.25, y0: 8.35, x1: 11.75, y1: 9.25 }, // Contract / Legal desk
  { x0: 12.25, y0: 8.35, x1: 14.75, y1: 9.25 }, // Compliance & Risk desk
  { x0: 0, y0: 6.35, x1: 0.95, y1: 8.85 }, // pantry counter
  { x0: 0.05, y0: 8.9, x1: 0.8, y1: 9.6 }, // water cooler
  { x0: 1.35, y0: 9.75, x1: 4.45, y1: 10.55 }, // reception counter
  { x0: 4.35, y0: 8.55, x1: 5.05, y1: 10.55 }, // reception return
  { x0: 11.95, y0: 10.9, x1: 15.25, y1: 11.95 }, // sofa
  { x0: 15.2, y0: 11.2, x1: 15.75, y1: 11.75 }, // side table
  { x0: 0.3, y0: 11.2, x1: 0.9, y1: 11.8 }, // corner plant
];
