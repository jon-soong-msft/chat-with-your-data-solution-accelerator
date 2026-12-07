/**
 * Walking routes across the office floor: a fine walkability grid built
 * from furniture footprints (padded so characters keep clear of edges),
 * an 8-way A* search that never cuts a blocked corner, line-of-sight
 * shortening that turns the cell path into a few straight segments, and
 * stepping a walker a given distance along a route.
 */
import type { Facing, TilePoint } from "@/models/office";
import { facingForStep } from "./iso";
import type { Footprint, RoomSize } from "./officeLayout";

export interface NavGrid {
  /** Cell size in tiles. */
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  /** 1 for a blocked cell, row-major. */
  readonly blocked: Uint8Array;
}

export interface NavGridOptions {
  readonly cell: number;
  /** Clearance kept around every footprint, in tiles. */
  readonly padding: number;
  /** Clearance kept from the room edges, in tiles. */
  readonly wallMargin: number;
}

export const DEFAULT_NAV_OPTIONS: NavGridOptions = { cell: 0.25, padding: 0.12, wallMargin: 0.3 };

const DIAGONAL_COST = Math.SQRT2;

type Cell = readonly [number, number];

export function createNavGrid(
  room: RoomSize,
  obstacles: readonly Footprint[],
  options: NavGridOptions = DEFAULT_NAV_OPTIONS,
): NavGrid {
  const { cell, padding, wallMargin } = options;
  const cols = Math.round(room.width / cell);
  const rows = Math.round(room.depth / cell);
  const blocked = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = (col + 0.5) * cell;
      const y = (row + 0.5) * cell;
      const nearWall =
        x < wallMargin || y < wallMargin || x > room.width - wallMargin || y > room.depth - wallMargin;
      const inFurniture = obstacles.some(
        (o) => x > o.x0 - padding && x < o.x1 + padding && y > o.y0 - padding && y < o.y1 + padding,
      );
      blocked[row * cols + col] = nearWall || inFurniture ? 1 : 0;
    }
  }
  return { cell, cols, rows, blocked };
}

function cellOf(grid: NavGrid, x: number, y: number): Cell {
  const col = Math.max(0, Math.min(grid.cols - 1, Math.floor(x / grid.cell)));
  const row = Math.max(0, Math.min(grid.rows - 1, Math.floor(y / grid.cell)));
  return [col, row];
}

/** True when a point's cell can be walked on. */
export function isWalkable(grid: NavGrid, point: TilePoint): boolean {
  const [col, row] = cellOf(grid, point.x, point.y);
  return grid.blocked[row * grid.cols + col] === 0;
}

/**
 * Walkable-cell test that always admits the start and goal cells, so a
 * character standing right next to furniture (or a goal tucked against
 * it) can still leave or arrive.
 */
function makeFree(grid: NavGrid, start: Cell, goal: Cell): (col: number, row: number) => boolean {
  return (col, row) => {
    if (col < 0 || row < 0 || col >= grid.cols || row >= grid.rows) return false;
    if ((col === start[0] && row === start[1]) || (col === goal[0] && row === goal[1])) return true;
    return grid.blocked[row * grid.cols + col] === 0;
  };
}

/** Minimal binary min-heap of [priority, value] pairs. */
class MinHeap {
  private readonly items: [number, number][] = [];

  get size(): number {
    return this.items.length;
  }

  push(priority: number, value: number): void {
    this.items.push([priority, value]);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.priority(parent) <= this.priority(i)) break;
      this.swap(parent, i);
      i = parent;
    }
  }

  pop(): number | undefined {
    const top = this.items[0];
    const last = this.items.pop();
    if (top === undefined || last === undefined) return undefined;
    if (this.items.length > 0) {
      this.items[0] = last;
      this.siftDown(0);
    }
    return top[1];
  }

  private siftDown(start: number): void {
    let i = start;
    for (;;) {
      const left = 2 * i + 1;
      const right = left + 1;
      let smallest = i;
      if (left < this.items.length && this.priority(left) < this.priority(smallest)) smallest = left;
      if (right < this.items.length && this.priority(right) < this.priority(smallest)) smallest = right;
      if (smallest === i) return;
      this.swap(i, smallest);
      i = smallest;
    }
  }

  private priority(index: number): number {
    return this.items[index]?.[0] ?? Infinity;
  }

  private swap(a: number, b: number): void {
    const first = this.items[a];
    const second = this.items[b];
    if (first === undefined || second === undefined) return;
    this.items[a] = second;
    this.items[b] = first;
  }
}

/**
 * True when the straight segment a -> b crosses only free cells. Walks
 * every grid cell the segment touches (Amanatides-Woo traversal); a
 * segment passing exactly through a cell corner touches both
 * neighbouring cells, so it can never slip between two blocked cells.
 */
function lineOfSight(
  grid: NavGrid,
  free: (col: number, row: number) => boolean,
  a: TilePoint,
  b: TilePoint,
): boolean {
  let [col, row] = cellOf(grid, a.x, a.y);
  const [endCol, endRow] = cellOf(grid, b.x, b.y);
  if (!free(col, row)) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const stepCol = Math.sign(dx);
  const stepRow = Math.sign(dy);
  const deltaX = stepCol === 0 ? Infinity : grid.cell / Math.abs(dx);
  const deltaY = stepRow === 0 ? Infinity : grid.cell / Math.abs(dy);
  let nextX =
    stepCol > 0 ? ((col + 1) * grid.cell - a.x) / dx : stepCol < 0 ? (col * grid.cell - a.x) / dx : Infinity;
  let nextY =
    stepRow > 0 ? ((row + 1) * grid.cell - a.y) / dy : stepRow < 0 ? (row * grid.cell - a.y) / dy : Infinity;
  const maxSteps = grid.cols + grid.rows + 2;
  for (let i = 0; i < maxSteps && (col !== endCol || row !== endRow); i++) {
    if (Math.abs(nextX - nextY) < 1e-9) {
      if (!free(col + stepCol, row) || !free(col, row + stepRow)) return false;
      col += stepCol;
      row += stepRow;
      nextX += deltaX;
      nextY += deltaY;
    } else if (nextX < nextY) {
      col += stepCol;
      nextX += deltaX;
    } else {
      row += stepRow;
      nextY += deltaY;
    }
    if (!free(col, row)) return false;
  }
  return true;
}

/**
 * Waypoints from `from` to `to` on the floor (z = 0), excluding the
 * start and ending exactly at `to`. An unreachable goal falls back to a
 * single straight segment so a character never freezes.
 */
export function findPath(grid: NavGrid, from: TilePoint, to: TilePoint): TilePoint[] {
  const goalPoint: TilePoint = { x: to.x, y: to.y, z: 0 };
  const start = cellOf(grid, from.x, from.y);
  const goal = cellOf(grid, to.x, to.y);
  const cols = grid.cols;
  const startIdx = start[1] * cols + start[0];
  const goalIdx = goal[1] * cols + goal[0];
  if (startIdx === goalIdx) return [goalPoint];

  const free = makeFree(grid, start, goal);
  const total = cols * grid.rows;
  const cost = new Float64Array(total).fill(Infinity);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const heuristic = (col: number, row: number): number => {
    const dx = Math.abs(col - goal[0]);
    const dy = Math.abs(row - goal[1]);
    return Math.max(dx, dy) + (DIAGONAL_COST - 1) * Math.min(dx, dy);
  };

  const open = new MinHeap();
  cost[startIdx] = 0;
  open.push(heuristic(start[0], start[1]), startIdx);
  while (open.size > 0) {
    const current = open.pop();
    if (current === undefined || current === goalIdx) break;
    if (closed[current] === 1) continue;
    closed[current] = 1;
    const col = current % cols;
    const row = Math.floor(current / cols);
    const base = cost[current] ?? Infinity;
    for (let dRow = -1; dRow <= 1; dRow++) {
      for (let dCol = -1; dCol <= 1; dCol++) {
        if (dCol === 0 && dRow === 0) continue;
        const nCol = col + dCol;
        const nRow = row + dRow;
        if (!free(nCol, nRow)) continue;
        const diagonal = dCol !== 0 && dRow !== 0;
        if (diagonal && (!free(col + dCol, row) || !free(col, row + dRow))) continue;
        const next = nRow * cols + nCol;
        if (closed[next] === 1) continue;
        const candidate = base + (diagonal ? DIAGONAL_COST : 1);
        if (candidate < (cost[next] ?? Infinity)) {
          cost[next] = candidate;
          cameFrom[next] = current;
          open.push(candidate + heuristic(nCol, nRow), next);
        }
      }
    }
  }

  if (cameFrom[goalIdx] === -1) return [goalPoint];

  const cells: number[] = [];
  for (let c = goalIdx; c !== startIdx && c !== -1; c = cameFrom[c] ?? -1) cells.push(c);
  cells.reverse();
  const points: TilePoint[] = cells.map((c) => ({
    x: ((c % cols) + 0.5) * grid.cell,
    y: (Math.floor(c / cols) + 0.5) * grid.cell,
    z: 0,
  }));
  points[points.length - 1] = goalPoint;

  const route: TilePoint[] = [];
  let anchor: TilePoint = { x: from.x, y: from.y, z: 0 };
  let k = 0;
  while (k < points.length) {
    let far = k;
    for (let m = points.length - 1; m > k; m--) {
      const candidate = points[m];
      if (candidate !== undefined && lineOfSight(grid, free, anchor, candidate)) {
        far = m;
        break;
      }
    }
    const waypoint = points[far];
    if (waypoint === undefined) break;
    route.push(waypoint);
    anchor = waypoint;
    k = far + 1;
  }
  return route;
}

/** Total length of a route starting at `from`, in tiles. */
export function routeLength(from: TilePoint, route: readonly TilePoint[]): number {
  let length = 0;
  let previous = from;
  for (const point of route) {
    length += Math.hypot(point.x - previous.x, point.y - previous.y);
    previous = point;
  }
  return length;
}

/** Where a walker ends up after moving some distance along a route. */
export interface WalkProgress {
  readonly at: TilePoint;
  readonly facing: Facing;
  /** Waypoints still ahead; empty once the route's end is reached. */
  readonly route: readonly TilePoint[];
  /** Distance not needed because the route ended first, in tiles. */
  readonly leftover: number;
}

/**
 * Moves a walker `distance` tiles along `route` (on the floor), turning
 * to face each segment it walks.
 */
export function walkAlong(
  at: TilePoint,
  facing: Facing,
  route: readonly TilePoint[],
  distance: number,
): WalkProgress {
  let position = at;
  let heading = facing;
  let remaining = route;
  let left = distance;
  while (left > 0) {
    const target = remaining[0];
    if (target === undefined) break;
    const dx = target.x - position.x;
    const dy = target.y - position.y;
    const length = Math.hypot(dx, dy);
    if (length > 1e-6) heading = facingForStep(dx, dy);
    if (length <= left) {
      position = { x: target.x, y: target.y, z: 0 };
      left -= length;
      remaining = remaining.slice(1);
    } else {
      position = { x: position.x + (dx / length) * left, y: position.y + (dy / length) * left, z: 0 };
      left = 0;
    }
  }
  return { at: position, facing: heading, route: remaining, leftover: left };
}
