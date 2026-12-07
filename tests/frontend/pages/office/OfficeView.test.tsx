/**
 * Vitest checks for `OfficeView`: the office starts with the chat drawer
 * closed and the assistant inviting a click; clicking the assistant
 * opens the drawer, focuses the message box and makes it wave;
 * colleagues show a "joining soon" card that times out; the cat earns
 * hearts and a pet on the notice board; scenery speaks the persona's
 * lines; the drawer closes, and opens by itself for a conversation
 * already under way; the window flips day and night; the wall notice
 * board points at the notice card; and the persona's names, picture and
 * office palette reach the page.
 */
import type { ReactNode } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MessageRole } from "@/models/chat";
import { EmployeeId } from "@/models/office";
import { ChatActionType, ChatProvider, useChat } from "@/pages/chat/ChatContext";
import { OfficeView, JOIN_CARD_MS } from "@/pages/office/OfficeView";
import { ASSISTANT_PORTRAIT } from "@/pages/office/officeRoster";
import { STATS_STORAGE_KEY } from "@/pages/office/officeStats";
import {
  DRAWER_DEFAULT_WIDTH,
  DRAWER_KEY_STEP,
  DRAWER_WIDTH_STORAGE_KEY,
} from "@/pages/office/useDrawerResize";
import { PERSONA } from "@/persona/persona";
import { FluentThemeBridge } from "@/theme/FluentThemeBridge";
import { ThemeProvider } from "@/theme/themeContext";

vi.mock("@/api/streamChat", () => ({
  streamChat: vi.fn(),
}));

function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <FluentThemeBridge>
        <ChatProvider>{children}</ChatProvider>
      </FluentThemeBridge>
    </ThemeProvider>
  );
}

let chatApi: ReturnType<typeof useChat> | null = null;
function ChatSpy() {
  chatApi = useChat();
  return null;
}

function renderOffice() {
  return render(
    <Providers>
      <ChatSpy />
      <OfficeView />
    </Providers>,
  );
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

const drawer = (): HTMLElement => screen.getByTestId("office-drawer");
const CHAT_LABEL = `Chat with ${PERSONA.assistant.name}`;
const OPERATIONS = PERSONA.office.colleagues[EmployeeId.Operations];
const OPERATIONS_LABEL = `${OPERATIONS.title === OPERATIONS.name ? OPERATIONS.name : `${OPERATIONS.name}, ${OPERATIONS.title}`}, joining soon`;
const CAT_LABEL = `${PERSONA.organization.name} ${PERSONA.office.mascotName}`;
/** The assistant's label up to its status, which changes while it works. */
const ASSISTANT_WHO =
  PERSONA.assistant.title === PERSONA.assistant.name
    ? PERSONA.assistant.name
    : `${PERSONA.assistant.name}, ${PERSONA.assistant.title}`;
const assistantButton = (): HTMLElement =>
  screen.getByRole("button", { name: (name) => name.startsWith(`${ASSISTANT_WHO}, `) });

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  chatApi = null;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});

describe("OfficeView", () => {
  it("keeps the drawer open on a fresh mount when defaultDrawerOpen is set (New chat)", () => {
    const onDrawerOpenChange = vi.fn();
    render(
      <Providers>
        <OfficeView defaultDrawerOpen onDrawerOpenChange={onDrawerOpenChange} />
      </Providers>,
    );
    expect(drawer()).toHaveAttribute("data-open", "true");
    expect(screen.queryByTestId("assistant-hint")).toBeNull();
    expect(onDrawerOpenChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(within(drawer()).getByRole("button", { name: "Close chat" }));
    expect(onDrawerOpenChange).toHaveBeenLastCalledWith(false);
  });
  it("starts with the drawer closed and the assistant inviting a click", () => {
    renderOffice();
    expect(screen.getByRole("group", { name: PERSONA.office.name })).toBeInTheDocument();
    expect(drawer()).toHaveAttribute("data-open", "false");
    expect(screen.getByTestId("assistant-hint")).toHaveTextContent(`Click ${PERSONA.assistant.name} to chat`);
    expect(assistantButton()).toHaveAttribute("data-beckon", "true");
    expect(screen.getByRole("button", { name: CHAT_LABEL })).toBeInTheDocument();
  });

  it("opens the chat, focuses the message box and makes the assistant wave when it is clicked", () => {
    renderOffice();
    fireEvent.click(assistantButton());
    expect(drawer()).toHaveAttribute("data-open", "true");
    expect(screen.queryByTestId("assistant-hint")).toBeNull();
    expect(within(drawer()).getByRole("textbox")).toHaveFocus();
    advance(300);
    expect(assistantButton()).toHaveAttribute("data-pose", "wave");
  });

  it("introduces the assistant by name and picture in the drawer", () => {
    renderOffice();
    fireEvent.click(screen.getByRole("button", { name: CHAT_LABEL }));
    expect(drawer()).toHaveAttribute("aria-label", CHAT_LABEL);
    expect(drawer().querySelector("header img")).toHaveAttribute("src", ASSISTANT_PORTRAIT);
    expect(within(drawer()).getAllByText(PERSONA.assistant.name).length).toBeGreaterThan(0);
  });

  it("shows a colleague's joining-soon card for a while", () => {
    renderOffice();
    fireEvent.click(screen.getByRole("button", { name: OPERATIONS_LABEL }));
    expect(screen.getByTestId("join-card")).toHaveTextContent(OPERATIONS.name);
    expect(screen.getByTestId("join-card")).toHaveTextContent(OPERATIONS.pitch);
    advance(JOIN_CARD_MS + 100);
    expect(screen.queryByTestId("join-card")).toBeNull();
  });

  it("rewards petting the cat with hearts and a tally", () => {
    const { container } = renderOffice();
    fireEvent.click(screen.getByRole("button", { name: CAT_LABEL }));
    expect(container.querySelectorAll('[data-effect="float"]').length).toBeGreaterThan(0);
    const stored = JSON.parse(window.localStorage.getItem(STATS_STORAGE_KEY) ?? "{}") as { pets?: number };
    expect(stored.pets).toBe(1);
  });

  it("speaks the persona's lines from the Employee of the Month frame and the pantry machine", () => {
    const { container } = renderOffice();
    fireEvent.click(screen.getByTestId("employee-of-the-month"));
    expect(container.querySelector('[data-effect="say"]')).toHaveTextContent(PERSONA.office.lines.employeeOfTheMonth);
    advance(3000);
    fireEvent.click(screen.getByTestId("pantry-machine"));
    expect(container.querySelector('[data-effect="say"]')).toHaveTextContent(PERSONA.office.lines.pantryReady);
  });

  it("exposes the persona's office palette to the office stylesheets", () => {
    renderOffice();
    const office = screen.getByTestId("office-view");
    expect(office.style.getPropertyValue("--office-primary")).toBe(PERSONA.office.palette.primary);
    expect(office.style.getPropertyValue("--office-primary-dark")).toBe(PERSONA.office.palette.primaryDark);
    expect(office.style.getPropertyValue("--office-primary-light")).toBe(PERSONA.office.palette.primaryLight);
    expect(office.style.getPropertyValue("--office-accent")).toBe(PERSONA.office.palette.accent);
  });

  it("closes the drawer from its close button", () => {
    renderOffice();
    fireEvent.click(screen.getByRole("button", { name: CHAT_LABEL }));
    expect(drawer()).toHaveAttribute("data-open", "true");
    fireEvent.click(within(drawer()).getByRole("button", { name: "Close chat" }));
    expect(drawer()).toHaveAttribute("data-open", "false");
  });

  it("opens the drawer by itself once a conversation is under way", () => {
    renderOffice();
    act(() => {
      chatApi?.dispatch({
        type: ChatActionType.LoadConversation,
        conversationId: "c1",
        messages: [
          { id: "u1", role: MessageRole.User, content: "Earlier question" },
          { id: "a1", role: MessageRole.Assistant, content: "Earlier answer" },
        ],
      });
    });
    expect(drawer()).toHaveAttribute("data-open", "true");
    expect(within(drawer()).getByText("Earlier answer")).toBeInTheDocument();
  });

  it("flips day and night when the window is clicked", () => {
    renderOffice();
    expect(screen.getByTestId("office-scene")).toHaveAttribute("data-night", "false");
    fireEvent.click(screen.getByTestId("office-window"));
    expect(screen.getByTestId("office-scene")).toHaveAttribute("data-night", "true");
  });

  it("points at the notice card when the wall notice board is clicked", () => {
    renderOffice();
    expect(screen.queryByTestId("notice-flash")).toBeNull();
    fireEvent.click(screen.getByTestId("wall-notice-board"));
    expect(screen.getByTestId("notice-flash")).toBeInTheDocument();
  });

  it("narrates the assistant's progress in a polite live region", () => {
    renderOffice();
    const narration = screen.getByTestId("office-narration");
    expect(narration).toHaveAttribute("role", "status");
    expect(narration).toHaveAttribute("aria-live", "polite");
  });

  it("lets the chat drawer be resized from its left edge", () => {
    // jsdom has no PointerEvent; a MouseEvent carrying a pointer id is enough here.
    class TestPointerEvent extends MouseEvent {
      readonly pointerId: number;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 0;
      }
    }
    vi.stubGlobal("PointerEvent", TestPointerEvent);
    renderOffice();
    fireEvent.click(screen.getByRole("button", { name: CHAT_LABEL }));
    const handle = screen.getByRole("separator", { name: "Resize chat panel" });
    const office = screen.getByTestId("office-view");
    expect(handle).toHaveAttribute("aria-valuenow", String(DRAWER_DEFAULT_WIDTH));
    expect(handle).toHaveAttribute("aria-controls", drawer().id);
    expect(office.style.getPropertyValue("--drawer-size")).toBe(`${String(DRAWER_DEFAULT_WIDTH)}px`);

    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(handle).toHaveAttribute("aria-valuenow", String(DRAWER_DEFAULT_WIDTH + DRAWER_KEY_STEP));

    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: 1000 });
    expect(office).toHaveAttribute("data-resizing", "true");
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 900 });
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 900 });
    expect(office).toHaveAttribute("data-resizing", "false");
    const dragged = DRAWER_DEFAULT_WIDTH + DRAWER_KEY_STEP + 100;
    expect(office.style.getPropertyValue("--drawer-size")).toBe(`${String(dragged)}px`);
    expect(window.localStorage.getItem(DRAWER_WIDTH_STORAGE_KEY)).toBe(String(dragged));

    fireEvent.doubleClick(handle);
    expect(handle).toHaveAttribute("aria-valuenow", String(DRAWER_DEFAULT_WIDTH));
  });
});
