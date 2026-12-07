/**
 * "Try these next" grid of starter-question cards shown in the empty chat
 * state. Only the first `collapsedCount` cards are visible until the user
 * clicks "Show more". Selecting a card hands its question to `onSelect`.
 * Long questions are clamped on the card; the full text is in the tooltip.
 */
import { useState, type ComponentType } from "react";
import { Button } from "@fluentui/react-components";
import {
  BookOpen24Regular,
  BookQuestionMark24Regular,
  DocumentSearch24Regular,
  Lightbulb24Regular,
} from "@fluentui/react-icons";
import { DEFAULT_SUGGESTED_QUESTIONS } from "./suggestedQuestions";
import styles from "./SuggestionCards.module.css";

const CARD_ICONS: readonly ComponentType[] = [
  DocumentSearch24Regular,
  BookQuestionMark24Regular,
  BookOpen24Regular,
  Lightbulb24Regular,
];

export interface SuggestionCardsProps {
  suggestions?: readonly string[];
  onSelect: (question: string) => void;
  collapsedCount?: number;
}

export function SuggestionCards({
  suggestions = DEFAULT_SUGGESTED_QUESTIONS,
  onSelect,
  collapsedCount = 3,
}: SuggestionCardsProps) {
  const [expanded, setExpanded] = useState(false);

  if (suggestions.length === 0) return null;

  const canExpand = suggestions.length > collapsedCount;
  const visible = expanded ? suggestions : suggestions.slice(0, collapsedCount);

  return (
    <section
      aria-label="Suggested questions"
      data-testid="suggestion-cards"
      className={styles.section}
    >
      <div className={styles.header}>
        <h3 className={styles.title}>Try these next</h3>
        {canExpand && (
          <Button
            type="button"
            appearance="transparent"
            size="small"
            aria-expanded={expanded}
            data-testid="suggestion-cards-toggle"
            onClick={() => {
              setExpanded((value) => !value);
            }}
            className={styles.toggle}
          >
            {expanded ? "Show less" : "Show more"}
          </Button>
        )}
      </div>
      <div className={styles.grid}>
        {visible.map((question, index) => {
          const Icon =
            CARD_ICONS[index % CARD_ICONS.length] ?? BookQuestionMark24Regular;
          return (
            <button
              key={question}
              type="button"
              title={question}
              onClick={() => {
                onSelect(question);
              }}
              className={styles.card}
            >
              <span className={styles.iconTile} aria-hidden="true">
                <Icon />
              </span>
              <span className={styles.label}>{question}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
