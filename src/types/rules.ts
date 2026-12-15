import type { IconName } from '@/components/Icon/Icon';

// ─── Rules ────────────────────────────────────────────────────────────────────

export interface RuleItem {
  text: string;
  /** Highlighted — drawn in the warning colour, on screen and in the PDF. */
  hl?: boolean;
}

export interface RuleSection {
  title: string;
  /** Built-in sections carry their own icon; the organiser's sections share a default. */
  icon?: IconName;
  hl?: boolean;
  items: RuleItem[];
}

/**
 * The Rules page's persisted state (`STORAGE_KEYS.RULES`). The organiser's own
 * rules are kept as the plain text they typed or uploaded — the one editable
 * source — and parsed for display with `parseRulesText`.
 */
export interface RulesDoc {
  /** `# Heading` starts a section; every other line is one rule; a leading `!` highlights. */
  text: string;
  /** Also show the format rules the app generates from the tournament settings. */
  showBuiltIn: boolean;
}
