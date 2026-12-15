import { jsPDF } from 'jspdf';
import { APP_NAME } from '@/constants/auction';

// ─── Types ───────────────────────────────────────────────────────────────────

interface PdfRuleItem { text: string; hl?: boolean }
interface PdfRuleSection {
  title: string;
  hl?: boolean;
  items: PdfRuleItem[];
  /** Drawn above this section as a divider label — marks where a new group of sections starts. */
  groupLabel?: string;
}

// ─── Layout constants (mm, A4) ───────────────────────────────────────────────

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN  = 15;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM    = PAGE_H - MARGIN;
const LINE_H    = 4.2;   // line height for body text
const ITEM_PAD  = 3;     // vertical padding inside each rule item
const NUM_W     = 10;    // space reserved for the number column
const GROUP_LABEL_H = 10; // height taken by a group divider label

/** Latin letters the PDF font lacks that Unicode cannot break into "letter + accent". */
const PLAIN_LETTER: Record<string, string> = {
  'Ł': 'L', 'ł': 'l', 'Đ': 'D', 'đ': 'd', 'ı': 'i', 'Œ': 'OE', 'œ': 'oe',
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Sanitize text for jsPDF's built-in Helvetica font.
 * - Replace common Unicode punctuation/math with ASCII equivalents
 *   (Helvetica only covers Latin-1; unsupported chars corrupt layout)
 * - Strip emoji / pictographic characters entirely
 */
function sanitizeText(text: string): string {
  return text
    // ── Math & punctuation replacements (must come before stripping) ──
    .replace(/\u2212/g, '-')      // − MINUS SIGN → hyphen
    .replace(/\u00D7/g, 'x')     // × MULTIPLICATION SIGN → x
    .replace(/\u2192/g, '->')    // → RIGHT ARROW → ->
    .replace(/\u2190/g, '<-')    // ← LEFT ARROW  → <-
    .replace(/\u2014/g, '--')    // — EM DASH → --
    .replace(/\u2013/g, '-')     // – EN DASH → -
    .replace(/\u00B7/g, '.')     // · MIDDLE DOT → period
    .replace(/\u22C6/g, '*')     // ⋆ STAR → *
    .replace(/\u2019/g, "'")     // ' RIGHT SINGLE QUOTATION → '
    .replace(/\u2018/g, "'")     // ' LEFT SINGLE QUOTATION → '
    .replace(/\u201C/g, '"')     // " LEFT DOUBLE QUOTATION → "
    .replace(/\u201D/g, '"')     // " RIGHT DOUBLE QUOTATION → "
    .replace(/\u2026/g, '...')   // … ELLIPSIS → ...
    .replace(/\u00D7/g, 'x')     // × (again, in case doubled)
    // Characters that turn up in pasted / uploaded rules
    .replace(/[\u00A0\u2007\u202F]/g, ' ')              // non-breaking spaces -> space
    .replace(/[\u2022\u25CF\u25AA\u25E6\u2023]/g, '-')  // bullets -> hyphen
    .replace(/\u2264/g, '<=')    // less-than-or-equal sign
    .replace(/\u2265/g, '>=')    // greater-than-or-equal sign
    .replace(/[\u20B9\u20A8]/g, 'Rs.') // rupee signs
    // ── Strip emoji / pictographic blocks ──
    .replace(/[\u{1F000}-\u{1FFFF}]/gu, '')
    .replace(/[\u{2600}-\u{27BF}]/gu, '')
    .replace(/[\u{FE00}-\u{FE0F}\u{200D}]/gu, '')
    .replace(/[\u2700-\u27BF]/g, '')
    .replace(/[\u2600-\u26FF]/g, '')
    .replace(/\u2705|\u2611|\u2714|\u2716|\u274C|\u274E/g, '')
    .trim();
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Build and download the rules PDF.
 *
 * Returns `lossy: true` when the text held characters the PDF's built-in font
 * cannot draw (it covers Latin scripts only); those are written as "?" so the
 * layout stays intact, and the caller can tell the organiser.
 */
export function downloadRulesPdf(
  tournamentName: string,
  subtitle: string,
  sections: PdfRuleSection[],
  filename: string,
  heading = 'OFFICIAL AUCTION RULES',
): { lossy: boolean } {
  const pdf = new jsPDF('p', 'mm', 'a4');
  let y = MARGIN;
  let lossy = false;

  /**
   * sanitizeText, then bring whatever is still outside the font's range as close
   * as it will go: invisible formatting characters are dropped, a letter the font
   * lacks falls back to its unaccented form (and a ligature to its letters), and
   * anything left becomes a visible "?".
   */
  const clean = (text: string): string =>
    sanitizeText(text)
      .replace(/\t/g, ' ')
      .replace(/€/g, 'EUR')
      .replace(/\p{Cf}/gu, '')
      .replace(/[^\n\x20-\xFF]/g, (ch) => {
        const base = PLAIN_LETTER[ch] ?? ch.normalize('NFKD').replace(/\p{M}+/gu, '');
        return /^[\x20-\x7E\xA1-\xFF]+$/.test(base) ? base : ch;
      })
      .replace(/[^\x20-\x7E\xA1-\xFF\n]/g, () => { lossy = true; return '?'; });

  /** The most body lines one block can hold on an otherwise empty page. */
  const MAX_BLOCK_LINES = Math.floor((BOTTOM - MARGIN - ITEM_PAD * 2) / LINE_H);

  /** Add a new page and reset cursor if not enough room. */
  const ensureSpace = (needed: number): void => {
    if (y + needed > BOTTOM) {
      pdf.addPage();
      y = MARGIN;
    }
  };

  // ── Title ────────────────────────────────────────────────────────────────
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(22);
  pdf.setTextColor(20, 20, 20);
  pdf.text(heading, PAGE_W / 2, y + 8, { align: 'center' });
  y += 14;

  // ── Tournament name ──────────────────────────────────────────────────────
  pdf.setFontSize(13);
  pdf.setTextColor(0, 136, 204);
  pdf.text(clean(tournamentName), PAGE_W / 2, y + 5, { align: 'center' });
  y += 10;

  // ── Subtitle ─────────────────────────────────────────────────────────────
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(100, 100, 100);
  const subLines = pdf.splitTextToSize(clean(subtitle), CONTENT_W - 20);
  pdf.text(subLines, PAGE_W / 2, y + 3, { align: 'center' });
  y += subLines.length * 3.8 + 6;

  // ── Divider ──────────────────────────────────────────────────────────────
  pdf.setDrawColor(200, 200, 200);
  pdf.setLineWidth(0.3);
  pdf.line(MARGIN, y, PAGE_W - MARGIN, y);
  y += 8;

  // ── Sections ─────────────────────────────────────────────────────────────
  for (const section of sections) {
    const TITLE_LINE_H = 5.5;

    // Section title — wrapped, so a long heading from an uploaded document stays on the page
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    const titleLines = pdf.splitTextToSize(clean(section.title.toUpperCase()), CONTENT_W) as string[];
    const titleW = Math.max(...titleLines.map((line) => pdf.getTextWidth(line)));
    const titleH = (titleLines.length - 1) * TITLE_LINE_H;

    // Measure first item so we can keep title + first item together
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9.5);
    const firstItemLines = section.items.length > 0
      ? pdf.splitTextToSize(clean(section.items[0].text), CONTENT_W - NUM_W - 4) as string[]
      : [];
    const firstItemH = Math.min(firstItemLines.length, MAX_BLOCK_LINES) * LINE_H + ITEM_PAD * 2;
    ensureSpace((section.groupLabel ? GROUP_LABEL_H : 0) + 10 + titleH + firstItemH);

    // Divider label where a new group of sections begins (kept with the section it introduces)
    if (section.groupLabel) {
      const label = clean(section.groupLabel.toUpperCase());
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.5);
      pdf.setTextColor(130, 130, 130);
      pdf.text(label, PAGE_W / 2, y + 3, { align: 'center' });
      const gap = pdf.getTextWidth(label) / 2 + 4;
      pdf.setDrawColor(210, 210, 210);
      pdf.setLineWidth(0.2);
      pdf.line(MARGIN, y + 2, PAGE_W / 2 - gap, y + 2);
      pdf.line(PAGE_W / 2 + gap, y + 2, PAGE_W - MARGIN, y + 2);
      y += GROUP_LABEL_H;
    }

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    if (section.hl) {
      pdf.setTextColor(190, 120, 0); // warning-ish orange
    } else {
      pdf.setTextColor(0, 90, 170);  // accent blue
    }
    titleLines.forEach((line, l) => pdf.text(line, MARGIN, y + 5 + l * TITLE_LINE_H));

    // Title underline accent
    pdf.setDrawColor(section.hl ? 210 : 0, section.hl ? 150 : 120, section.hl ? 30 : 200);
    pdf.setLineWidth(0.6);
    pdf.line(MARGIN, y + 7 + titleH, MARGIN + titleW, y + 7 + titleH);
    y += 12 + titleH;

    // Items
    for (let i = 0; i < section.items.length; i++) {
      const item = section.items[i];
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      const allLines = pdf.splitTextToSize(clean(item.text), CONTENT_W - NUM_W - 4) as string[];

      // A rule taller than a page continues as further blocks, one per page.
      for (let from = 0; from < allLines.length; from += MAX_BLOCK_LINES) {
        const textLines = allLines.slice(from, from + MAX_BLOCK_LINES);
        const blockH = textLines.length * LINE_H + ITEM_PAD * 2;

        ensureSpace(blockH);

        // Highlighted item background
        if (item.hl) {
          pdf.setFillColor(255, 248, 232);
          pdf.setDrawColor(230, 190, 100);
          pdf.setLineWidth(0.2);
          pdf.roundedRect(MARGIN, y, CONTENT_W, blockH, 1.5, 1.5, 'FD');
        } else {
          // Subtle border for regular items
          pdf.setFillColor(250, 250, 252);
          pdf.setDrawColor(225, 225, 230);
          pdf.setLineWidth(0.15);
          pdf.roundedRect(MARGIN, y, CONTENT_W, blockH, 1.5, 1.5, 'FD');
        }

        // Number (on the rule's first block only)
        if (from === 0) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(9.5);
          if (item.hl) {
            pdf.setTextColor(180, 110, 0);
          } else {
            pdf.setTextColor(0, 90, 170);
          }
          pdf.text(`${i + 1}.`, MARGIN + 3, y + ITEM_PAD + LINE_H - 0.5);
        }

        // Body text
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9.5);
        pdf.setTextColor(30, 30, 30);
        for (let l = 0; l < textLines.length; l++) {
          pdf.text(textLines[l], MARGIN + NUM_W + 2, y + ITEM_PAD + LINE_H * (l + 1) - 0.5);
        }

        y += blockH + 1.2;
      }
    }

    y += 4; // gap between sections
  }

  // ── Footer on every page: source on the left, page number on the right ──
  const pages = pdf.getNumberOfPages();
  const source = clean(`Generated with ${APP_NAME} - ${new Date().toLocaleDateString()}`);
  pdf.setFontSize(8);
  pdf.setTextColor(150, 150, 150);
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setFont('helvetica', 'italic');
    pdf.text(source, MARGIN, PAGE_H - 8);
    pdf.setFont('helvetica', 'normal');
    pdf.text(`Page ${page} of ${pages}`, PAGE_W - MARGIN, PAGE_H - 8, { align: 'right' });
  }

  pdf.save(filename);
  return { lossy };
}
