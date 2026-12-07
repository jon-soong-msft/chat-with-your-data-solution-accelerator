/**
 * Vitest checks for the office isometric geometry: projection, polygon
 * and box-face formatting, colour shading, cylinders, plane transforms,
 * the movement-to-facing rule, depth ordering, the room viewBox and how
 * much sign lettering shrinks to fit its sign.
 */
import { describe, expect, it } from "vitest";
import { Facing } from "@/models/office";
import {
  HEIGHT_UNIT,
  boxColors,
  boxFaces,
  cylinderShape,
  depthKey,
  facingForStep,
  floorTransform,
  isBackFacing,
  isLeftFacing,
  polygonPoints,
  roomViewBox,
  shadeColor,
  signScale,
  sortByDepth,
  star8Points,
  tile,
  toScreen,
  viewBoxAttr,
  wallXTransform,
  wallYTransform,
} from "@/pages/office/iso";

describe("signScale", () => {
  it("keeps lettering that fits at full size", () => {
    expect(signScale("HR", 7, 70)).toBe(1);
  });

  it("shrinks lettering that would overflow, in proportion to its length", () => {
    const short = signScale("x".repeat(20), 7, 50);
    const long = signScale("x".repeat(40), 7, 50);
    expect(short).toBeLessThan(1);
    expect(long).toBeCloseTo(short / 2);
  });

  it("counts letter spacing toward the width", () => {
    expect(signScale("ABCDEFGHIJ", 7, 60)).toBe(1);
    expect(signScale("ABCDEFGHIJ", 7, 60, 2)).toBeLessThan(1);
  });

  it("allows more room for capitals than for lower-case letters", () => {
    expect(signScale("abcdefghij", 7, 45)).toBe(1);
    expect(signScale("ABCDEFGHIJ", 7, 45)).toBeLessThan(1);
  });

  it("gives letters of wide scripts a full em", () => {
    expect(signScale("abc", 10, 25)).toBe(1);
    expect(signScale("知识库", 10, 25)).toBeLessThan(1);
  });
});

describe("toScreen", () => {
  it("projects the origin to the origin", () => {
    expect(toScreen(tile(0, 0))).toEqual({ x: 0, y: 0 });
  });

  it("moves right-down along +x and left-down along +y", () => {
    expect(toScreen(tile(1, 0))).toEqual({ x: 32, y: 16 });
    expect(toScreen(tile(0, 1))).toEqual({ x: -32, y: 16 });
  });

  it("lifts points by one height unit per z", () => {
    expect(toScreen(tile(2, 2, 1))).toEqual({ x: 0, y: 64 - HEIGHT_UNIT });
  });
});

describe("polygon helpers", () => {
  it("formats polygon points to two decimals", () => {
    expect(polygonPoints([tile(0, 0), tile(1, 0), tile(1, 1)])).toBe(
      "0.00,0.00 32.00,16.00 0.00,32.00",
    );
  });

  it("returns the top, left (+y) and right (+x) faces of a box", () => {
    const faces = boxFaces({ x: 0, y: 0, z: 0, width: 1, depth: 1, height: 1 });
    expect(faces.top).toBe("0.00,-40.00 32.00,-24.00 0.00,-8.00 -32.00,-24.00");
    expect(faces.left).toBe("-32.00,16.00 0.00,32.00 0.00,-8.00 -32.00,-24.00");
    expect(faces.right).toBe("32.00,16.00 0.00,32.00 0.00,-8.00 32.00,-24.00");
  });
});

describe("shadeColor", () => {
  it("lightens toward white and darkens toward black", () => {
    expect(shadeColor("#000000", 0.5)).toBe("#808080");
    expect(shadeColor("#ffffff", -0.5)).toBe("#808080");
    expect(shadeColor("#3e7bd6", 0)).toBe("#3e7bd6");
  });

  it("clamps to white or black at the extremes", () => {
    expect(shadeColor("#123456", 1)).toBe("#ffffff");
    expect(shadeColor("#123456", -1)).toBe("#000000");
  });

  it("returns non-hex input unchanged", () => {
    expect(shadeColor("teal", 0.3)).toBe("teal");
    expect(shadeColor("#fff", 0.3)).toBe("#fff");
  });

  it("derives lit, base and shaded face colours", () => {
    expect(boxColors("#808080")).toEqual({
      top: shadeColor("#808080", 0.2),
      left: "#808080",
      right: shadeColor("#808080", -0.2),
    });
  });
});

describe("cylinderShape", () => {
  it("uses a 2:1 ellipse and rises by the height", () => {
    const shape = cylinderShape(tile(0, 0), 1, 1);
    expect(shape.top.cx).toBe(0);
    expect(shape.top.cy).toBe(-40);
    expect(shape.top.rx).toBeCloseTo(45.2548, 3);
    expect(shape.top.ry).toBeCloseTo(22.6274, 3);
    expect(shape.side.startsWith("M-45.25,-40.00 L-45.25,0.00 A45.25,22.63")).toBe(true);
  });
});

describe("plane transforms", () => {
  it("skews wall and floor artwork onto the right planes", () => {
    expect(wallYTransform(tile(1, 0, 1))).toBe("matrix(1 0.5 0 1 32.00 -24.00)");
    expect(wallXTransform(tile(0, 1, 1))).toBe("matrix(1 -0.5 0 1 -32.00 -24.00)");
    expect(floorTransform(tile(0, 0, 0))).toBe("matrix(1 0.5 -1 0.5 0.00 0.00)");
  });
});

describe("facingForStep", () => {
  it("faces front when moving toward the viewer", () => {
    expect(facingForStep(1, 0)).toBe(Facing.FrontRight);
    expect(facingForStep(0, 1)).toBe(Facing.FrontLeft);
  });

  it("faces back when moving away from the viewer", () => {
    expect(facingForStep(0, -1)).toBe(Facing.BackRight);
    expect(facingForStep(-1, 0)).toBe(Facing.BackLeft);
  });

  it("treats a move level with the screen as front-facing", () => {
    expect(facingForStep(1, -1)).toBe(Facing.FrontRight);
    expect(facingForStep(-1, 1)).toBe(Facing.FrontLeft);
  });

  it("classifies back and left facings", () => {
    expect(isBackFacing(Facing.BackLeft)).toBe(true);
    expect(isBackFacing(Facing.FrontRight)).toBe(false);
    expect(isLeftFacing(Facing.FrontLeft)).toBe(true);
    expect(isLeftFacing(Facing.BackRight)).toBe(false);
  });
});

describe("star8Points", () => {
  it("alternates 8 outer tips and 8 inner corners, starting at the top", () => {
    const points = star8Points(10, 20, 5).split(" ");
    expect(points).toHaveLength(16);
    expect(points[0]).toBe("10.00,15.00");
    const [x, y] = (points[1] ?? "").split(",").map(Number);
    expect(Math.hypot((x ?? 0) - 10, (y ?? 0) - 20)).toBeCloseTo(5 * 0.62, 1);
  });
});

describe("depth ordering", () => {
  it("draws points closer to the viewer later", () => {
    expect(depthKey(tile(1, 1))).toBeLessThan(depthKey(tile(2, 1)));
  });

  it("nudges raised points forward so they draw over their support", () => {
    expect(depthKey(tile(6, 1, 1))).toBeCloseTo(7.45);
    expect(depthKey(tile(6, 1, 0.1))).toBe(7);
  });

  it("sorts back to front and keeps ties in input order", () => {
    const sorted = sortByDepth([
      { id: "c", depth: 3 },
      { id: "a1", depth: 1 },
      { id: "b", depth: 2 },
      { id: "a2", depth: 1 },
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["a1", "a2", "b", "c"]);
  });
});

describe("roomViewBox", () => {
  it("frames the floor and walls of a room plus the margin", () => {
    const box = roomViewBox(16, 12, 3.4, 30);
    expect(box.x).toBeCloseTo(-414);
    expect(box.y).toBeCloseTo(-166);
    expect(box.width).toBeCloseTo(956);
    expect(box.height).toBeCloseTo(644);
    expect(viewBoxAttr({ x: -414, y: -166, width: 956, height: 644 })).toBe("-414 -166 956 644");
  });
});
