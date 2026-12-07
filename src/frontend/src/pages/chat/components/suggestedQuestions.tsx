/**
 * Starter questions offered as cards on an empty chat: the active persona's
 * `chat.suggestedQuestions` (see `personas/README.md`). Tailor them to the
 * deployment's own data in the persona package.
 */
import { PERSONA } from "@/persona/persona";

export const DEFAULT_SUGGESTED_QUESTIONS: readonly string[] = PERSONA.chat.suggestedQuestions;
