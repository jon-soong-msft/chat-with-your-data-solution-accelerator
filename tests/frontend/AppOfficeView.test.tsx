/**
 * Tests for the Office view wiring at the App level: the header toggle
 * swaps the chat page between the classic transcript and the office,
 * the choice is remembered and mirrored in the address bar, and a
 * `?view=office` link opens the office directly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "@/App";
import { VIEW_STORAGE_KEY } from "@/pages/office/useChatViewPreference";

const OFFICE_LOAD_MS = 20000;

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/health")) {
        return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
      }
      if (url.endsWith("/api/history/status")) {
        return new Response(JSON.stringify({ enabled: true, db_type: "cosmosdb" }), { status: 200 });
      }
      if (url.endsWith("/api/history/conversations")) {
        return new Response("[]", { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("data-theme");
  window.localStorage.clear();
});

function officeToggle(): HTMLElement {
  return screen.getByRole("button", { name: "Office view" });
}

describe("App office view wiring", () => {
  it("starts in the classic view with the office toggle off", async () => {
    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId("chat-page")).toHaveAttribute("data-view", "classic");
    });
    expect(officeToggle()).toHaveAttribute("aria-pressed", "false");
  });

  it("switches to the office, remembers it and puts it in the address bar", async () => {
    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId("chat-page")).toBeInTheDocument();
    });
    fireEvent.click(officeToggle());
    expect(await screen.findByTestId("office-view", {}, { timeout: OFFICE_LOAD_MS })).toBeInTheDocument();
    expect(officeToggle()).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem(VIEW_STORAGE_KEY)).toBe("office");
    expect(window.location.search).toBe("?view=office");
  }, 30000);

  it("opens the office from a ?view=office link and switches back to classic", async () => {
    window.history.pushState({}, "", "/?view=office");
    render(<App />);
    expect(await screen.findByTestId("office-view", {}, { timeout: OFFICE_LOAD_MS })).toBeInTheDocument();
    fireEvent.click(officeToggle());
    await waitFor(() => {
      expect(screen.getByTestId("chat-page")).toHaveAttribute("data-view", "classic");
    });
    expect(screen.queryByTestId("office-view")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(VIEW_STORAGE_KEY)).toBe("classic");
    expect(window.location.search).toBe("");
  }, 30000);
});
