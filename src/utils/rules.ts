import type { TournamentConfig } from '@/types';
import type { RuleItem, RuleSection, RulesDoc } from '@/types/rules';
import { describeBidTiers, getMode, getSquadSize, getTotalSlots } from '@/constants/auction';
import { canUseBalancedGrid, getOpenRounds, getRoundSchedule } from '@/utils/draft';
import { formatPts } from '@/utils/format';

// ─── Defaults & limits ────────────────────────────────────────────────────────

/** A new tournament: nothing written yet, built-in format rules shown. */
export const DEFAULT_RULES_DOC: RulesDoc = { text: '', showBuiltIn: true };

/** Upper bound on the organiser's rules text (characters) — keeps localStorage and the PDF sane. */
export const MAX_RULES_TEXT = 60_000;

/** Section that collects rules written before the first heading. */
export const DEFAULT_SECTION_TITLE = 'Tournament Rules';

/** Coerce anything read from storage or a backup into a valid RulesDoc. */
export function normaliseRulesDoc(value: unknown): RulesDoc {
  const v = value as Partial<RulesDoc> | null | undefined;
  return {
    text: typeof v?.text === 'string' ? v.text.slice(0, MAX_RULES_TEXT) : DEFAULT_RULES_DOC.text,
    showBuiltIn: typeof v?.showBuiltIn === 'boolean' ? v.showBuiltIn : DEFAULT_RULES_DOC.showBuiltIn,
  };
}

// ─── The organiser's own rules: text ⇄ sections ───────────────────────────────

// `# Title`, `## Title`, `#Title`, and `#! Title` (highlighted). A `#` glued to a
// digit ("#1 seed plays…") is a rule, not a heading.
const HEADING = /^#{1,6}(?:\s+|(?=[!\p{L}]))(!?)\s*(.*?)\s*#*$/u;
// Bullets and "1." / "1)" / "(1)" numbering copied in from a document.
const LIST_MARKER = /^(?:[-*+\u2022\u25CF\u25AA\u25E6\u2023\u00B7\u2013\u2014]\s+|\(?\d{1,3}[.)]\s+)/;
// Lines that carry no rule: Markdown rules / setext underlines (only -, =, _ or
// *), and a bare "#" whose heading text hasn't been typed yet.
const DIVIDER = /^(?:[-=_*]{3,}|#{1,6})$/;

/** Drop Markdown bold markers and collapse runs of whitespace. */
function cleanInline(s: string): string {
  return s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1').replace(/\s+/g, ' ').trim();
}

/**
 * Parse the organiser's rules text. Deliberately strict and predictable — what
 * the editor's hint describes is all there is:
 *   `# Heading`  starts a section        (`#!` highlights the section)
 *   any other non-blank line is one rule (`!` at its start highlights it)
 * Bullets and numbering are stripped; rules before the first heading go into a
 * `DEFAULT_SECTION_TITLE` section.
 */
export function parseRulesText(text: string): RuleSection[] {
  const sections: RuleSection[] = [];
  let current: RuleSection | null = null;

  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (!line || DIVIDER.test(line)) continue;

    const heading = HEADING.exec(line);
    if (heading) {
      const title = cleanInline(heading[2]).replace(/:$/, '').trim();
      if (!title) continue;
      current = heading[1] ? { title, hl: true, items: [] } : { title, items: [] };
      sections.push(current);
      continue;
    }

    let body = line.replace(LIST_MARKER, '');
    const hl = body.startsWith('!');
    if (hl) body = body.slice(1);
    body = cleanInline(body);
    if (!body) continue;

    if (!current) {
      current = { title: DEFAULT_SECTION_TITLE, items: [] };
      sections.push(current);
    }
    current.items.push(hl ? { text: body, hl: true } : { text: body });
  }
  return sections;
}

/** Sections back to editable text — the inverse of `parseRulesText`. */
export function rulesToText(sections: RuleSection[]): string {
  return sections
    .map((s) => [
      `#${s.hl ? '!' : ''} ${s.title}`,
      ...s.items.map((item) => (item.hl ? `! ${item.text}` : item.text)),
    ].join('\n'))
    .join('\n\n');
}

export function countRules(sections: RuleSection[]): number {
  return sections.reduce((n, s) => n + s.items.length, 0);
}

/**
 * Tidy a plain-text or Markdown file into the editor's syntax. Unlike the
 * strict parser this guesses a little, because the organiser reviews the result
 * in the editor before relying on it: a short line ending in ":" and a line
 * underlined with ==== / ---- (setext) become headings.
 */
export function normaliseImportedText(text: string): string {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).map((l) => l.trim());
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) { out.push(''); continue; }
    if (DIVIDER.test(line)) continue;

    const underlined = i + 1 < lines.length && /^(?:={3,}|-{3,})$/.test(lines[i + 1]);
    const isHeading = HEADING.test(line);
    const looksLikeHeading = !isHeading && !LIST_MARKER.test(line)
      && (underlined || (line.length <= 60 && /[\p{L}\d)]:$/u.test(line)));

    out.push(looksLikeHeading ? `# ${line.replace(/:$/, '')}` : line);
  }
  // Collapse runs of blank lines and trim the ends.
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ─── Built-in format rules (generated from the tournament settings) ───────────

function auctionRules(config: TournamentConfig): RuleSection[] {
  const squadSize  = getSquadSize(config);
  const totalSlots = getTotalSlots(config);
  const reserve    = config.minBidReserve;

  const catLimits: RuleItem[] = config.categories.map((cat) => {
    const parts: string[] = [];
    if (cat.min > 0) parts.push(`minimum ${cat.min}`);
    if (cat.max > 0) parts.push(`maximum ${cat.max}`);
    const limit = parts.length > 0 ? `${parts.join(', ')} players per team` : 'no per-team limit';
    return { text: `${cat.name.toUpperCase()}: ${limit}.` };
  });

  // What the app does with a player nobody bids on (App.handleUnsold): one tier
  // down at that tier's lowest base price, or — already in the lowest tier — the
  // base price halved. Either way the player goes straight back into the pool.
  const tierNames = config.categories.map((c) => c.name);
  const unsoldRule = tierNames.length > 1
    ? `If no bids are placed, the player is declared UNSOLD and returns to the pool one category lower (${tierNames.join(' → ')}), at that category's lowest base price. A player already in ${tierNames[tierNames.length - 1]} stays there with the base price halved.`
    : 'If no bids are placed, the player is declared UNSOLD and returns to the pool with the base price halved.';

  return [
    {
      title: 'Tournament Overview',
      icon: 'building',
      items: [
        { text: `${config.totalTeams} teams participate. Each team is managed by a Captain who bids on behalf of their side.` },
        { text: `Each team must consist of exactly ${config.playersPerTeam} players — 1 Captain (pre-assigned) + ${squadSize} auction picks.` },
        { text: `Total auction slots: ${totalSlots} (${config.totalTeams} teams × ${squadSize} picks each).` },
        { text: `The auction ends once every team has filled its ${squadSize} picks. Players still in the pool at that point are not part of any squad.` },
      ],
    },
    {
      title: 'Points Budget',
      icon: 'coins',
      items: [
        { text: `Each team receives a fixed budget of ${formatPts(config.budget)} Points to spend across all ${squadSize} auction picks.` },
        { text: 'Unused points do not carry over. Budget is strictly per-team and non-transferable.' },
        { text: `A captain must utilize their budget efficiently such that a ${config.playersPerTeam} player squad is formed.` },
      ],
    },
    {
      title: 'Category Composition',
      icon: 'layers',
      items: [
        { text: `Players are categorised individually as they are added to the pool — ${config.categories.map((c) => c.name).join(', ')}.` },
        ...catLimits,
        { text: 'The auctioneer can filter the pool by category to run category-by-category auction rounds.' },
      ],
    },
    {
      title: 'Bidding Procedure',
      icon: 'gavel',
      items: [
        { text: 'The Auctioneer announces the player and their base price. Bidding opens immediately at that price.' },
        { text: 'A captain may pick a player at the base price. This is known as the "base pick".' },
        { text: 'After the base pick, captains raise bids using a single increment that scales with the current bid:' },
        ...describeBidTiers().map((line) => ({ text: `${line} per bid.`, hl: true })),
        { text: "The highest active bidder when the Auctioneer calls 'SOLD' wins the player at that final price." },
        { text: unsoldRule },
      ],
    },
    {
      title: 'Bidding Cap Rule',
      icon: 'lock',
      hl: true,
      items: [
        {
          text: `DEFINITION: Every captain must always retain enough points to cover their remaining squad slots at the minimum price. The minimum reserve per slot is ${reserve} pts.`,
          hl: true,
        },
        {
          text: `FORMULA: Maximum Bid = Remaining Budget − (Slots Still to Fill After This Pick × ${reserve} pts).`,
          hl: true,
        },
        {
          text: reserve > 0
            ? `EXAMPLE: A captain has ${formatPts(reserve * 6)} pts left and 3 more picks needed. After this player, 2 slots remain. Reserve = 2 × ${reserve} = ${formatPts(reserve * 2)} pts. Bid cap = ${formatPts(reserve * 6)} − ${formatPts(reserve * 2)} = ${formatPts(reserve * 4)} pts.`
            : 'No minimum reserve is configured — captains may spend their full remaining budget at any time.',
          hl: true,
        },
        { text: 'ENFORCEMENT: The system automatically blocks any bid exceeding the cap in real time.', hl: true },
        { text: 'LAST PICK EXCEPTION: A captain on their final pick may spend their entire remaining budget — no reserve is required.' },
        { text: "PURPOSE: Prevents a captain from 'going all in' and being unable to complete their roster, which would structurally disadvantage their team." },
      ],
    },
    {
      title: 'Bid Validity',
      icon: 'scale',
      items: [
        { text: `A bid is invalid if the team's squad is already full (${squadSize} auction picks reached).` },
        { text: 'A bid is invalid if the team has reached the maximum category quota for that player tier.' },
        { text: 'Once declared aloud, a bid cannot be retracted or revised. All bids are binding and final.' },
      ],
    },
    {
      title: 'Auction Order & Format',
      icon: 'trophy',
      items: [
        { text: 'The auctioneer may sequence players in any order, or run category-by-category rounds.' },
        { text: "The auctioneer determines the 'Right of First Nomination' within each category." },
        { text: 'An unsold player stays in the pool at the reduced price and may be put up for bidding again at any time.' },
      ],
    },
    {
      title: 'Dispute Resolution',
      icon: 'alert-circle',
      items: [
        { text: "The Tournament Referee's ruling on all matters is final and binding." },
        { text: "Disputes must be raised immediately — before the next player's bidding commences." },
        { text: 'Collusion between captains to suppress prices artificially will result in disqualification.' },
        { text: 'Technical glitches during an active bid trigger a full re-auction of that player.' },
      ],
    },
    {
      title: 'Squad Lock & Post-Auction',
      icon: 'shield-check',
      items: [
        { text: `A team's squad is locked once all ${squadSize} picks are made and the auction concludes.` },
        { text: 'Teams must participate with a complete and valid squad.' },
        { text: 'The list of players in a team cannot be changed after the auction concludes as it will be the final squad list.' },
        { text: 'No trades, swaps, or transfers between teams are permitted after the auction concludes.' },
      ],
    },
  ];
}

function draftRules(config: TournamentConfig): RuleSection[] {
  const squadSize    = getSquadSize(config);
  const totalSlots   = getTotalSlots(config);
  const scheduleText = getRoundSchedule(config).map((c, i) => `R${i + 1} ${c}`).join(', ');
  const usingGrid    = canUseBalancedGrid(config);
  const openRounds   = getOpenRounds(config);
  const openText     = openRounds === squadSize
    ? 'Every round is open'
    : openRounds === 1 ? 'The last round is open' : `The last ${openRounds} rounds are open`;

  const catLines: RuleItem[] = config.categories
    .filter((c) => c.draftCount > 0)
    .map((c) => ({ text: `${c.name.toUpperCase()}: each team drafts ${openRounds > 0 ? 'at least ' : ''}${c.draftCount} (${config.totalTeams * c.draftCount} needed in the pool).` }));

  return [
    {
      title: 'Tournament Overview',
      icon: 'building',
      items: [
        { text: `${config.totalTeams} teams take part. Each team is led by a Captain and drafts players in turns — there is no bidding or budget.` },
        { text: `Each squad has exactly ${config.playersPerTeam} players: 1 Captain (pre-assigned) + ${squadSize} drafted picks.` },
        { text: `The draft runs for ${squadSize} rounds — ${totalSlots} picks in total (${config.totalTeams} teams × ${squadSize}).` },
      ],
    },
    {
      title: 'Draft Order',
      icon: 'refresh',
      items: [
        { text: 'Before the draft, teams are randomly shuffled into a base pick order (slots S1 onward) using a recorded seed, so the draw is fair and can be re-verified.', hl: true },
        { text: 'Once confirmed, the base order is locked for the whole draft.' },
      ],
    },
    {
      title: 'Round Structure',
      icon: 'layers',
      items: [
        ...(openRounds === 0
          ? [{ text: `Each round draws from a single category. Schedule: ${scheduleText}.` }]
          : [
              { text: `Schedule: ${scheduleText}.` },
              { text: `${openText}: the team on the clock may pick any player still in the pool, whatever the category.`, hl: true },
            ]),
        ...catLines,
      ],
    },
    {
      title: 'Pick Order & Fairness',
      icon: usingGrid ? 'shield-check' : 'scale',
      hl: true,
      items: usingGrid
        ? [
            { text: 'This draft uses the Balanced Custom Grid — a mathematically optimal schedule.', hl: true },
            { text: "Every team's picks are balanced so no slot is systematically advantaged: within each category and overall, the pick-position totals are as equal as the maths allows." },
          ]
        : [
            { text: 'This draft uses a snake order — the pick order reverses every round (first-to-last, then last-to-first), so the team picking last in one round picks first in the next.', hl: true },
            ...(openRounds > 0 ? [{
              text: `The open ${openRounds === 1 ? 'round has its' : 'rounds have their'} own order, drawn by lot together with the base order from the same recorded seed${openRounds === 1 ? '' : ', and snake from there'}. Every team has the same chance of choosing first from the players left over.`,
              hl: true,
            }] : []),
          ],
    },
    {
      title: 'Making a Pick',
      icon: 'gavel',
      items: [
        { text: `On each pick, only undrafted players of the current round's category may be selected${openRounds > 0 ? ' — in an open round, any undrafted player' : ''}.` },
        { text: 'The operator selects a player for the team on the clock and confirms; the pick is recorded and the clock advances to the next team.' },
        { text: 'A mistaken pick is corrected by undoing picks back to it, most recent first, and picking again. Picks cannot be moved between teams afterwards, because each one belongs to a fixed slot in the schedule.' },
      ],
    },
    {
      title: 'Finalisation',
      icon: 'check-circle',
      items: [
        { text: `The draft is complete once all ${totalSlots} picks are made; final squads appear on the Squads tab.` },
        { text: 'Results can be exported as CSV or JSON. No trades, swaps, or transfers are permitted after the draft concludes.' },
      ],
    },
  ];
}

/** The format rules for this tournament's mode, with every figure read from its settings. */
export function getBuiltInRules(config: TournamentConfig): RuleSection[] {
  return getMode(config) === 'draft' ? draftRules(config) : auctionRules(config);
}

/** What the Rules page (and its PDF) shows: the organiser's rules first, then the built-in ones if enabled. */
export function getDisplayedRules(doc: RulesDoc, config: TournamentConfig): { own: RuleSection[]; builtIn: RuleSection[] } {
  return {
    own: parseRulesText(doc.text),
    builtIn: doc.showBuiltIn ? getBuiltInRules(config) : [],
  };
}
