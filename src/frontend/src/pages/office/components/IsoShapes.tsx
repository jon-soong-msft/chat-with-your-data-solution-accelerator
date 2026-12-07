/**
 * Isometric SVG building blocks for the office scene, drawn with the
 * projection in `iso.tsx`: a shaded three-face box, an upright
 * cylinder, a polygon through tile corners, groups that lay flat
 * artwork onto a wall (`PlaneX`, `PlaneY`) or a horizontal surface
 * (`PlaneZ`), the eight-point star, and sign lettering that shrinks to
 * fit its sign.
 */
import type { JSX, ReactNode, SVGAttributes } from "react";
import type { TilePoint } from "@/models/office";
import {
  boxColors,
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

const FALLBACK_COLOR = "#cccccc";

export interface IsoBoxProps {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  /** Base colour; faces default to a lit top, the base left and a shaded right. */
  readonly color?: string;
  readonly top?: string;
  readonly left?: string;
  readonly right?: string;
  /** Outline colour, or `null` for none; defaults to a darker base colour. */
  readonly stroke?: string | null;
  readonly strokeWidth?: number;
}

/** Box with its three visible faces; on screen +y is the left face. */
export function IsoBox({
  x,
  y,
  z = 0,
  width,
  depth,
  height,
  color,
  top,
  left,
  right,
  stroke,
  strokeWidth = 0.7,
}: IsoBoxProps): JSX.Element {
  const faces = boxFaces({ x, y, z, width, depth, height });
  const base = color ?? left ?? FALLBACK_COLOR;
  const shaded = boxColors(base);
  const outline = stroke === undefined ? shadeColor(base, -0.4) : (stroke ?? "none");
  return (
    <g>
      <polygon points={faces.left} fill={left ?? base} stroke={outline} strokeWidth={strokeWidth} strokeLinejoin="round" />
      <polygon
        points={faces.right}
        fill={right ?? shaded.right}
        stroke={outline}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <polygon points={faces.top} fill={top ?? shaded.top} stroke={outline} strokeWidth={strokeWidth} strokeLinejoin="round" />
    </g>
  );
}

export interface IsoCylinderProps {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
  readonly radius: number;
  readonly height: number;
  readonly color: string;
  readonly top?: string;
  readonly side?: string;
}

/** Upright cylinder standing on (`x`, `y`, `z`). */
export function IsoCylinder({ x, y, z = 0, radius, height, color, top, side }: IsoCylinderProps): JSX.Element {
  const shape = cylinderShape({ x, y, z }, radius, height);
  const outline = shadeColor(color, -0.4);
  return (
    <g>
      <path d={shape.side} fill={side ?? shadeColor(color, -0.12)} stroke={outline} strokeWidth={0.6} />
      <ellipse
        cx={shape.top.cx}
        cy={shape.top.cy}
        rx={shape.top.rx}
        ry={shape.top.ry}
        fill={top ?? shadeColor(color, 0.15)}
        stroke={outline}
        strokeWidth={0.6}
      />
    </g>
  );
}

export interface IsoPolygonProps extends Omit<SVGAttributes<SVGPolygonElement>, "points"> {
  readonly corners: readonly TilePoint[];
}

/** Polygon through tile-space corners. */
export function IsoPolygon({ corners, ...rest }: IsoPolygonProps): JSX.Element {
  return <polygon points={polygonPoints(corners)} {...rest} />;
}

export interface PlaneProps {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly className?: string;
  readonly children: ReactNode;
}

/**
 * Artwork on a face at constant y (the back-right wall or a box front),
 * starting at (`x`, `y`, `z`): local x runs along the floor's +x and
 * local y runs down, 32 units per tile and 40 per height unit.
 */
export function PlaneY({ x, y, z, className, children }: PlaneProps): JSX.Element {
  return (
    <g transform={wallYTransform({ x, y, z })} className={className}>
      {children}
    </g>
  );
}

/**
 * Artwork on a face at constant x (the back-left wall), starting at its
 * largest-y edge (`x`, `y`, `z`): local x runs toward smaller y.
 */
export function PlaneX({ x, y, z, className, children }: PlaneProps): JSX.Element {
  return (
    <g transform={wallXTransform({ x, y, z })} className={className}>
      {children}
    </g>
  );
}

/** Artwork lying flat at height `z`: local x and y follow the floor's x and y. */
export function PlaneZ({ x, y, z, className, children }: PlaneProps): JSX.Element {
  return (
    <g transform={floorTransform({ x, y, z })} className={className}>
      {children}
    </g>
  );
}

export interface Star8Props {
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly fill: string;
  readonly opacity?: number;
}

/** The eight-point star, in flat local units. */
export function Star8({ cx, cy, radius, fill, opacity }: Star8Props): JSX.Element {
  return <polygon points={star8Points(cx, cy, radius)} fill={fill} opacity={opacity} />;
}

export interface SignTextProps extends Omit<SVGAttributes<SVGTextElement>, "children" | "fontSize" | "letterSpacing"> {
  readonly text: string;
  /** Font size when the text fits, in local units. */
  readonly fontSize: number;
  /** Extra space after each letter when the text fits, in local units. */
  readonly letterSpacing?: number;
  /** Widest the lettering may be, in local units. */
  readonly maxWidth: number;
}

/** One line of sign lettering that shrinks (size and spacing alike) to fit within `maxWidth`. */
export function SignText({ text, fontSize, letterSpacing = 0, maxWidth, ...rest }: SignTextProps): JSX.Element {
  const scale = signScale(text, fontSize, maxWidth, letterSpacing);
  return (
    <text {...rest} fontSize={hundredths(fontSize * scale)} letterSpacing={letterSpacing === 0 ? undefined : hundredths(letterSpacing * scale)}>
      {text}
    </text>
  );
}

function hundredths(n: number): number {
  return Math.round(n * 100) / 100;
}
