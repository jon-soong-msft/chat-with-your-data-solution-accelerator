/**
 * Width of the Office view's chat drawer, resizable from its left edge:
 * drag the edge, use the arrow keys on it (Shift for bigger steps) or
 * Home and End, or double-click it to restore the default width. The
 * width stays between a minimum and a maximum that always leaves room
 * for the office stage, and is remembered per browser.
 */
import { useCallback, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, RefObject } from "react";

export const DRAWER_DEFAULT_WIDTH = 400;
export const DRAWER_MIN_WIDTH = 320;
export const DRAWER_MAX_WIDTH = 960;
/** Room always left for the office stage beside the drawer. */
export const STAGE_MIN_WIDTH = 320;
export const DRAWER_KEY_STEP = 24;
export const DRAWER_KEY_BIG_STEP = 96;
export const DRAWER_WIDTH_STORAGE_KEY = "cwyd.office.drawerWidth";

/**
 * `width` kept within the drawer limits. When the office's width is
 * known (`containerWidth` > 0) the drawer also leaves room for the stage.
 */
export function clampDrawerWidth(width: number, containerWidth: number | null = null): number {
  const room = containerWidth !== null && containerWidth > 0 ? containerWidth - STAGE_MIN_WIDTH : DRAWER_MAX_WIDTH;
  const max = Math.max(DRAWER_MIN_WIDTH, Math.min(DRAWER_MAX_WIDTH, room));
  return Math.round(Math.min(max, Math.max(DRAWER_MIN_WIDTH, width)));
}

/** A remembered width, or the default when none (or nothing valid) is stored. */
export function parseDrawerWidth(raw: string | null): number {
  const value = raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
  return Number.isFinite(value) ? clampDrawerWidth(value) : DRAWER_DEFAULT_WIDTH;
}

function readStoredWidth(): number {
  try {
    return parseDrawerWidth(window.localStorage.getItem(DRAWER_WIDTH_STORAGE_KEY));
  } catch {
    return DRAWER_DEFAULT_WIDTH;
  }
}

function storeWidth(width: number): void {
  try {
    window.localStorage.setItem(DRAWER_WIDTH_STORAGE_KEY, String(width));
  } catch {
    // Storage unavailable: the width lasts for this visit only.
  }
}

interface Drag {
  readonly pointerId: number;
  readonly startX: number;
  readonly startWidth: number;
}

export interface DrawerResize {
  readonly width: number;
  /** A drag is in progress. */
  readonly resizing: boolean;
  readonly onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  readonly onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  /** Ends a drag; use for both pointer up and pointer cancel. */
  readonly onPointerUp: (event: PointerEvent<HTMLElement>) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  /** Back to the default width. */
  readonly reset: () => void;
}

/** `containerRef` is the office element, used to leave room for the stage. */
export function useDrawerResize(containerRef: RefObject<HTMLElement | null>): DrawerResize {
  const [width, setWidth] = useState<number>(readStoredWidth);
  const [resizing, setResizing] = useState(false);
  const widthRef = useRef(width);
  const dragRef = useRef<Drag | null>(null);

  const apply = useCallback(
    (next: number): void => {
      const clamped = clampDrawerWidth(next, containerRef.current?.getBoundingClientRect().width ?? null);
      widthRef.current = clamped;
      setWidth(clamped);
    },
    [containerRef],
  );

  const onPointerDown = useCallback((event: PointerEvent<HTMLElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: widthRef.current };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Without pointer capture the drag still follows moves over the edge.
    }
    setResizing(true);
  }, []);

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>): void => {
      const drag = dragRef.current;
      if (drag?.pointerId !== event.pointerId) return;
      apply(drag.startWidth + drag.startX - event.clientX);
    },
    [apply],
  );

  const onPointerUp = useCallback((event: PointerEvent<HTMLElement>): void => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setResizing(false);
    storeWidth(widthRef.current);
  }, []);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>): void => {
      const step = event.shiftKey ? DRAWER_KEY_BIG_STEP : DRAWER_KEY_STEP;
      let next: number;
      switch (event.key) {
        case "ArrowLeft":
          next = widthRef.current + step;
          break;
        case "ArrowRight":
          next = widthRef.current - step;
          break;
        case "Home":
          next = DRAWER_MIN_WIDTH;
          break;
        case "End":
          next = DRAWER_MAX_WIDTH;
          break;
        default:
          return;
      }
      event.preventDefault();
      apply(next);
      storeWidth(widthRef.current);
    },
    [apply],
  );

  const reset = useCallback((): void => {
    apply(DRAWER_DEFAULT_WIDTH);
    storeWidth(widthRef.current);
  }, [apply]);

  return { width, resizing, onPointerDown, onPointerMove, onPointerUp, onKeyDown, reset };
}
