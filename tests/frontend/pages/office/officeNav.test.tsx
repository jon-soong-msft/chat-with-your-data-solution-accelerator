/**
 * Vitest checks for office walking routes: grid sizing, routes that
 * end exactly on target and never cross furniture, detours around a
 * desk, reachability of every station, and the straight-line fallback
 * for an enclosed goal.
 */
import { describe, expect, it } from "vitest";
import { Facing, StationId } from "@/models/office";
import type { TilePoint } from "@/models/office";
import { OBSTACLES, PERCH_APPROACH, ROOM, STATIONS } from "@/pages/office/officeLayout";
import {
  createNavGrid,
  findPath,
  isWalkable,
  routeLength,
  walkAlong,
} from "@/pages/office/officeNav";
import type { NavGrid } from "@/pages/office/officeNav";

const grid = createNavGrid(ROOM, OBSTACLES);
const point = (x: number, y: number): TilePoint => ({ x, y, z: 0 });

/** Every sample along the route is walkable, except within the start and goal cells. */
function routeIsClear(navGrid: NavGrid, from: TilePoint, route: readonly TilePoint[]): boolean {
  const goal = route[route.length - 1];
  if (goal === undefined) return true;
  const sameCell = (a: TilePoint, b: TilePoint): boolean =>
    Math.floor(a.x / navGrid.cell) === Math.floor(b.x / navGrid.cell) &&
    Math.floor(a.y / navGrid.cell) === Math.floor(b.y / navGrid.cell);
  let previous = from;
  for (const waypoint of route) {
    const steps = Math.ceil(Math.hypot(waypoint.x - previous.x, waypoint.y - previous.y) / 0.05);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const sample = point(
        previous.x + (waypoint.x - previous.x) * t,
        previous.y + (waypoint.y - previous.y) * t,
      );
      if (sameCell(sample, from) || sameCell(sample, goal)) continue;
      if (!isWalkable(navGrid, sample)) return false;
    }
    previous = waypoint;
  }
  return true;
}

describe("createNavGrid", () => {
  it("covers the room in quarter-tile cells", () => {
    expect(grid.cols).toBe(64);
    expect(grid.rows).toBe(48);
    expect(grid.blocked).toHaveLength(64 * 48);
  });

  it("blocks furniture and the wall margin but not open floor", () => {
    expect(isWalkable(grid, point(4.3, 4.1))).toBe(false);
    expect(isWalkable(grid, point(0.1, 5))).toBe(false);
    expect(isWalkable(grid, point(8, 3))).toBe(true);
  });
});

describe("findPath", () => {
  it("returns just the goal when already in its cell", () => {
    expect(findPath(grid, point(8.01, 3.01), point(8.1, 3.1))).toEqual([point(8.1, 3.1)]);
  });

  it("ends exactly on the goal, at floor level", () => {
    const route = findPath(grid, STATIONS[StationId.AssistantDesk].at, STATIONS[StationId.Laptop].at);
    expect(route[route.length - 1]).toEqual(point(14, 1.74));
    expect(route.every((p) => p.z === 0)).toBe(true);
  });

  it("detours around the assistant's desk instead of walking through it", () => {
    const from = STATIONS[StationId.AssistantDesk].at;
    const to = point(4.3, 5.3);
    const route = findPath(grid, from, to);
    expect(route.length).toBeGreaterThanOrEqual(2);
    expect(routeLength(from, route)).toBeGreaterThan(Math.hypot(to.x - from.x, to.y - from.y));
    expect(routeIsClear(grid, from, route)).toBe(true);
  });

  it("reaches every floor station from the assistant's desk without crossing furniture", () => {
    const from = STATIONS[StationId.AssistantDesk].at;
    const targets: TilePoint[] = [
      ...Object.values(STATIONS)
        .filter((station) => station.at.z === 0)
        .map((station) => station.at),
      ...Object.values(PERCH_APPROACH).filter((p): p is TilePoint => p !== undefined),
    ];
    for (const target of targets) {
      const route = findPath(grid, from, target);
      const last = route[route.length - 1];
      expect(last?.x).toBeCloseTo(target.x);
      expect(last?.y).toBeCloseTo(target.y);
      expect(routeIsClear(grid, from, route)).toBe(true);
    }
  });

  it("keeps routes short by cutting straight across open floor", () => {
    const route = findPath(grid, point(8, 3), point(8, 2.2));
    expect(route).toEqual([point(8, 2.2)]);
  });

  it("falls back to a straight line when the goal is enclosed", () => {
    const ring = createNavGrid(
      { width: 4, depth: 4, wallHeight: 1 },
      [
        { x0: 1.2, y0: 1.2, x1: 2.8, y1: 1.5 },
        { x0: 1.2, y0: 2.5, x1: 2.8, y1: 2.8 },
        { x0: 1.2, y0: 1.2, x1: 1.5, y1: 2.8 },
        { x0: 2.5, y0: 1.2, x1: 2.8, y1: 2.8 },
      ],
      { cell: 0.25, padding: 0, wallMargin: 0 },
    );
    expect(findPath(ring, point(0.5, 0.5), point(2, 2))).toEqual([point(2, 2)]);
  });
});

describe("routeLength", () => {
  it("sums the straight segments from the start", () => {
    expect(routeLength(point(0, 0), [point(3, 4), point(3, 0)])).toBe(9);
    expect(routeLength(point(1, 1), [])).toBe(0);
  });
});

describe("walkAlong", () => {
  const route = [point(3, 0), point(3, 4)];

  it("moves part of the way along a segment, facing the way it walks", () => {
    const progress = walkAlong(point(0, 0), Facing.FrontLeft, route, 1.5);
    expect(progress.at).toEqual(point(1.5, 0));
    expect(progress.facing).toBe(Facing.FrontRight);
    expect(progress.route).toEqual(route);
    expect(progress.leftover).toBe(0);
  });

  it("turns the corner and keeps going", () => {
    const progress = walkAlong(point(0, 0), Facing.FrontLeft, route, 5);
    expect(progress.at).toEqual(point(3, 2));
    expect(progress.facing).toBe(Facing.FrontLeft);
    expect(progress.route).toEqual([point(3, 4)]);
  });

  it("stops at the end and reports the distance left over", () => {
    const progress = walkAlong(point(0, 0), Facing.FrontLeft, route, 10);
    expect(progress.at).toEqual(point(3, 4));
    expect(progress.route).toEqual([]);
    expect(progress.leftover).toBeCloseTo(3);
  });

  it("stays put when there is nowhere to go", () => {
    const progress = walkAlong(point(1, 1), Facing.BackRight, [], 2);
    expect(progress).toEqual({ at: point(1, 1), facing: Facing.BackRight, route: [], leftover: 2 });
  });
});
