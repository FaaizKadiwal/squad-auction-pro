import { describe, it, expect } from 'vitest';
import type { TournamentConfig } from '@/types';
import { DEFAULT_CONFIG } from '@/constants/auction';
import {
  DEFAULT_RULES_DOC, DEFAULT_SECTION_TITLE, MAX_RULES_TEXT,
  countRules, getBuiltInRules, getDisplayedRules, normaliseImportedText, normaliseRulesDoc,
  parseRulesText, rulesToText,
} from '@/utils/rules';

const auction: TournamentConfig = { ...DEFAULT_CONFIG, tournamentName: 'Summer Cup', mode: 'auction' };
const draft: TournamentConfig = { ...auction, mode: 'draft' };

describe('parseRulesText', () => {
  it('turns "# heading" lines into sections and every other line into a rule', () => {
    expect(parseRulesText('# Eligibility\nRegister first.\nBring ID.\n\n# Conduct\nBe fair.')).toEqual([
      { title: 'Eligibility', items: [{ text: 'Register first.' }, { text: 'Bring ID.' }] },
      { title: 'Conduct', items: [{ text: 'Be fair.' }] },
    ]);
  });

  it('collects rules written before any heading under a default section', () => {
    expect(parseRulesText('No refunds.\n# Later\nX')).toEqual([
      { title: DEFAULT_SECTION_TITLE, items: [{ text: 'No refunds.' }] },
      { title: 'Later', items: [{ text: 'X' }] },
    ]);
  });

  it('strips bullets and numbering copied from a document', () => {
    const text = '# S\n- dash\n* star\n• bullet\n1. one\n2) two\n(3) three\n– en dash';
    expect(parseRulesText(text)[0].items.map((i) => i.text))
      .toEqual(['dash', 'star', 'bullet', 'one', 'two', 'three', 'en dash']);
  });

  it('keeps numbers that are part of the rule', () => {
    const text = '11 players per side.\n1.5 points for a draw.\n2026 season only.';
    expect(parseRulesText(text)[0].items.map((i) => i.text))
      .toEqual(['11 players per side.', '1.5 points for a draw.', '2026 season only.']);
  });

  it('highlights a rule starting with "!" and a section starting with "#!"', () => {
    expect(parseRulesText('#! Important\n! No late entries.\n- ! Also this.\nPlain.')).toEqual([
      { title: 'Important', hl: true, items: [{ text: 'No late entries.', hl: true }, { text: 'Also this.', hl: true }, { text: 'Plain.' }] },
    ]);
  });

  it('accepts Markdown heading levels, a missing space, and a trailing colon or hashes', () => {
    expect(parseRulesText('## Two\na\n#Three\nb\n# Four:\nc\n# Five ##\nd').map((s) => s.title))
      .toEqual(['Two', 'Three', 'Four', 'Five']);
  });

  it('treats "#" glued to a digit as a rule, not a heading', () => {
    expect(parseRulesText('#1 seed plays #8 seed.')).toEqual([
      { title: DEFAULT_SECTION_TITLE, items: [{ text: '#1 seed plays #8 seed.' }] },
    ]);
  });

  it('drops Markdown bold markers and collapses whitespace', () => {
    expect(parseRulesText('# **Bold**   title\n__Key__ point   with   gaps')).toEqual([
      { title: 'Bold title', items: [{ text: 'Key point with gaps' }] },
    ]);
  });

  it('ignores blank lines, dividers, bare "#" and CRLF line endings', () => {
    expect(parseRulesText('\r\n# A\r\n\r\n---\r\n#\r\nrule\r\n===\r\n')).toEqual([
      { title: 'A', items: [{ text: 'rule' }] },
    ]);
  });

  it('returns nothing for empty or whitespace-only text', () => {
    expect(parseRulesText('')).toEqual([]);
    expect(parseRulesText('  \n\n \t')).toEqual([]);
  });

  it('keeps a heading that has no rules yet', () => {
    expect(parseRulesText('# Only a heading')).toEqual([{ title: 'Only a heading', items: [] }]);
  });
});

describe('rulesToText', () => {
  it('writes sections the parser reads back unchanged', () => {
    const sections = [
      { title: 'Eligibility', items: [{ text: 'Register first.' }, { text: 'No late entries.', hl: true }] },
      { title: 'Cap Rule', hl: true, items: [{ text: 'Keep a reserve.' }] },
    ];
    expect(rulesToText(sections)).toBe(
      '# Eligibility\nRegister first.\n! No late entries.\n\n#! Cap Rule\nKeep a reserve.',
    );
    expect(parseRulesText(rulesToText(sections))).toEqual(sections);
  });

  it('round-trips the built-in rules (text and highlights) for both modes', () => {
    for (const config of [auction, draft]) {
      const builtIn = getBuiltInRules(config);
      // The text form carries no icons — everything else must survive.
      const plain = builtIn.map((section) => {
        const copy = { ...section };
        delete copy.icon;
        return copy;
      });
      expect(parseRulesText(rulesToText(builtIn))).toEqual(plain);
    }
  });
});

describe('normaliseImportedText', () => {
  it('promotes short "Title:" lines and underlined lines to headings', () => {
    const text = 'Eligibility:\nRegister first.\n\nConduct\n=======\nBe fair.\n\nFees\n----\nPay on time.';
    expect(parseRulesText(normaliseImportedText(text))).toEqual([
      { title: 'Eligibility', items: [{ text: 'Register first.' }] },
      { title: 'Conduct', items: [{ text: 'Be fair.' }] },
      { title: 'Fees', items: [{ text: 'Pay on time.' }] },
    ]);
  });

  it('leaves Markdown headings and list items alone', () => {
    expect(normaliseImportedText('# Rules\n- Note: bring ID\n1. Arrive early:')).toBe('# Rules\n- Note: bring ID\n1. Arrive early:');
  });

  it('does not promote a long sentence that happens to end with a colon', () => {
    const long = 'The following items are strictly forbidden inside the venue at all times during the event:';
    expect(normaliseImportedText(long)).toBe(long);
  });

  it('strips a byte-order mark and collapses blank runs', () => {
    expect(normaliseImportedText(`${String.fromCharCode(0xfeff)}# A\n\n\n\nrule\n\n`)).toBe('# A\n\nrule');
  });
});

describe('built-in rules', () => {
  it('reads every figure from the tournament settings (auction)', () => {
    const config: TournamentConfig = { ...auction, totalTeams: 4, playersPerTeam: 6, budget: 500, minBidReserve: 50 };
    const text = rulesToText(getBuiltInRules(config));
    expect(text).toContain('4 teams participate');
    expect(text).toContain('1 Captain (pre-assigned) + 5 auction picks');
    expect(text).toContain('Total auction slots: 20');
    expect(text).toContain('fixed budget of 500 Points');
    expect(text).toContain('minimum reserve per slot is 50 pts');
    expect(text).toContain('GOLD: maximum 3 players per team.');
  });

  it('describes what the app really does with an unsold player', () => {
    const text = rulesToText(getBuiltInRules(auction));
    expect(text).not.toContain('Flash Round');
    expect(text).not.toContain('must be declared sold');
    expect(text).toContain('returns to the pool one category lower (Gold → Silver → Bronze)');
    expect(text).toContain('A player already in Bronze stays there with the base price halved.');
    expect(text).toContain('The auction ends once every team has filled its 7 picks.');

    const oneTier: TournamentConfig = { ...auction, categories: [auction.categories[0]] };
    expect(rulesToText(getBuiltInRules(oneTier))).toContain('returns to the pool with the base price halved.');
  });

  it('switches to the draft rule set in draft mode, with no budget talk', () => {
    const titles = getBuiltInRules(draft).map((s) => s.title);
    expect(titles).toContain('Draft Order');
    expect(titles).not.toContain('Points Budget');
    expect(getBuiltInRules(auction).map((s) => s.title)).toContain('Bidding Cap Rule');
  });

  it('explains open rounds only when the draft has some', () => {
    expect(rulesToText(getBuiltInRules(draft))).not.toContain('open');
    const open: TournamentConfig = { ...draft, categories: draft.categories.map((c, i) => (i === 0 ? { ...c, draftCount: c.draftCount - 1 } : c)) };
    const text = rulesToText(getBuiltInRules(open));
    expect(text).toContain('The last round is open');
    expect(text).toContain('at least');
  });

  it('gives every built-in section an icon and at least one rule', () => {
    for (const section of [...getBuiltInRules(auction), ...getBuiltInRules(draft)]) {
      expect(section.icon).toBeTruthy();
      expect(section.items.length).toBeGreaterThan(0);
    }
  });

  it('names no particular sport', () => {
    const all = `${rulesToText(getBuiltInRules(auction))}\n${rulesToText(getBuiltInRules(draft))}`.toLowerCase();
    for (const word of ['cricket', 'football', 'batter', 'bowler', 'wicket', 'innings', 'goal']) {
      expect(all).not.toContain(word);
    }
  });
});

describe('getDisplayedRules / countRules', () => {
  it('shows only the built-in rules by default', () => {
    const { own, builtIn } = getDisplayedRules(DEFAULT_RULES_DOC, auction);
    expect(own).toEqual([]);
    expect(builtIn.length).toBeGreaterThan(0);
  });

  it('puts the organiser\'s rules first and can hide the built-in ones', () => {
    const shown = getDisplayedRules({ text: '# Mine\na\nb', showBuiltIn: true }, auction);
    expect(shown.own.map((s) => s.title)).toEqual(['Mine']);
    expect(shown.builtIn.length).toBeGreaterThan(0);
    expect(getDisplayedRules({ text: '# Mine\na', showBuiltIn: false }, auction).builtIn).toEqual([]);
    expect(countRules(shown.own)).toBe(2);
  });
});

describe('normaliseRulesDoc', () => {
  it('passes a valid doc through', () => {
    expect(normaliseRulesDoc({ text: '# A\nb', showBuiltIn: false })).toEqual({ text: '# A\nb', showBuiltIn: false });
  });

  it('falls back to defaults for missing or malformed data', () => {
    expect(normaliseRulesDoc(undefined)).toEqual(DEFAULT_RULES_DOC);
    expect(normaliseRulesDoc(null)).toEqual(DEFAULT_RULES_DOC);
    expect(normaliseRulesDoc({ text: 42, showBuiltIn: 'yes' })).toEqual(DEFAULT_RULES_DOC);
    expect(normaliseRulesDoc({ text: 'kept' })).toEqual({ text: 'kept', showBuiltIn: true });
  });

  it('caps over-long text', () => {
    expect(normaliseRulesDoc({ text: 'x'.repeat(MAX_RULES_TEXT + 500), showBuiltIn: true }).text).toHaveLength(MAX_RULES_TEXT);
  });
});
