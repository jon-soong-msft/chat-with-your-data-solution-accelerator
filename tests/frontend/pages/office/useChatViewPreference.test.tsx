/**
 * Vitest checks for `useChatViewPreference`: classic by default, the
 * remembered choice is restored, a `?view=` link selects a view and is
 * remembered, and switching views updates storage and the address bar.
 */
import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter, useLocation } from "react-router";
import { ChatView } from "@/models/office";
import {
  VIEW_STORAGE_KEY,
  parseChatView,
  useChatViewPreference,
} from "@/pages/office/useChatViewPreference";

function setup(entry = "/") {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[entry]}>{children}</MemoryRouter>
  );
  return renderHook(() => ({ preference: useChatViewPreference(), location: useLocation() }), { wrapper });
}

afterEach(() => {
  window.localStorage.clear();
});

describe("parseChatView", () => {
  it("accepts only the known views", () => {
    expect(parseChatView("office")).toBe(ChatView.Office);
    expect(parseChatView("classic")).toBe(ChatView.Classic);
    expect(parseChatView("lobby")).toBeNull();
    expect(parseChatView(null)).toBeNull();
  });
});

describe("useChatViewPreference", () => {
  it("shows the classic view by default", () => {
    expect(setup().result.current.preference.view).toBe(ChatView.Classic);
  });

  it("restores the remembered view", () => {
    window.localStorage.setItem(VIEW_STORAGE_KEY, ChatView.Office);
    expect(setup().result.current.preference.view).toBe(ChatView.Office);
  });

  it("selects and remembers the view named in a link", () => {
    const h = setup("/?view=office");
    expect(h.result.current.preference.view).toBe(ChatView.Office);
    expect(window.localStorage.getItem(VIEW_STORAGE_KEY)).toBe(ChatView.Office);
  });

  it("updates storage and the address bar when switching", () => {
    const h = setup("/?view=office");
    act(() => {
      h.result.current.preference.setView(ChatView.Classic);
    });
    expect(h.result.current.preference.view).toBe(ChatView.Classic);
    expect(window.localStorage.getItem(VIEW_STORAGE_KEY)).toBe(ChatView.Classic);
    expect(h.result.current.location.search).toBe("");

    act(() => {
      h.result.current.preference.setView(ChatView.Office);
    });
    expect(h.result.current.location.search).toBe("?view=office");
  });
});
