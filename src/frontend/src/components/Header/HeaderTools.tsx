/**
 * Header toolbar slot for the right side of <Header>. Owns the icon
 * buttons that wrap into the header chrome:
 *   - new chat        (delegates to onNewChat)
 *   - admin entry     (delegates to onOpenAdmin; only rendered when
 *                      the caller reports adminAvailable === true)
 *   - history toggle  (delegates to onToggleHistory; aria-pressed
 *                      mirrors historyOpen)
 *   - office toggle   (delegates to onToggleOfficeView; aria-pressed
 *                      mirrors officeView; only rendered when the caller
 *                      supplies onToggleOfficeView)
 *   - theme toggle    (delegates to ThemeProvider via useTheme())
 *   - account avatar  (plain when `userInfo` is null -- Guest / Easy Auth
 *                      disabled; a <Menu> with a "Sign out" item once a
 *                      real principal is resolved, since there is only
 *                      something to sign out of once Easy Auth signed
 *                      someone in)
 *
 * Uses Fluent v9 <Toolbar> + <ToolbarButton> + <ToolbarToggleButton>
 * (mirrors the reference architecture's header tools): the toggle button natively manages
 * `aria-pressed`, replacing our hand-rolled attribute on the previous
 * <button> implementation.
 *
 * The accessible names ("New chat", "History", "Switch to dark mode" /
 * "Switch to light mode") are preserved verbatim from the old
 * <AppHeader> so existing tests + screen-reader expectations don't
 * regress.
 */
import {
  Avatar,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Toolbar,
  ToolbarButton,
  ToolbarToggleButton,
} from "@fluentui/react-components";
import {
  Add20Regular,
  BuildingPeople20Regular,
  History20Regular,
  SignOut20Regular,
  Settings20Regular,
  WeatherMoon20Regular,
  WeatherSunny20Regular,
} from "@fluentui/react-icons";
import { type JSX } from "react";
import { signOut } from "@/api/auth";
import type { UserInfo } from "@/models/auth";
import { PERSONA } from "@/persona/persona";
import { Theme, useTheme } from "@/theme/themeContext";
import styles from "./Header.module.css";
import { resolveDisplayName, userInitials } from "./userIdentity";

export interface HeaderToolsProps {
  historyOpen: boolean;
  onToggleHistory: () => void;
  onNewChat: () => void;
  adminAvailable?: boolean | null;
  onOpenAdmin?: () => void;
  userInfo?: UserInfo | null;
  /** The chat page shows the office view. */
  officeView?: boolean;
  onToggleOfficeView?: () => void;
}

export function HeaderTools({
  historyOpen,
  onToggleHistory,
  onNewChat,
  adminAvailable,
  onOpenAdmin,
  userInfo,
  officeView = false,
  onToggleOfficeView,
}: HeaderToolsProps): JSX.Element {
  const { theme, toggleTheme } = useTheme();
  const displayName = resolveDisplayName(userInfo);
  const nextTheme =
    theme === Theme.Light ? Theme.Dark : Theme.Light;
  const themeIcon =
    theme === Theme.Light ? <WeatherMoon20Regular /> : <WeatherSunny20Regular />;
  const checked = [
    ...(historyOpen ? ["history"] : []),
    ...(officeView ? ["office"] : []),
  ];

  return (
    <Toolbar
      aria-label="Header actions"
      size="small"
      className={styles.tools}
      // Fluent v9 <Toolbar> owns toggle-button checked state via its
      // `checkedValues` map (keyed by `name`); individual
      // <ToolbarToggleButton> instances do not accept a `checked` prop.
      checkedValues={{ "header-actions": checked }}
    >
      <ToolbarButton
        appearance="subtle"
        aria-label="New chat"
        title="New chat"
        data-testid="header-new-chat"
        icon={<Add20Regular />}
        onClick={onNewChat}
      />
      {adminAvailable === true && onOpenAdmin !== undefined && (
        <ToolbarButton
          appearance="subtle"
          aria-label="Admin"
          title="Admin"
          data-testid="header-admin"
          icon={<Settings20Regular />}
          onClick={onOpenAdmin}
        />
      )}
      <ToolbarToggleButton
        appearance="subtle"
        aria-label="History"
        title="History"
        // Toolbar's toggle group uses `name` + `value` to dedupe state;
        // a unique pair is required so this button can be controlled.
        name="header-actions"
        value="history"
        icon={<History20Regular />}
        onClick={onToggleHistory}
      />
      {onToggleOfficeView !== undefined && (
        <ToolbarToggleButton
          appearance="subtle"
          aria-label="Office view"
          title={officeView ? "Back to the classic chat" : `Visit ${PERSONA.assistant.name}'s office`}
          data-testid="header-office-view"
          name="header-actions"
          value="office"
          icon={<BuildingPeople20Regular />}
          onClick={onToggleOfficeView}
        />
      )}
      <ToolbarButton
        appearance="subtle"
        aria-label={`Switch to ${nextTheme} mode`}
        title={`Switch to ${nextTheme} mode`}
        icon={themeIcon}
        onClick={toggleTheme}
      />
      {userInfo ? (
        <Menu>
          <MenuTrigger>
            <Avatar
              shape="circular"
              color="neutral"
              name={displayName}
              initials={userInitials(displayName)}
              size={28}
              title={displayName}
              aria-label={`Account menu for ${displayName}`}
              data-testid="header-user-avatar"
            />
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              <MenuItem
                icon={<SignOut20Regular />}
                onClick={signOut}
                data-testid="header-sign-out"
              >
                Sign out
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>
      ) : (
        <Avatar
          shape="circular"
          color="neutral"
          name={displayName}
          initials={userInitials(displayName)}
          size={28}
          title={displayName}
          data-testid="header-user-avatar"
        />
      )}
    </Toolbar>
  );
}
