/**
 * Tests for <HeaderTools>: the right-side header toolbar. Covers the
 * always-on new-chat / history / theme buttons plus the admin entry
 * button, which only renders when the caller reports
 * `adminAvailable === true` and supplies an `onOpenAdmin` handler.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HeaderTools } from "@/components/Header/HeaderTools";
import { PERSONA } from "@/persona/persona";
import {
  resolveDisplayName,
  userInitials,
} from "@/components/Header/userIdentity";
import { FluentThemeBridge } from "@/theme/FluentThemeBridge";
import { ThemeProvider } from "@/theme/themeContext";

const signOutMock = vi.fn();
vi.mock("@/api/auth", () => ({
  signOut: () => signOutMock(),
}));

function renderTools(props?: Partial<React.ComponentProps<typeof HeaderTools>>) {
  const onToggleHistory = props?.onToggleHistory ?? vi.fn();
  const onNewChat = props?.onNewChat ?? vi.fn();
  const onOpenAdmin = props?.onOpenAdmin ?? vi.fn();
  const utils = render(
    <ThemeProvider>
      <FluentThemeBridge>
        <HeaderTools
          historyOpen={props?.historyOpen ?? false}
          onToggleHistory={onToggleHistory}
          onNewChat={onNewChat}
          onOpenAdmin={onOpenAdmin}
          {...(props?.adminAvailable !== undefined
            ? { adminAvailable: props.adminAvailable }
            : {})}
          {...(props?.userInfo !== undefined
            ? { userInfo: props.userInfo }
            : {})}
        />
      </FluentThemeBridge>
    </ThemeProvider>,
  );
  return { ...utils, onToggleHistory, onNewChat, onOpenAdmin };
}

describe("HeaderTools", () => {
  it("always renders the new chat, history, and theme buttons", () => {
    renderTools();
    expect(
      screen.getByRole("button", { name: /new chat/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /history/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /switch to dark mode/i }),
    ).toBeInTheDocument();
  });

  it("renders the admin button when adminAvailable is true", () => {
    renderTools({ adminAvailable: true });
    expect(screen.getByTestId("header-admin")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^admin$/i }),
    ).toBeInTheDocument();
  });

  it("hides the admin button when adminAvailable is false", () => {
    renderTools({ adminAvailable: false });
    expect(screen.queryByTestId("header-admin")).not.toBeInTheDocument();
  });

  it("hides the admin button while the admin probe is in flight (null)", () => {
    renderTools({ adminAvailable: null });
    expect(screen.queryByTestId("header-admin")).not.toBeInTheDocument();
  });

  it("calls onOpenAdmin when the admin button is clicked", () => {
    const { onOpenAdmin } = renderTools({ adminAvailable: true });
    fireEvent.click(screen.getByTestId("header-admin"));
    expect(onOpenAdmin).toHaveBeenCalledTimes(1);
  });

  it("calls onNewChat when the new chat button is clicked", () => {
    const { onNewChat } = renderTools();
    fireEvent.click(screen.getByRole("button", { name: /new chat/i }));
    expect(onNewChat).toHaveBeenCalledTimes(1);
  });

  it("calls onToggleHistory when the history button is clicked", () => {
    const { onToggleHistory } = renderTools();
    fireEvent.click(screen.getByRole("button", { name: /history/i }));
    expect(onToggleHistory).toHaveBeenCalledTimes(1);
  });

  it("hides the office view toggle when no handler is supplied", () => {
    renderTools();
    expect(screen.queryByTestId("header-office-view")).not.toBeInTheDocument();
  });

  it("renders the office view toggle, pressed while the office is shown", () => {
    const onToggleOfficeView = vi.fn();
    const { rerender } = render(
      <ThemeProvider>
        <FluentThemeBridge>
          <HeaderTools
            historyOpen={false}
            onToggleHistory={vi.fn()}
            onNewChat={vi.fn()}
            officeView={false}
            onToggleOfficeView={onToggleOfficeView}
          />
        </FluentThemeBridge>
      </ThemeProvider>,
    );
    const toggle = screen.getByRole("button", { name: "Office view" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(toggle).toHaveAttribute("title", `Visit ${PERSONA.assistant.name}'s office`);
    fireEvent.click(toggle);
    expect(onToggleOfficeView).toHaveBeenCalledTimes(1);

    rerender(
      <ThemeProvider>
        <FluentThemeBridge>
          <HeaderTools
            historyOpen={true}
            onToggleHistory={vi.fn()}
            onNewChat={vi.fn()}
            officeView={true}
            onToggleOfficeView={onToggleOfficeView}
          />
        </FluentThemeBridge>
      </ThemeProvider>,
    );
    expect(screen.getByRole("button", { name: "Office view" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Office view" })).toHaveAttribute("title", "Back to the classic chat");
    expect(screen.getByRole("button", { name: /history/i })).toHaveAttribute("aria-pressed", "true");
  });

  it("renders a light-gray guest avatar showing 'G' when no user is signed in", () => {
    renderTools();
    expect(screen.getByTestId("header-user-avatar")).toBeInTheDocument();
    expect(screen.getByText("G")).toBeInTheDocument();
  });

  it("renders the signed-in user's initials in the avatar", () => {
    renderTools({
      userInfo: {
        userId: "oid-1",
        claims: [{ typ: "name", val: "John Doe" }],
      },
    });
    expect(screen.getByText("JD")).toBeInTheDocument();
  });

  it("wraps the avatar in an account menu trigger once a user is signed in", () => {
    renderTools({
      userInfo: {
        userId: "oid-1",
        claims: [{ typ: "name", val: "John Doe" }],
      },
    });
    expect(
      screen.getByRole("button", { name: /account menu for john doe/i }),
    ).toBeInTheDocument();
  });

  it("does not render an account menu trigger for the guest avatar", () => {
    renderTools();
    expect(
      screen.queryByRole("button", { name: /account menu/i }),
    ).not.toBeInTheDocument();
  });

  it("reveals the Sign out item once the account menu is opened", () => {
    renderTools({
      userInfo: {
        userId: "oid-1",
        claims: [{ typ: "name", val: "John Doe" }],
      },
    });
    expect(screen.queryByTestId("header-sign-out")).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /account menu for john doe/i }),
    );
    expect(screen.getByTestId("header-sign-out")).toBeInTheDocument();
  });

  it("calls signOut when the Sign out item is clicked", () => {
    signOutMock.mockClear();
    renderTools({
      userInfo: {
        userId: "oid-1",
        claims: [{ typ: "name", val: "John Doe" }],
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /account menu for john doe/i }),
    );
    fireEvent.click(screen.getByTestId("header-sign-out"));
    expect(signOutMock).toHaveBeenCalledTimes(1);
  });
});

describe("resolveDisplayName", () => {
  it("returns Guest when no user is signed in", () => {
    expect(resolveDisplayName(null)).toBe("Guest");
    expect(resolveDisplayName(undefined)).toBe("Guest");
  });

  it("prefers the name claim", () => {
    expect(
      resolveDisplayName({
        userId: "x",
        claims: [{ typ: "name", val: "Ada Lovelace" }],
      }),
    ).toBe("Ada Lovelace");
  });

  it("falls back to preferred_username when name is absent", () => {
    expect(
      resolveDisplayName({
        userId: "x",
        claims: [{ typ: "preferred_username", val: "ada@example.com" }],
      }),
    ).toBe("ada@example.com");
  });

  it("falls back to userId when no name-bearing claim is present", () => {
    expect(
      resolveDisplayName({ userId: "x", claims: [{ typ: "roles", val: "admin" }] }),
    ).toBe("x");
  });
});

describe("userInitials", () => {
  it("uses the first letters of the first two parts", () => {
    expect(userInitials("John Doe")).toBe("JD");
  });

  it("uses the first letter of a single-part name", () => {
    expect(userInitials("Madonna")).toBe("M");
  });

  it("returns G for Guest", () => {
    expect(userInitials("Guest")).toBe("G");
  });

  it("strips parenthetical segments before taking initials", () => {
    expect(userInitials("John (Contoso) Doe")).toBe("JD");
  });
});
