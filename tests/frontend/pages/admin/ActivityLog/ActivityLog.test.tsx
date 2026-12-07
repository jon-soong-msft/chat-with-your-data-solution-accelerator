/**
 * Vitest suite for the admin Activity log page. Mocks
 * `src/api/admin.tsx` so each state (loading / loaded / empty /
 * failed) and each action's rendering is asserted against the typed
 * client surface without hitting the network.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ActivityLog } from "@/pages/admin/ActivityLog/ActivityLog";
import { listAdminActivity } from "@/api/admin";
import {
  AdminAuditAction,
  type AdminActivityEntry,
  type AdminActivityResponse,
} from "@/models/admin";

vi.mock("@/api/admin", () => ({
  listAdminActivity: vi.fn(),
}));

const listMock = vi.mocked(listAdminActivity);

const ADMIN_ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

function entry(overrides: Partial<AdminActivityEntry>): AdminActivityEntry {
  return {
    id: "row-1",
    created_at: "2026-11-16T09:30:00+00:00",
    actor: ADMIN_ID,
    actor_name: "admin@contoso.example",
    action: AdminAuditAction.DeleteDocument,
    target: "report.pdf",
    changes: [],
    metadata: {},
    ...overrides,
  };
}

function response(entries: AdminActivityEntry[]): AdminActivityResponse {
  return { entries, total: entries.length };
}

beforeEach(() => {
  listMock.mockReset();
});

describe("ActivityLog", () => {
  it("shows a loading message, then requests the latest 100 actions", async () => {
    listMock.mockResolvedValueOnce(response([]));
    render(<ActivityLog />);
    expect(screen.getByTestId("activity-loading")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("activity-empty")).toBeInTheDocument();
    });
    expect(listMock).toHaveBeenCalledWith(100);
  });

  it("renders who, when and what for each action, newest first", async () => {
    listMock.mockResolvedValueOnce(
      response([
        entry({
          id: "row-2",
          created_at: "2026-11-16T10:00:00+00:00",
          action: AdminAuditAction.DeleteDocument,
          target: "report.pdf",
          metadata: { deleted: 3, blob_deleted: true },
        }),
        entry({
          id: "row-1",
          action: AdminAuditAction.PatchConfig,
          target: "",
          changes: [
            { field: "openai_temperature", before: 0.5, after: 0.9 },
            { field: "search_top_k", before: 5, after: null },
          ],
        }),
      ]),
    );
    render(<ActivityLog />);

    const table = await screen.findByTestId("activity-table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((row) => row.getAttribute("data-testid"))).toEqual([
      "activity-row-row-2",
      "activity-row-row-1",
    ]);

    const deleteRow = screen.getByTestId("activity-row-row-2");
    expect(deleteRow).toHaveTextContent("admin@contoso.example");
    expect(deleteRow).toHaveTextContent("Deleted document");
    expect(deleteRow).toHaveTextContent("report.pdf");
    expect(deleteRow).toHaveTextContent(
      "3 indexed chunks removed; source file deleted",
    );
    expect(within(deleteRow).getByText("admin@contoso.example")).toHaveAttribute(
      "title",
      ADMIN_ID,
    );
    expect(deleteRow.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-11-16T10:00:00+00:00",
    );

    const patchRow = screen.getByTestId("activity-row-row-1");
    expect(patchRow).toHaveTextContent("Changed configuration");
    expect(patchRow).toHaveTextContent("openai_temperature: 0.5 → 0.9");
    expect(patchRow).toHaveTextContent("search_top_k: 5 → default");
  });

  it("falls back to the object id when no sign-in name was recorded", async () => {
    listMock.mockResolvedValueOnce(
      response([entry({ actor_name: "", target: "old.pdf" })]),
    );
    render(<ActivityLog />);
    const row = await screen.findByTestId("activity-row-row-1");
    expect(row).toHaveTextContent(ADMIN_ID);
  });

  it("describes uploads, URL ingests and reprocess runs", async () => {
    listMock.mockResolvedValueOnce(
      response([
        entry({
          id: "up",
          action: AdminAuditAction.UploadDocument,
          target: "policy.pdf",
          metadata: { size_bytes: 2048 },
        }),
        entry({
          id: "url",
          action: AdminAuditAction.IngestUrl,
          target: "https://example.com/a.pdf",
        }),
        entry({
          id: "rp",
          action: AdminAuditAction.ReprocessDocuments,
          target: "",
          metadata: { enqueued_count: 1 },
        }),
      ]),
    );
    render(<ActivityLog />);

    const upload = await screen.findByTestId("activity-row-up");
    expect(upload).toHaveTextContent("Uploaded document");
    expect(upload).toHaveTextContent("policy.pdf");
    expect(upload).toHaveTextContent("2.0 KB");
    const url = screen.getByTestId("activity-row-url");
    expect(url).toHaveTextContent("Added document from URL");
    expect(url).toHaveTextContent("https://example.com/a.pdf");
    expect(url.querySelector("a")).toBeNull();
    const reprocess = screen.getByTestId("activity-row-rp");
    expect(reprocess).toHaveTextContent("Reprocessed all documents");
    expect(reprocess).toHaveTextContent("1 document queued");
  });

  it("shortens long configuration values and keeps the full text in a tooltip", async () => {
    const prompt = Array(10).fill("You are a helpful assistant.").join(" ");
    listMock.mockResolvedValueOnce(
      response([
        entry({
          action: AdminAuditAction.PatchConfig,
          target: "",
          changes: [
            { field: "cwyd_agent_instructions", before: null, after: prompt },
          ],
        }),
      ]),
    );
    render(<ActivityLog />);
    const row = await screen.findByTestId("activity-row-row-1");
    const shortened = within(row).getByTitle(prompt);
    expect(shortened.textContent).toHaveLength(61);
    expect(shortened.textContent?.endsWith("…")).toBe(true);
  });

  it("shows the error and retries on demand", async () => {
    listMock
      .mockRejectedValueOnce(
        new Error("listAdminActivity: request failed with status 503"),
      )
      .mockResolvedValueOnce(response([entry({})]));
    render(<ActivityLog />);

    expect(await screen.findByTestId("activity-error")).toHaveTextContent(
      "status 503",
    );
    fireEvent.click(screen.getByTestId("activity-retry"));
    expect(await screen.findByTestId("activity-table")).toBeInTheDocument();
    expect(listMock).toHaveBeenCalledTimes(2);
  });

  it("reloads the log when Refresh is clicked", async () => {
    listMock
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response([entry({})]));
    render(<ActivityLog />);
    await screen.findByTestId("activity-empty");

    fireEvent.click(screen.getByTestId("activity-refresh"));
    expect(await screen.findByTestId("activity-row-row-1")).toBeInTheDocument();
    expect(listMock).toHaveBeenCalledTimes(2);
  });
});
