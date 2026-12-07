/**
 * The library on the back wall: the persona's library sign, shelves A,
 * B and C with their persona lettering and a seeded (so always
 * identical) spread of book spines, and the ladder to shelf C. On each
 * shelf one book in the second row is the one the assistant pulls out:
 * it slides out and its slot glows while that shelf is consulted this
 * turn.
 */
import { memo } from "react";
import type { JSX } from "react";
import type { ShelfId } from "@/models/office";
import { shadeColor, toScreen } from "@/pages/office/iso";
import { SHELF_DEPTH, SHELF_HEIGHT, SHELF_ORDER, SHELF_WIDTH, SHELVES } from "@/pages/office/officeLayout";
import { seededRandom } from "@/pages/office/officeRandom";
import { PERSONA } from "@/persona/persona";
import { IsoBox, PlaneY, SignText } from "./IsoShapes";
import { OFFICE_ACCENT, OFFICE_PRIMARY, OFFICE_PRIMARY_LIGHT } from "./OfficeRoom";
import styles from "./OfficeScene.module.css";

const BOOK_COLORS: readonly string[] = [
  OFFICE_PRIMARY,
  OFFICE_ACCENT,
  "#7b2d3b",
  "#2e3c6e",
  "#3e9f52",
  "#ede4cf",
  OFFICE_PRIMARY_LIGHT,
  "#8c5a2b",
  "#5b6b7a",
  "#c8573e",
];

/** Shelf front in local plane units: 32 per tile wide, 40 per unit tall. */
const FRONT_WIDTH = SHELF_WIDTH * 32;
const FRONT_HEIGHT = SHELF_HEIGHT * 40;
/** Top and bottom of each shelf compartment on the front. */
const COMPARTMENTS: readonly (readonly [number, number])[] = [
  [12, 35],
  [38, 58],
  [61, 81],
  [84, 98],
];
const BOARDS: readonly number[] = [35, 58, 81];
/** Compartment holding the book the assistant pulls out. */
const TARGET_COMPARTMENT = 1;
const LAYOUT_SEED = 7;
const SIGN_WIDTH = 211.2;
const SIGN_TEXT_SIZE = 7.4;
const SIGN_TEXT_SPACING = 2;
const CROWN_TEXT_SIZE = 6.6;
/** Left edge of the shelf label, right of the letter badge. */
const CROWN_LABEL_X = 15.5;

interface BookSpine {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color: string;
  readonly target: boolean;
}

function layoutShelves(): Readonly<Record<ShelfId, readonly BookSpine[]>> {
  const random = seededRandom(LAYOUT_SEED);
  const result: Partial<Record<ShelfId, readonly BookSpine[]>> = {};
  for (const shelf of SHELF_ORDER) {
    const books: BookSpine[] = [];
    COMPARTMENTS.forEach(([top, bottom], compartment) => {
      const row: BookSpine[] = [];
      let x = 5.5;
      while (x < FRONT_WIDTH - 9.5) {
        const width = 3.4 + random() * 2.6;
        const height = bottom - top - 2 - random() * 5;
        const color = BOOK_COLORS[Math.floor(random() * BOOK_COLORS.length)] ?? OFFICE_PRIMARY;
        row.push({ x, y: bottom - height, width, height, color, target: false });
        x += width + 0.5;
        if (random() < 0.08) x += 3;
      }
      const middle = row[Math.floor(row.length / 2)];
      books.push(...row.map((book) => (compartment === TARGET_COMPARTMENT && book === middle ? { ...book, target: true } : book)));
    });
    result[shelf] = books;
  }
  return result as Readonly<Record<ShelfId, readonly BookSpine[]>>;
}

const BOOKS = layoutShelves();

function Shelf({ shelf, pulled }: { readonly shelf: ShelfId; readonly pulled: boolean }): JSX.Element {
  const spec = SHELVES[shelf];
  const books = BOOKS[shelf];
  const target = books.find((book) => book.target);
  return (
    <g data-shelf={shelf} data-pulled={pulled ? "true" : "false"}>
      <IsoBox
        x={spec.x0}
        y={0}
        width={SHELF_WIDTH}
        depth={SHELF_DEPTH}
        height={SHELF_HEIGHT}
        top="#b9875c"
        left="#3e2a1d"
        right="#8e5f3b"
        stroke="#5a3b26"
      />
      <PlaneY x={spec.x0} y={SHELF_DEPTH} z={SHELF_HEIGHT}>
        <rect x={0} y={0} width={FRONT_WIDTH} height={12} fill="#9a6a43" />
        <rect x={0} y={FRONT_HEIGHT - 6} width={FRONT_WIDTH} height={6} fill="#9a6a43" />
        <rect x={0} y={0} width={4} height={FRONT_HEIGHT} fill="#a8774d" />
        <rect x={FRONT_WIDTH - 4} y={0} width={4} height={FRONT_HEIGHT} fill="#a8774d" />
        {BOARDS.map((y) => (
          <rect key={y} x={4} y={y} width={FRONT_WIDTH - 8} height={3} fill="#b07e52" />
        ))}
        {books.map((book) => (
          <g
            key={`${book.x.toFixed(2)}-${book.y.toFixed(2)}`}
            className={styles.book}
            {...(book.target ? { "data-target": "true", "data-pulled": pulled ? "true" : "false" } : {})}
          >
            <rect
              x={book.x}
              y={book.y}
              width={book.width}
              height={book.height}
              fill={book.color}
              stroke={shadeColor(book.color, -0.35)}
              strokeWidth={0.4}
            />
            <rect x={book.x} y={book.y + 2.4} width={book.width} height={1} fill={shadeColor(book.color, 0.5)} opacity={0.8} />
          </g>
        ))}
        {target !== undefined && (
          <rect
            className={styles.bookGlow}
            data-on={pulled ? "true" : "false"}
            x={target.x - 1.5}
            y={target.y - 1.5}
            width={target.width + 3}
            height={target.height + 3}
            rx={1.5}
          />
        )}
        <circle cx={8.5} cy={6} r={4.4} fill="#e8c25a" />
        <SignText
          x={8.5}
          y={8.4}
          textAnchor="middle"
          className={styles.shelfLetter}
          text={spec.letter}
          fontSize={CROWN_TEXT_SIZE}
          maxWidth={7.6}
        />
        <SignText
          x={CROWN_LABEL_X}
          y={8.6}
          className={styles.shelfLabel}
          text={spec.label}
          fontSize={CROWN_TEXT_SIZE}
          maxWidth={FRONT_WIDTH - CROWN_LABEL_X - 5}
        />
      </PlaneY>
    </g>
  );
}

function Ladder(): JSX.Element {
  const rails = [6.44, 6.98].map((x) => [toScreen({ x, y: 1.14, z: 0 }), toScreen({ x, y: 0.74, z: 2.5 })] as const);
  const [left, right] = rails;
  if (left === undefined || right === undefined) return <g />;
  const rungs = Array.from({ length: 7 }, (_, i) => (i + 1) / 8);
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  return (
    <g data-testid="library-ladder">
      {rails.map(([foot, top]) => (
        <line
          key={foot.x}
          x1={foot.x}
          y1={foot.y}
          x2={top.x}
          y2={top.y}
          stroke="#8a5a35"
          strokeWidth={3}
          strokeLinecap="round"
        />
      ))}
      {rungs.map((t) => (
        <line
          key={t}
          x1={lerp(left[0].x, left[1].x, t)}
          y1={lerp(left[0].y, left[1].y, t)}
          x2={lerp(right[0].x, right[1].x, t)}
          y2={lerp(right[0].y, right[1].y, t)}
          stroke="#a8774d"
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      ))}
    </g>
  );
}

export interface OfficeLibraryProps {
  /** Shelves with a book pulled out this turn. */
  readonly pulledShelves: readonly ShelfId[];
}

function OfficeLibraryView({ pulledShelves }: OfficeLibraryProps): JSX.Element {
  return (
    <g aria-hidden="true">
      <PlaneY x={0.5} y={0} z={3.08}>
        <rect x={0} y={0} width={SIGN_WIDTH} height={12} rx={3} fill={OFFICE_PRIMARY} />
        <SignText
          x={SIGN_WIDTH / 2}
          y={8.7}
          textAnchor="middle"
          className={styles.signText}
          text={PERSONA.office.libraryName}
          fontSize={SIGN_TEXT_SIZE}
          letterSpacing={SIGN_TEXT_SPACING}
          maxWidth={SIGN_WIDTH - 12}
          data-testid="library-sign"
        />
      </PlaneY>
      {SHELF_ORDER.map((shelf) => (
        <Shelf key={shelf} shelf={shelf} pulled={pulledShelves.includes(shelf)} />
      ))}
      <Ladder />
    </g>
  );
}

export const OfficeLibrary = memo(OfficeLibraryView);
