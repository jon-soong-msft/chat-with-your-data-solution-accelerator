/**
 * Vitest checks for the isometric SVG primitives: box faces and shading,
 * outline control, cylinders, tile polygons, the three plane transforms,
 * the eight-point star and sign lettering that shrinks to fit.
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { IsoBox, IsoCylinder, IsoPolygon, PlaneX, PlaneY, PlaneZ, SignText, Star8 } from "@/pages/office/components/IsoShapes";
import {
  boxFaces,
  cylinderShape,
  floorTransform,
  polygonPoints,
  shadeColor,
  signScale,
  star8Points,
  wallXTransform,
  wallYTransform,
} from "@/pages/office/iso";

function inSvg(node: React.ReactNode) {
  return render(<svg>{node}</svg>).container;
}

describe("IsoBox", () => {
  it("draws left, right and top faces with default shading", () => {
    const container = inSvg(<IsoBox x={1} y={2} width={2} depth={1} height={0.5} color="#808080" />);
    const faces = Array.from(container.querySelectorAll("polygon"));
    const expected = boxFaces({ x: 1, y: 2, z: 0, width: 2, depth: 1, height: 0.5 });
    expect(faces.map((f) => f.getAttribute("points"))).toEqual([expected.left, expected.right, expected.top]);
    expect(faces.map((f) => f.getAttribute("fill"))).toEqual([
      "#808080",
      shadeColor("#808080", -0.2),
      shadeColor("#808080", 0.2),
    ]);
    expect(faces[0]).toHaveAttribute("stroke", shadeColor("#808080", -0.4));
  });

  it("uses explicit face colours and can drop the outline", () => {
    const container = inSvg(
      <IsoBox x={0} y={0} width={1} depth={1} height={1} top="#111111" left="#222222" right="#333333" stroke={null} />,
    );
    const faces = Array.from(container.querySelectorAll("polygon"));
    expect(faces.map((f) => f.getAttribute("fill"))).toEqual(["#222222", "#333333", "#111111"]);
    expect(faces[0]).toHaveAttribute("stroke", "none");
  });
});

describe("IsoCylinder", () => {
  it("draws the side path and the top ellipse", () => {
    const container = inSvg(<IsoCylinder x={2} y={3} z={0.5} radius={0.2} height={0.4} color="#ffffff" top="#c98e5a" />);
    const shape = cylinderShape({ x: 2, y: 3, z: 0.5 }, 0.2, 0.4);
    expect(container.querySelector("path")).toHaveAttribute("d", shape.side);
    const ellipse = container.querySelector("ellipse");
    expect(ellipse).toHaveAttribute("fill", "#c98e5a");
    expect(Number(ellipse?.getAttribute("cy"))).toBeCloseTo(shape.top.cy);
  });
});

describe("IsoPolygon and planes", () => {
  it("projects polygon corners and passes other attributes through", () => {
    const corners = [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 1, y: 1, z: 0 },
    ];
    const container = inSvg(<IsoPolygon corners={corners} fill="#abcdef" />);
    const polygon = container.querySelector("polygon");
    expect(polygon).toHaveAttribute("points", polygonPoints(corners));
    expect(polygon).toHaveAttribute("fill", "#abcdef");
  });

  it("applies the wall and floor transforms", () => {
    const container = inSvg(
      <>
        <PlaneY x={1} y={0} z={2}>
          <rect data-plane="y" />
        </PlaneY>
        <PlaneX x={0} y={3} z={2}>
          <rect data-plane="x" />
        </PlaneX>
        <PlaneZ x={4} y={5} z={0}>
          <rect data-plane="z" />
        </PlaneZ>
      </>,
    );
    const parent = (plane: string) => container.querySelector(`[data-plane="${plane}"]`)?.parentElement;
    expect(parent("y")).toHaveAttribute("transform", wallYTransform({ x: 1, y: 0, z: 2 }));
    expect(parent("x")).toHaveAttribute("transform", wallXTransform({ x: 0, y: 3, z: 2 }));
    expect(parent("z")).toHaveAttribute("transform", floorTransform({ x: 4, y: 5, z: 0 }));
  });
});

describe("Star8", () => {
  it("draws the eight-point star", () => {
    const container = inSvg(<Star8 cx={5} cy={5} radius={3} fill="#d9ae45" opacity={0.9} />);
    const star = container.querySelector("polygon");
    expect(star).toHaveAttribute("points", star8Points(5, 5, 3));
    expect(star).toHaveAttribute("opacity", "0.9");
  });
});

describe("SignText", () => {
  it("draws lettering that fits at its full size and spacing", () => {
    const container = inSvg(<SignText x={4} y={8} className="sign" text="HR" fontSize={7} letterSpacing={1} maxWidth={70} />);
    const text = container.querySelector("text");
    expect(text).toHaveTextContent("HR");
    expect(text).toHaveAttribute("font-size", "7");
    expect(text).toHaveAttribute("letter-spacing", "1");
    expect(text).toHaveAttribute("x", "4");
    expect(text).toHaveAttribute("class", "sign");
  });

  it("shrinks long lettering, size and spacing alike, to fit its sign", () => {
    const name = "A much longer office name than the sign can hold";
    const container = inSvg(<SignText text={name} fontSize={7} letterSpacing={1} maxWidth={40} />);
    const text = container.querySelector("text");
    const scale = signScale(name, 7, 40, 1);
    expect(scale).toBeLessThan(1);
    expect(text).toHaveTextContent(name);
    expect(Number(text?.getAttribute("font-size"))).toBeCloseTo(7 * scale, 1);
    expect(Number(text?.getAttribute("letter-spacing"))).toBeCloseTo(scale, 1);
  });

  it("adds no letter spacing unless asked", () => {
    const container = inSvg(<SignText text="AI" fontSize={3.6} maxWidth={10} />);
    expect(container.querySelector("text")).not.toHaveAttribute("letter-spacing");
  });
});
