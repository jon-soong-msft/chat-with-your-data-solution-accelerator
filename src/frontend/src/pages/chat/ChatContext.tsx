/**
 * Chat domain state. Single React Context + useReducer per the v2 frontend
 * conventions (no Zustand, no Redux). Consumers must wrap their tree in
 * <ChatProvider> and read state via useChat(); calling useChat() outside the
 * provider throws so misuse fails fast.
 *
 * Assistant messages carry a `reasoning: string[]` array (one entry per
 * `reasoning` SSE frame) and a transient `streaming` flag toggled while a
 * `streamChat()` iterator is in flight. The reducer has streaming actions
 * (`append_answer`, `append_reasoning`, `append_tool_call`,
 * `set_trace_timing`, `finish_stream`, `set_error`,
 * `mark_grounding_rejected`) that target a single message by id so
 * `MessageInput` can fold SSE events from `api/streamChat` into the live
 * transcript without juggling local state. `set_error` also keeps the
 * error frame's machine-readable `code` when one is present.
 * `submit_prompt` queues a prompt from outside the composer (the empty-state
 * suggestion cards); `MessageInput` sends it and clears it via
 * `consume_prompt`.
 */
import {
  createContext,
  useContext,
  useMemo,
  useReducer,
  type Dispatch,
  type ReactNode,
} from "react";
import type { ChatMessage, ChatState, Citation, ToolCall } from "@/models/chat";

export const ChatActionType = {
  Add: "add",
  AppendAnswer: "append_answer",
  AppendReasoning: "append_reasoning",
  SetReasoningPlaceholder: "set_reasoning_placeholder",
  AppendCitation: "append_citation",
  AppendToolCall: "append_tool_call",
  SetTraceTiming: "set_trace_timing",
  FinishStream: "finish_stream",
  SetError: "set_error",
  MarkGroundingRejected: "mark_grounding_rejected",
  FocusCitation: "focus_citation",
  ShowCitation: "show_citation",
  CloseCitation: "close_citation",
  SetConversationId: "set_conversation_id",
  LoadConversation: "load_conversation",
  SubmitPrompt: "submit_prompt",
  ConsumePrompt: "consume_prompt",
  Reset: "reset",
} as const;
export type ChatActionType =
  (typeof ChatActionType)[keyof typeof ChatActionType];

export type ChatAction =
  | { type: typeof ChatActionType.Add; message: ChatMessage }
  | { type: typeof ChatActionType.AppendAnswer; id: string; chunk: string }
  | { type: typeof ChatActionType.AppendReasoning; id: string; chunk: string }
  | {
      type: typeof ChatActionType.SetReasoningPlaceholder;
      id: string;
      text: string;
    }
  | { type: typeof ChatActionType.AppendCitation; id: string; citation: Citation }
  | { type: typeof ChatActionType.AppendToolCall; id: string; toolCall: ToolCall }
  | {
      type: typeof ChatActionType.SetTraceTiming;
      id: string;
      patch: Partial<
        Pick<ChatMessage, "requestStartedAt" | "firstAnswerAt" | "finishedAt">
      >;
    }
  | { type: typeof ChatActionType.FinishStream; id: string }
  | { type: typeof ChatActionType.SetError; id: string; error: string; code?: string }
  | { type: typeof ChatActionType.MarkGroundingRejected; id: string }
  | { type: typeof ChatActionType.FocusCitation; citationId: string | null }
  | { type: typeof ChatActionType.ShowCitation; citation: Citation }
  | { type: typeof ChatActionType.CloseCitation }
  | {
      type: typeof ChatActionType.SetConversationId;
      conversationId: string | null;
    }
  | {
      type: typeof ChatActionType.LoadConversation;
      conversationId: string;
      messages: ChatMessage[];
    }
  | { type: typeof ChatActionType.SubmitPrompt; prompt: string }
  | { type: typeof ChatActionType.ConsumePrompt }
  | { type: typeof ChatActionType.Reset };

export const initialChatState: ChatState = {
  messages: [],
  pendingPrompt: null,
  conversationId: null,
  focusedCitationId: null,
  activeCitation: null,
};

function mapMessage(
  state: ChatState,
  id: string,
  update: (m: ChatMessage) => ChatMessage,
): ChatState {
  const index = state.messages.findIndex((m) => m.id === id);
  if (index === -1) return state;
  const next = state.messages.map((m, i) => (i === index ? update(m) : m));
  return { ...state, messages: next };
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case ChatActionType.Add:
      return { ...state, messages: [...state.messages, action.message] };
    case ChatActionType.AppendAnswer:
      return mapMessage(state, action.id, (m) => ({
        ...m,
        content: m.content + action.chunk,
      }));
    case ChatActionType.AppendReasoning:
      return mapMessage(state, action.id, (m) => ({
        ...m,
        reasoning: [...(m.reasoning ?? []), action.chunk],
      }));
    case ChatActionType.SetReasoningPlaceholder:
      // Replaces (never appends): the transient retrieval narration is one
      // line, shown only until real reasoning frames land in `reasoning`.
      return mapMessage(state, action.id, (m) => ({
        ...m,
        reasoningPlaceholder: action.text,
      }));
    case ChatActionType.AppendCitation:
      return mapMessage(state, action.id, (m) => {
        const existing = m.citations ?? [];
        if (existing.some((c) => c.id === action.citation.id)) {
          // Same source can be cited across multiple answer chunks;
          // dedupe at the reducer so the panel renders one section
          // per unique source even when the wire emits duplicates.
          return m;
        }
        return { ...m, citations: [...existing, action.citation] };
      });
    case ChatActionType.AppendToolCall:
      // No dedupe: unlike citations, each `tool` SSE frame is a
      // discrete, one-shot tool invocation (not a repeated chunk of
      // the same source), so every frame is a distinct trace entry.
      return mapMessage(state, action.id, (m) => ({
        ...m,
        toolCalls: [...(m.toolCalls ?? []), action.toolCall],
      }));
    case ChatActionType.SetTraceTiming:
      // Shallow-merges the patch so `firstAnswerAt` and `finishedAt`
      // can be set independently (different points in the stream
      // lifecycle) without clobbering each other.
      return mapMessage(state, action.id, (m) => ({
        ...m,
        ...action.patch,
      }));
    case ChatActionType.FinishStream:
      return mapMessage(state, action.id, (m) => ({ ...m, streaming: false }));
    case ChatActionType.SetError:
      return mapMessage(state, action.id, (m) => ({
        ...m,
        streaming: false,
        error: action.error,
        ...(action.code !== undefined ? { errorCode: action.code } : {}),
      }));
    case ChatActionType.MarkGroundingRejected:
      return mapMessage(state, action.id, (m) => ({ ...m, groundingRejected: true }));
    case ChatActionType.FocusCitation:
      // No-op when the focus value is already the active one. Keeps
      // reference equality stable for downstream useEffect deps so
      // the same token-click does not re-fire the panel open effect.
      if (state.focusedCitationId === action.citationId) return state;
      return { ...state, focusedCitationId: action.citationId };
    case ChatActionType.ShowCitation:
      return { ...state, activeCitation: action.citation };
    case ChatActionType.CloseCitation:
      // No-op when the detail column is already closed so a redundant
      // dismiss does not churn reference equality for consumers.
      if (state.activeCitation === null) return state;
      return { ...state, activeCitation: null };
    case ChatActionType.SetConversationId:
      return { ...state, conversationId: action.conversationId };
    case ChatActionType.LoadConversation:
      // Replace the transcript wholesale and clear the per-conversation
      // citation UI (focused token + detail column) so a freshly loaded
      // thread starts clean. Each loaded message carries its own
      // citations, so the reference panels rehydrate from the message
      // list with no extra wiring.
      return {
        ...initialChatState,
        conversationId: action.conversationId,
        messages: action.messages,
      };
    case ChatActionType.SubmitPrompt:
      return { ...state, pendingPrompt: action.prompt };
    case ChatActionType.ConsumePrompt:
      if (state.pendingPrompt === null) return state;
      return { ...state, pendingPrompt: null };
    case ChatActionType.Reset:
      return initialChatState;
  }
}

interface ChatContextValue {
  state: ChatState;
  dispatch: Dispatch<ChatAction>;
}

const ChatContext = createContext<ChatContextValue | null>(null);

export function ChatProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const value = useMemo(() => ({ state, dispatch }), [state]);
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat(): ChatContextValue {
  const ctx = useContext(ChatContext);
  if (ctx === null) {
    throw new Error("useChat must be used within a <ChatProvider>");
  }
  return ctx;
}
