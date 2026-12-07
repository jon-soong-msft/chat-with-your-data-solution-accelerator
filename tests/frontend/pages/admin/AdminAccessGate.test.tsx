/**
 * Tests for <AdminAccessGate>: the admin pages render only once access
 * is granted, a spinner shows while the probe is in flight, and a denied
 * or failed check shows an explanation with a working way back to chat.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import { AdminAccess } from "@/models/admin";
import { AdminAccessGate } from "@/pages/admin/AdminAccessGate";
import { FluentThemeBridge } from "@/theme/FluentThemeBridge";
import { ThemeProvider } from "@/theme/themeContext";

function renderGate(access: AdminAccess) {
  return render(
    <ThemeProvider>
      <FluentThemeBridge>
        <MemoryRouter initialEntries={["/admin"]}>
          <Routes>
            <Route
              path="/admin"
              element={
                <AdminAccessGate access={access}>
                  <div data-testid="admin-pages">Admin pages</div>
                </AdminAccessGate>
              }
            />
            <Route
              path="/"
              element={<div data-testid="chat-home">Chat home</div>}
            />
          </Routes>
        </MemoryRouter>
      </FluentThemeBridge>
    </ThemeProvider>,
  );
}

describe("AdminAccessGate", () => {
  it("renders the admin pages when access is granted", () => {
    renderGate(AdminAccess.Granted);
    expect(screen.getByTestId("admin-pages")).toBeInTheDocument();
  });

  it("shows a spinner instead of the admin pages while checking", () => {
    renderGate(AdminAccess.Checking);
    expect(screen.getByTestId("admin-access-checking")).toHaveTextContent(
      "Checking admin access",
    );
    expect(screen.queryByTestId("admin-pages")).not.toBeInTheDocument();
  });

  it.each([
    [AdminAccess.Denied, "Admin access required"],
    [AdminAccess.Unavailable, "Couldn't check admin access"],
  ])("explains a %s result instead of the admin pages", (access, title) => {
    renderGate(access);
    expect(screen.getByRole("alert")).toHaveTextContent(title);
    expect(screen.queryByTestId("admin-pages")).not.toBeInTheDocument();
  });

  it("returns to chat from the denied message", () => {
    renderGate(AdminAccess.Denied);
    fireEvent.click(screen.getByTestId("admin-access-back"));
    expect(screen.getByTestId("chat-home")).toBeInTheDocument();
  });
});
