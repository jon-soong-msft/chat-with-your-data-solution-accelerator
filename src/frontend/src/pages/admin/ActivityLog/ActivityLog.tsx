/**
 * Admin "Activity log" page. Lists recent admin actions from the admin
 * audit log (`GET /api/admin/activity`), newest first: when each
 * happened, who did it, and what it was -- configuration changes with
 * the fields they set or cleared, and document uploads, URL ingests,
 * reprocess runs and deletions with the document they touched.
 *
 * Four first-class states, mirroring the Data set page:
 *
 * 1. **Loading** -- on mount and on Refresh.
 * 2. **Failed** -- the error is shown with a Retry button.
 * 3. **Empty** -- no admin action has been recorded yet.
 * 4. **Loaded** -- one table row per action.
 *
 * All wire interactions route through `src/api/admin.tsx`, never
 * `fetch` directly.
 */
import { useCallback, useEffect, useState, type JSX } from "react";
import { Button } from "@fluentui/react-components";
import { listAdminActivity } from "@/api/admin";
import {
  AdminAuditAction,
  type AdminActivityEntry,
  type AdminConfigChange,
  type AdminConfigValue,
} from "@/models/admin";
import { LoadStatus } from "@/models/status";
import styles from "./ActivityLog.module.css";

/** Entries requested per load; the backend's default page size. */
const ACTIVITY_PAGE_SIZE = 100;

/** Longest configuration value shown inline before it is shortened. */
const MAX_VALUE_LENGTH = 60;

const ACTION_LABELS: Readonly<Record<AdminAuditAction, string>> = {
  [AdminAuditAction.PatchConfig]: "Changed configuration",
  [AdminAuditAction.UploadDocument]: "Uploaded document",
  [AdminAuditAction.IngestUrl]: "Added document from URL",
  [AdminAuditAction.ReprocessDocuments]: "Reprocessed all documents",
  [AdminAuditAction.DeleteDocument]: "Deleted document",
};

type ActivityState =
  | { status: typeof LoadStatus.Loading }
  | { status: typeof LoadStatus.Loaded; entries: AdminActivityEntry[] }
  | { status: typeof LoadStatus.Failed; error: string };

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Label for an action; an action this build doesn't know shows as-is. */
function actionLabel(action: string): string {
  const labels: Partial<Record<string, string>> = ACTION_LABELS;
  return labels[action] ?? action;
}

/** Local date and time of an ISO timestamp; the raw value if unparseable. */
function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value === "" ? "—" : value;
  }
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
}

/** Display form of an override value: `default` when cleared. */
function formatConfigValue(value: AdminConfigValue): string {
  if (value === null) {
    return "default";
  }
  const text = String(value);
  if (text === "") {
    return "(empty)";
  }
  return text.length > MAX_VALUE_LENGTH
    ? `${text.slice(0, MAX_VALUE_LENGTH)}…`
    : text;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function numberField(
  metadata: Record<string, unknown>,
  key: string,
): number | null {
  const value = metadata[key];
  return typeof value === "number" ? value : null;
}

function ConfigChanges({
  changes,
}: {
  changes: AdminConfigChange[];
}): JSX.Element {
  if (changes.length === 0) {
    return <span className={styles.muted}>No values changed</span>;
  }
  return (
    <ul className={styles.changeList}>
      {changes.map((change) => (
        <li key={change.field}>
          <code className={styles.field}>{change.field}</code>:{" "}
          <span title={String(change.before)}>
            {formatConfigValue(change.before)}
          </span>
          {" → "}
          <span title={String(change.after)}>
            {formatConfigValue(change.after)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Action-specific detail: what changed, or what the action produced. */
function ActivityDetails({
  entry,
}: {
  entry: AdminActivityEntry;
}): JSX.Element | null {
  switch (entry.action) {
    case AdminAuditAction.PatchConfig:
      return <ConfigChanges changes={entry.changes} />;
    case AdminAuditAction.UploadDocument: {
      const size = numberField(entry.metadata, "size_bytes");
      return size === null ? null : <span>{formatBytes(size)}</span>;
    }
    case AdminAuditAction.IngestUrl:
      return null;
    case AdminAuditAction.ReprocessDocuments: {
      const queued = numberField(entry.metadata, "enqueued_count");
      return queued === null ? null : (
        <span>{`${plural(queued, "document")} queued`}</span>
      );
    }
    case AdminAuditAction.DeleteDocument: {
      const chunks = numberField(entry.metadata, "deleted");
      const blobDeleted = entry.metadata.blob_deleted === true;
      const parts = [
        chunks === null ? null : `${plural(chunks, "indexed chunk")} removed`,
        blobDeleted ? "source file deleted" : null,
      ].filter((part): part is string => part !== null);
      return parts.length === 0 ? null : <span>{parts.join("; ")}</span>;
    }
  }
}

export function ActivityLog(): JSX.Element {
  const [state, setState] = useState<ActivityState>({
    status: LoadStatus.Loading,
  });

  const refresh = useCallback(async (): Promise<void> => {
    setState({ status: LoadStatus.Loading });
    try {
      const response = await listAdminActivity(ACTIVITY_PAGE_SIZE);
      setState({ status: LoadStatus.Loaded, entries: response.entries });
    } catch (err) {
      setState({ status: LoadStatus.Failed, error: errorMessage(err) });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <section
      aria-label="activity log"
      data-testid="activity-log"
      className={styles.page}
    >
      <header className={styles.pageHeader}>
        <h2 className={styles.pageTitle}>Activity log</h2>
        <p className={styles.pageHint}>
          Who changed the configuration or the documents, and when. Newest
          first; shows the latest {ACTIVITY_PAGE_SIZE} admin actions.
        </p>
      </header>

      <section
        aria-label="admin activity"
        data-testid="activity-section"
        className={styles.section}
      >
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>Admin activity</h3>
          <Button
            appearance="secondary"
            onClick={() => {
              void refresh();
            }}
            disabled={state.status === LoadStatus.Loading}
            data-testid="activity-refresh"
          >
            Refresh
          </Button>
        </div>

        {state.status === LoadStatus.Loading ? (
          <p className={styles.statusMessage} data-testid="activity-loading">
            Loading activity…
          </p>
        ) : null}

        {state.status === LoadStatus.Failed ? (
          <>
            <p className={styles.errorMessage} data-testid="activity-error">
              {state.error}
            </p>
            <div>
              <Button
                appearance="primary"
                onClick={() => {
                  void refresh();
                }}
                data-testid="activity-retry"
              >
                Retry
              </Button>
            </div>
          </>
        ) : null}

        {state.status === LoadStatus.Loaded && state.entries.length === 0 ? (
          <p className={styles.statusMessage} data-testid="activity-empty">
            No admin activity has been recorded yet.
          </p>
        ) : null}

        {state.status === LoadStatus.Loaded && state.entries.length > 0 ? (
          <table
            className={styles.table}
            data-testid="activity-table"
            aria-label="admin activity"
          >
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Who</th>
                <th scope="col">Activity</th>
                <th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              {state.entries.map((entry) => (
                <tr key={entry.id} data-testid={`activity-row-${entry.id}`}>
                  <td className={styles.when}>
                    <time dateTime={entry.created_at}>
                      {formatTime(entry.created_at)}
                    </time>
                  </td>
                  <td className={styles.who} title={entry.actor}>
                    {entry.actor_name === "" ? entry.actor : entry.actor_name}
                  </td>
                  <td>
                    <div className={styles.action}>
                      {actionLabel(entry.action)}
                    </div>
                    {entry.target === "" ? null : (
                      <div className={styles.target}>{entry.target}</div>
                    )}
                  </td>
                  <td className={styles.details}>
                    <ActivityDetails entry={entry} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>
    </section>
  );
}
