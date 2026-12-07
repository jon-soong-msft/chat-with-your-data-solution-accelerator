/**
 * Router-driven app shell. `App` provides the theme + Fluent UI v9
 * bridge and a `<BrowserRouter>`; `AppShell` renders the routed view
 * plus the app header on the chat route only (admin routes hide the
 * header so `<AdminLayout>` owns the admin chrome). Browser routes:
 * `/` -> chat; `/admin` -> the
 * `<AdminLayout>` shell wrapping the `ingest|delete|config|activity`
 * pages (bare `/admin` redirects to `ingest`); any other path ->
 * redirect to `/`. Every route also renders `<AppFooter>`, a floating
 * release-version badge.
 *
 * On mount `AppShell` loads the runtime `/config` backend URL, then
 * pings `/api/health` (so docker compose can verify backend wiring) and
 * runs a one-shot `probeAdminAccess()` check of `/api/admin/status`:
 * granted surfaces the admin entry, anything else keeps it hidden so
 * non-admin sessions never see a dead-end link. The admin routes render
 * through `<AdminAccessGate>`, which shows the admin pages only once
 * access is granted (a direct `/admin` link from a user without the
 * Admin role gets an explanation instead). Alongside the health probe,
 * `AppShell` runs the Easy Auth `/.auth/me` lookup (via `useAuth`) to
 * resolve the signed-in user
 * -- or the default user when no principal is present -- so every API call
 * forwards a per-user `x-ms-client-principal-id`. `historyOpen`,
 * `newChatNonce`, the chat view (classic or office, remembered per
 * browser and linkable with `?view=office`), and
 * `adminAccess` live here as the single source of truth feeding both
 * the header and the routed view; the admin entry maps to
 * `navigate(SectionPath[...])`.
 */
import { useState, useEffect, type JSX } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router";
import { Header } from "./components/Header/Header";
import { AppFooter } from "./components/Footer/AppFooter";
import { CoralShellColumn } from "./components/CoralShell/CoralShellColumn";
import { CoralShellRow } from "./components/CoralShell/CoralShellRow";
import { ChatPage } from "./pages/chat/ChatPage";
import { AdminAccessGate } from "./pages/admin/AdminAccessGate";
import { AdminLayout } from "./pages/admin/AdminLayout";
import { IngestData } from "./pages/admin/IngestData/IngestData";
import { DeleteData } from "./pages/admin/DeleteData/DeleteData";
import { Configuration } from "./pages/admin/Configuration/Configuration";
import { ActivityLog } from "./pages/admin/ActivityLog/ActivityLog";
import { probeAdminAccess } from "./api/admin";
import { getBackendUrl, loadRuntimeConfig } from "./api/runtimeConfig";
import { getUserInfo } from "./api/auth";
import { useAuth } from "./hooks/useAuth";
import { AdminAccess } from "./models/admin";
import { ChatView } from "./models/office";
import { PERSONA } from "./persona/persona";
import { Section, SectionPath } from "./models/sections";
import { useChatViewPreference } from "./pages/office/useChatViewPreference";
import { FluentThemeBridge } from "./theme/FluentThemeBridge";
import { ThemeProvider } from "./theme/themeContext";
import "./theme/tokens.css";

type HealthState =
  | { status: "loading" }
  | { status: "ok"; payload: unknown }
  | { status: "error"; message: string };

/** Parent route the admin pages nest under (see <AdminLayout>). */
const ADMIN_BASE_PATH = "/admin";

/** Trailing segment of an admin `SectionPath` for its nested <Route>. */
function adminChildPath(section: Section): string {
  return SectionPath[section].slice(ADMIN_BASE_PATH.length + 1);
}

async function fetchHealth(signal: AbortSignal): Promise<HealthState> {
  const url = `${getBackendUrl().replace(/\/$/, "")}/api/health`;
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) {
      return { status: "error", message: `HTTP ${response.status}` };
    }
    const payload: unknown = await response.json();
    return { status: "ok", payload };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      // Component unmounted while in-flight; treat as still loading
      // so React Strict Mode's double-invoke doesn't surface a fake
      // error in the UI.
      return { status: "loading" };
    }
    const message =
      err instanceof Error ? err.message : "Unknown fetch failure";
    return { status: "error", message };
  }
}

function AppShell(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  // The app header belongs to the chat experience; admin routes render
  // their own chrome (<AdminLayout> sub-nav + back-to-chat button), so
  // the header is hidden whenever the URL is under the admin base path.
  const onAdminRoute = location.pathname.startsWith(ADMIN_BASE_PATH);
  const [health, setHealth] = useState<HealthState>({ status: "loading" });
  const [historyOpen, setHistoryOpen] = useState(false);
  // Bump this counter to force a fresh <ChatPage> mount, which resets
  // ChatProvider state + selectedId without threading dispatch through
  // the App shell (avoids lifting ChatProvider up a layer, which would
  // be a structural change).
  const [newChatNonce, setNewChatNonce] = useState(0);
  // Survives the New chat remount so the Office chat drawer stays open.
  const [officeDrawerOpen, setOfficeDrawerOpen] = useState(false);
  // Starts at `Checking` so the header keeps the Admin button hidden and
  // the admin routes show a spinner until the probe settles.
  const [adminAccess, setAdminAccess] = useState<AdminAccess>(
    AdminAccess.Checking,
  );
  const { auth, resolve } = useAuth();
  const { view, setView } = useChatViewPreference();
  const officeView = view === ChatView.Office;

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    // Resolve the runtime config from `/config` before probing (the
    // Vite-dev-server fallback path in `getBackendUrl()` needs it
    // settled first; in every deployed topology it resolves to the
    // empty string, since the frontend's own `/api/*` reverse proxy --
    // `proxy_backend` in `frontend_app.py` -- resolves the backend hop
    // server-side).
    void loadRuntimeConfig()
      .then(() => fetchHealth(controller.signal))
      .then(async (next) => {
        // Skip the state update if the component unmounted mid-flight
        // (the cleanup aborts the fetch and flips `cancelled`).
        if (!cancelled) {
          setHealth(next);
        }
        // Resolve identity from the Easy Auth /.auth/me lookup: a
        // principal yields the real user id, otherwise the default user.
        const userInfo = await getUserInfo();
        if (!cancelled) {
          resolve(userInfo);
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [resolve]);

  useEffect(() => {
    let cancelled = false;
    void loadRuntimeConfig()
      .then(() => probeAdminAccess())
      .then((access) => {
        if (!cancelled) {
          setAdminAccess(access);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <CoralShellColumn>
      <h1
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          padding: 0,
          margin: -1,
          overflow: "hidden",
          clip: "rect(0,0,0,0)",
          whiteSpace: "nowrap",
          border: 0,
        }}
      >
        CWYD v2
      </h1>
      {!onAdminRoute && (
        <Header
          title={PERSONA.branding.headerTitle}
          subtitle={PERSONA.branding.headerSubtitle}
          historyOpen={historyOpen}
          onToggleHistory={() => {
            setHistoryOpen((v) => !v);
          }}
          onNewChat={() => {
            setNewChatNonce((n) => n + 1);
          }}
          onNavigateHome={() => {
            void navigate(SectionPath[Section.Chat]);
          }}
          adminAvailable={
            adminAccess === AdminAccess.Checking
              ? null
              : adminAccess === AdminAccess.Granted
          }
          userInfo={auth.userInfo}
          onOpenAdmin={() => {
            void navigate(SectionPath[Section.AdminIngest]);
          }}
          officeView={officeView}
          onToggleOfficeView={() => {
            setView(officeView ? ChatView.Classic : ChatView.Office);
          }}
        />
      )}
      <section
        aria-label="backend health"
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          padding: 0,
          margin: -1,
          overflow: "hidden",
          clip: "rect(0,0,0,0)",
          whiteSpace: "nowrap",
          border: 0,
        }}
      >
        <h2>Backend health</h2>
        {health.status === "loading" && (
          <p data-testid="health">Checking…</p>
        )}
        {health.status === "ok" && (
          <p data-testid="health">Connected to backend.</p>
        )}
        {health.status === "error" && (
          <p data-testid="health" role="alert">
            Cannot reach backend: {health.message}
          </p>
        )}
      </section>
      <CoralShellRow>
        <Routes>
          <Route
            path={SectionPath[Section.Chat]}
            element={
              <ChatPage
                key={newChatNonce}
                historyOpen={historyOpen}
                officeView={officeView}
                officeDrawerOpen={officeDrawerOpen}
                onOfficeDrawerOpenChange={setOfficeDrawerOpen}
              />
            }
          />
          <Route
            path={ADMIN_BASE_PATH}
            element={
              <AdminAccessGate access={adminAccess}>
                <AdminLayout />
              </AdminAccessGate>
            }
          >
            <Route
              index
              element={
                <Navigate to={adminChildPath(Section.AdminIngest)} replace />
              }
            />
            <Route
              path={adminChildPath(Section.AdminIngest)}
              element={<IngestData />}
            />
            <Route
              path={adminChildPath(Section.AdminDelete)}
              element={<DeleteData />}
            />
            <Route
              path={adminChildPath(Section.AdminConfig)}
              element={<Configuration />}
            />
            <Route
              path={adminChildPath(Section.AdminActivity)}
              element={<ActivityLog />}
            />
          </Route>
          <Route
            path="*"
            element={<Navigate to={SectionPath[Section.Chat]} replace />}
          />
        </Routes>
      </CoralShellRow>
      <AppFooter />
    </CoralShellColumn>
  );
}

export function App(): JSX.Element {
  return (
    <ThemeProvider>
      <FluentThemeBridge>
        <BrowserRouter>
          <AppShell />
        </BrowserRouter>
      </FluentThemeBridge>
    </ThemeProvider>
  );
}
