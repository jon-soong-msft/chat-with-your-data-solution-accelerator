/**
 * Vitest checks for the chat drawer's resizing: width limits (including
 * room for the stage when the office's width is known), reading the
 * remembered width, and the hook's drag, keyboard and reset behaviour,
 * each of which remembers the result.
 */
import { act, renderHook } from "@testing-library/react";
import type { KeyboardEvent, PointerEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DRAWER_DEFAULT_WIDTH,
  DRAWER_KEY_BIG_STEP,
  DRAWER_KEY_STEP,
  DRAWER_MAX_WIDTH,
  DRAWER_MIN_WIDTH,
  DRAWER_WIDTH_STORAGE_KEY,
  STAGE_MIN_WIDTH,
  clampDrawerWidth,
  parseDrawerWidth,
  useDrawerResize,
} from "@/pages/office/useDrawerResize";

afterEach(() => {
  window.localStorage.clear();
});

describe("clampDrawerWidth", () => {
  it("keeps widths between the drawer limits and rounds them", () => {
    expect(clampDrawerWidth(500.4)).toBe(500);
    expect(clampDrawerWidth(10)).toBe(DRAWER_MIN_WIDTH);
    expect(clampDrawerWidth(5000)).toBe(DRAWER_MAX_WIDTH);
  });

  it("leaves room for the stage when the office's width is known", () => {
    expect(clampDrawerWidth(900, 1000)).toBe(1000 - STAGE_MIN_WIDTH);
    expect(clampDrawerWidth(900, 500)).toBe(DRAWER_MIN_WIDTH);
  });

  it("ignores an unknown office width", () => {
    expect(clampDrawerWidth(900, null)).toBe(900);
    expect(clampDrawerWidth(900, 0)).toBe(900);
  });
});

describe("parseDrawerWidth", () => {
  it("uses the default when nothing valid is remembered", () => {
    expect(parseDrawerWidth(null)).toBe(DRAWER_DEFAULT_WIDTH);
    expect(parseDrawerWidth("wide")).toBe(DRAWER_DEFAULT_WIDTH);
    expect(parseDrawerWidth("  ")).toBe(DRAWER_DEFAULT_WIDTH);
  });

  it("reads a remembered width within the limits", () => {
    expect(parseDrawerWidth("520")).toBe(520);
    expect(parseDrawerWidth("100")).toBe(DRAWER_MIN_WIDTH);
    expect(parseDrawerWidth("4000")).toBe(DRAWER_MAX_WIDTH);
  });
});

function setup() {
  const container = document.createElement("div");
  return renderHook(() => useDrawerResize({ current: container }));
}

function pointer(pointerId: number, clientX: number, button = 0): PointerEvent<HTMLElement> {
  return {
    pointerId,
    clientX,
    button,
    preventDefault: vi.fn(),
    currentTarget: document.createElement("div"),
  } as unknown as PointerEvent<HTMLElement>;
}

function key(name: string, shiftKey = false): KeyboardEvent<HTMLElement> {
  return { key: name, shiftKey, preventDefault: vi.fn() } as unknown as KeyboardEvent<HTMLElement>;
}

const stored = (): string | null => window.localStorage.getItem(DRAWER_WIDTH_STORAGE_KEY);

describe("useDrawerResize", () => {
  it("starts at the remembered width, or the default", () => {
    expect(setup().result.current.width).toBe(DRAWER_DEFAULT_WIDTH);
    window.localStorage.setItem(DRAWER_WIDTH_STORAGE_KEY, "560");
    expect(setup().result.current.width).toBe(560);
  });

  it("widens as the edge is dragged left and remembers the result on release", () => {
    const h = setup();
    act(() => {
      h.result.current.onPointerDown(pointer(1, 1000));
    });
    expect(h.result.current.resizing).toBe(true);
    act(() => {
      h.result.current.onPointerMove(pointer(1, 880));
    });
    expect(h.result.current.width).toBe(DRAWER_DEFAULT_WIDTH + 120);
    act(() => {
      h.result.current.onPointerMove(pointer(1, 1050));
    });
    expect(h.result.current.width).toBe(DRAWER_DEFAULT_WIDTH - 50);
    expect(stored()).toBeNull();
    act(() => {
      h.result.current.onPointerUp(pointer(1, 1050));
    });
    expect(h.result.current.resizing).toBe(false);
    expect(stored()).toBe(String(DRAWER_DEFAULT_WIDTH - 50));
  });

  it("ignores other buttons and other pointers", () => {
    const h = setup();
    act(() => {
      h.result.current.onPointerDown(pointer(1, 1000, 2));
      h.result.current.onPointerMove(pointer(1, 800));
    });
    expect(h.result.current.width).toBe(DRAWER_DEFAULT_WIDTH);
    act(() => {
      h.result.current.onPointerDown(pointer(1, 1000));
      h.result.current.onPointerMove(pointer(2, 800));
    });
    expect(h.result.current.width).toBe(DRAWER_DEFAULT_WIDTH);
  });

  it("resizes with the arrow keys, Home and End", () => {
    const h = setup();
    act(() => {
      h.result.current.onKeyDown(key("ArrowLeft"));
    });
    expect(h.result.current.width).toBe(DRAWER_DEFAULT_WIDTH + DRAWER_KEY_STEP);
    act(() => {
      h.result.current.onKeyDown(key("ArrowRight", true));
    });
    expect(h.result.current.width).toBe(DRAWER_DEFAULT_WIDTH + DRAWER_KEY_STEP - DRAWER_KEY_BIG_STEP);
    act(() => {
      h.result.current.onKeyDown(key("End"));
    });
    expect(h.result.current.width).toBe(DRAWER_MAX_WIDTH);
    act(() => {
      h.result.current.onKeyDown(key("Home"));
    });
    expect(h.result.current.width).toBe(DRAWER_MIN_WIDTH);
    expect(stored()).toBe(String(DRAWER_MIN_WIDTH));
  });

  it("leaves other keys alone", () => {
    const h = setup();
    const preventDefault = vi.fn();
    act(() => {
      h.result.current.onKeyDown({ key: "Tab", shiftKey: false, preventDefault } as unknown as KeyboardEvent<HTMLElement>);
    });
    expect(h.result.current.width).toBe(DRAWER_DEFAULT_WIDTH);
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("resets to the default width", () => {
    window.localStorage.setItem(DRAWER_WIDTH_STORAGE_KEY, "700");
    const h = setup();
    act(() => {
      h.result.current.reset();
    });
    expect(h.result.current.width).toBe(DRAWER_DEFAULT_WIDTH);
    expect(stored()).toBe(String(DRAWER_DEFAULT_WIDTH));
  });
});
