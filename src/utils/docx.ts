// Reads the text of a Word (.docx) file into the Rules editor's syntax, with no
// dependency: a .docx is a ZIP of XML parts, so this is a minimal ZIP reader
// plus a small walk over `word/document.xml`. The inflate step uses the
// browser's built-in DecompressionStream; everything else is pure.

/** Refuse to inflate more than this — a rules document is a few hundred kB of XML at most. */
const MAX_ENTRY_BYTES = 25 * 1024 * 1024;

// ─── ZIP ──────────────────────────────────────────────────────────────────────

export interface ZipEntry {
  name: string;
  /** 0 = stored, 8 = deflate. */
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  /** Offset of the entry's local file header. */
  headerOffset: number;
}

const SIG_EOCD    = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL   = 0x04034b50;

/** List a ZIP archive's entries from its central directory. Throws if `bytes` is not a ZIP. */
export function listZipEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // The end-of-central-directory record sits at the very end, after an optional comment.
  let eocd = -1;
  for (let i = bytes.length - 22, stop = Math.max(0, bytes.length - 22 - 0xffff); i >= stop; i--) {
    if (view.getUint32(i, true) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a ZIP archive.');

  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];

  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== SIG_CENTRAL) throw new Error('Corrupt ZIP directory.');
    const nameLen    = view.getUint16(p + 28, true);
    const extraLen   = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    entries.push({
      name: decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen)),
      method: view.getUint16(p + 10, true),
      compressedSize: view.getUint32(p + 20, true),
      uncompressedSize: view.getUint32(p + 24, true),
      headerOffset: view.getUint32(p + 42, true),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** The still-compressed bytes of one entry. */
function entryData(bytes: Uint8Array, entry: ZipEntry): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const h = entry.headerOffset;
  if (h + 30 > bytes.length || view.getUint32(h, true) !== SIG_LOCAL) throw new Error('Corrupt ZIP entry.');
  const start = h + 30 + view.getUint16(h + 26, true) + view.getUint16(h + 28, true);
  if (start + entry.compressedSize > bytes.length) throw new Error('Corrupt ZIP entry.');
  return bytes.subarray(start, start + entry.compressedSize);
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot open compressed files.');
  }
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_ENTRY_BYTES) { await reader.cancel(); throw new Error('File is too large.'); }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** Read one entry as text (UTF-8), or null if the archive has no entry of that name. */
export async function readZipText(bytes: Uint8Array, entries: ZipEntry[], name: string): Promise<string | null> {
  const entry = entries.find((e) => e.name === name);
  if (!entry) return null;
  if (entry.uncompressedSize > MAX_ENTRY_BYTES) throw new Error('File is too large.');
  const data = entryData(bytes, entry);
  if (entry.method !== 0 && entry.method !== 8) throw new Error('Unsupported ZIP compression.');
  const raw = entry.method === 0 ? data : await inflateRaw(data);
  return new TextDecoder().decode(raw);
}

// ─── WordprocessingML → rules text ────────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return ENTITIES[body] ?? whole;
  });
}

function attr(attrs: string, name: string): string | null {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? decodeXml(m[1] ?? m[2] ?? '') : null;
}

/** `w:val` of an on/off property such as `<w:b/>`: absent means on. */
function isOn(attrs: string): boolean {
  const v = attr(attrs, 'w:val');
  return v === null || !(v === '0' || v === 'false' || v === 'off');
}

/** Map each paragraph style id to its (always-English) style name, e.g. `Titre1` → `heading 1`. */
function readStyleNames(stylesXml: string): Map<string, string> {
  const names = new Map<string, string>();
  const STYLE = /<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g;
  let m: RegExpExecArray | null;
  while ((m = STYLE.exec(stylesXml))) {
    const id = attr(m[1], 'w:styleId');
    const name = /<w:name\b([^>]*)\/?>/.exec(m[2]);
    if (id && name) names.set(id, (attr(name[1], 'w:val') ?? '').toLowerCase());
  }
  return names;
}

interface Para {
  text: string;
  styleId: string | null;
  outline: boolean;
  isList: boolean;
  boldChars: number;
  chars: number;
}

const TAG = /<(\/?)([A-Za-z_][\w:.-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/?)>/g;

/**
 * Convert `word/document.xml` to the editor's text. Headings become `# …` —
 * recognised by style (Heading 1–9 / Title, in any Word language via
 * `styles.xml`), by outline level, or, since many documents just use bold
 * lines as headings, by a short all-bold paragraph that is not a list item.
 * Every other paragraph becomes one rule line; a table row becomes one line.
 */
export function docxXmlToRulesText(documentXml: string, stylesXml = ''): string {
  const styleNames = readStyleNames(stylesXml);
  const lines: string[] = [];

  const paras: Para[] = [];       // open paragraphs (a text box can nest one inside another)
  let runBold = false;
  let inRun = false;
  let inText = false;
  let fallbackDepth = 0;          // inside <mc:Fallback>: a duplicate of the preferred content
  let rowDepth = 0;
  let row: string[][] | null = null; // cells of the outermost open table row, each a list of paragraph texts

  const styleName = (p: Para): string =>
    (p.styleId ? styleNames.get(p.styleId) ?? p.styleId.toLowerCase() : '');

  const isHeading = (p: Para): boolean => {
    if (/^(?:heading\s*\d|title$|subtitle$)/.test(styleName(p))) return true;
    if (p.outline) return true;
    const t = p.text.trim();
    return !p.isList && p.chars > 0 && p.boldChars === p.chars && t.length <= 90 && !/[.;,]$/.test(t);
  };

  const emit = (p: Para): void => {
    const text = p.text.replace(/[ \t\u00A0]+/g, ' ').trim();
    if (!text) return;
    if (/^toc(?:\s|\d|$)/.test(styleName(p))) return; // a table of contents repeats the headings
    if (row) {
      // Inside a table: gather into the current cell; the row is written when it closes.
      row[row.length - 1]?.push(text.replace(/\n+/g, ' '));
      return;
    }
    if (isHeading(p)) {
      lines.push('', `# ${text.replace(/\n+/g, ' ').replace(/:$/, '')}`);
    } else {
      // A manual line break (Shift+Enter) inside a paragraph separates rules.
      for (const part of text.split('\n')) if (part.trim()) lines.push(part.trim());
    }
  };

  let last = 0;
  let m: RegExpExecArray | null;
  TAG.lastIndex = 0;
  while ((m = TAG.exec(documentXml))) {
    const [, closing, name, attrs, selfClosing] = m;
    const para = paras[paras.length - 1];

    // Text between the previous tag and this one counts only inside <w:t>.
    if (inText && para && fallbackDepth === 0 && m.index > last) {
      const chunk = decodeXml(documentXml.slice(last, m.index));
      para.text += chunk;
      const visible = chunk.replace(/\s/g, '').length;
      para.chars += visible;
      if (runBold) para.boldChars += visible;
    }
    last = TAG.lastIndex;

    if (name === 'mc:Fallback') {
      if (closing) fallbackDepth = Math.max(0, fallbackDepth - 1);
      else if (!selfClosing) fallbackDepth++;
      continue;
    }
    if (fallbackDepth > 0) continue;

    switch (name) {
      case 'w:p':
        if (closing) { const done = paras.pop(); if (done) emit(done); }
        else if (!selfClosing) paras.push({ text: '', styleId: null, outline: false, isList: false, boldChars: 0, chars: 0 });
        break;
      case 'w:pStyle':
        if (para && !closing) para.styleId = attr(attrs, 'w:val');
        break;
      case 'w:outlineLvl': {
        const lvl = Number(attr(attrs, 'w:val'));
        if (para && !closing && Number.isInteger(lvl) && lvl >= 0 && lvl < 9) para.outline = true;
        break;
      }
      case 'w:numPr':
        if (para && !closing) para.isList = true;
        break;
      case 'w:r':
        inRun = !closing && !selfClosing;
        runBold = false;
        break;
      case 'w:b':
        // Only a run's own bold counts; the paragraph-mark's <w:b/> sits outside any run.
        if (inRun && !closing) runBold = isOn(attrs);
        break;
      case 'w:t':
        inText = !closing && !selfClosing;
        break;
      // Only inside a run: <w:tab> also names the tab-stop settings in <w:pPr><w:tabs>.
      case 'w:tab':
        if (para && inRun && !closing) para.text += ' ';
        break;
      case 'w:br':
      case 'w:cr':
        if (para && inRun && !closing) para.text += '\n';
        break;
      case 'w:tr':
        if (closing) {
          rowDepth = Math.max(0, rowDepth - 1);
          if (rowDepth === 0 && row) {
            const cells = row.map((c) => c.join(' ')).filter(Boolean);
            row = null;
            if (cells.length) lines.push(cells.join(' — '));
          }
        } else if (!selfClosing) {
          if (rowDepth === 0) row = [];
          rowDepth++;
        }
        break;
      case 'w:tc':
        if (!closing && !selfClosing && rowDepth === 1 && row) row.push([]);
        break;
      default:
        break;
    }
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ─── Public entry point ───────────────────────────────────────────────────────

/** Extract a .docx file's body as rules text. Rejects with a readable message if it is not a Word document. */
export async function extractDocxRulesText(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const entries = listZipEntries(bytes);
  const documentXml = await readZipText(bytes, entries, 'word/document.xml');
  if (documentXml === null) throw new Error('Not a Word document.');
  const stylesXml = (await readZipText(bytes, entries, 'word/styles.xml')) ?? '';
  return docxXmlToRulesText(documentXml, stylesXml);
}
