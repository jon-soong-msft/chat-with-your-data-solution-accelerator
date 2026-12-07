/**
 * Which view of the chat page to show, classic or office. The choice is
 * remembered per browser; a `?view=office` (or `?view=classic`) link
 * selects a view and becomes the remembered choice. Switching views
 * keeps the address bar in step, so the current view can be shared as a
 * link.
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { ChatView } from "@/models/office";

export const VIEW_STORAGE_KEY = "cwyd.view";
export const VIEW_QUERY_PARAM = "view";

/** The view named by `value`, or `null` if it names none. */
export function parseChatView(value: string | null): ChatView | null {
  return value === ChatView.Office || value === ChatView.Classic ? value : null;
}

function readStoredView(): ChatView | null {
  try {
    return parseChatView(window.localStorage.getItem(VIEW_STORAGE_KEY));
  } catch {
    return null;
  }
}

function storeView(view: ChatView): void {
  try {
    window.localStorage.setItem(VIEW_STORAGE_KEY, view);
  } catch {
    // Storage unavailable: the choice lasts for this visit only.
  }
}

export interface ChatViewPreference {
  readonly view: ChatView;
  readonly setView: (view: ChatView) => void;
}

export function useChatViewPreference(): ChatViewPreference {
  const [searchParams, setSearchParams] = useSearchParams();
  const linked = parseChatView(searchParams.get(VIEW_QUERY_PARAM));
  const [view, setViewState] = useState<ChatView>(() => linked ?? readStoredView() ?? ChatView.Classic);

  useEffect(() => {
    if (linked === null) return;
    setViewState(linked);
    storeView(linked);
  }, [linked]);

  const setView = useCallback(
    (next: ChatView): void => {
      setViewState(next);
      storeView(next);
      setSearchParams(
        (current) => {
          const params = new URLSearchParams(current);
          if (next === ChatView.Office) params.set(VIEW_QUERY_PARAM, next);
          else params.delete(VIEW_QUERY_PARAM);
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  return { view, setView };
}
