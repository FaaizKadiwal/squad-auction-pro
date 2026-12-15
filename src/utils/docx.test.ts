import { describe, it, expect } from 'vitest';
import { docxXmlToRulesText, extractDocxRulesText, listZipEntries, readZipText } from '@/utils/docx';
import { parseRulesText } from '@/utils/rules';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const doc = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
const p = (text: string, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const styled = (style: string, text: string) => p(text, `<w:pStyle w:val="${style}"/>`);
const listItem = (text: string) => p(text, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>');
const bold = (text: string) => `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${text}</w:t></w:r></w:p>`;

/** A ZIP with uncompressed ("stored") entries — enough to exercise the reader without an inflater. */
function storedZip(files: Record<string, string>): Uint8Array {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBytes = enc.encode(name);
    const data = enc.encode(content);

    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);                 // version needed
    lv.setUint32(18, data.length, true);       // compressed size
    lv.setUint32(22, data.length, true);       // uncompressed size
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);            // local header offset
    central.set(nameBytes, 46);

    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }

  const cdSize = centrals.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + cdSize + 22);
  let at = 0;
  for (const part of [...locals, ...centrals, eocd]) { out.set(part, at); at += part.length; }
  return out;
}

// ─── WordprocessingML → rules text ────────────────────────────────────────────

describe('docxXmlToRulesText', () => {
  it('maps heading styles to sections and paragraphs / list items to rules', () => {
    const xml = doc([
      styled('Title', 'Summer Cup Rules'),
      styled('Heading1', 'Eligibility'),
      listItem('Register before the event.'),
      listItem('Bring ID.'),
      styled('Heading2', 'Conduct:'),
      p('Fair play at all times.'),
    ].join(''));

    expect(docxXmlToRulesText(xml)).toBe(
      '# Summer Cup Rules\n\n# Eligibility\nRegister before the event.\nBring ID.\n\n# Conduct\nFair play at all times.',
    );
    expect(parseRulesText(docxXmlToRulesText(xml)).map((s) => [s.title, s.items.length]))
      .toEqual([['Summer Cup Rules', 0], ['Eligibility', 2], ['Conduct', 1]]);
  });

  it('treats a short all-bold paragraph as a heading, but not bold inside a sentence or list', () => {
    const mixed = '<w:p><w:r><w:t xml:space="preserve">Register </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>before</w:t></w:r><w:r><w:t xml:space="preserve"> the event.</w:t></w:r></w:p>';
    const boldListItem = '<w:p><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Bold list item</w:t></w:r></w:p>';
    const boldSentence = bold('This whole sentence is bold, and ends like one.');
    const boldOff = '<w:p><w:r><w:rPr><w:b w:val="0"/></w:rPr><w:t>Not bold at all</w:t></w:r></w:p>';
    const markOnly = '<w:p><w:pPr><w:rPr><w:b/></w:rPr></w:pPr><w:r><w:t>Paragraph-mark bold only</w:t></w:r></w:p>';

    expect(docxXmlToRulesText(doc(bold('Match Rules') + mixed + boldListItem + boldSentence + boldOff + markOnly))).toBe(
      '# Match Rules\nRegister before the event.\nBold list item\nThis whole sentence is bold, and ends like one.\nNot bold at all\nParagraph-mark bold only',
    );
  });

  it('recognises headings in any Word language through styles.xml, and skips a table of contents', () => {
    const styles = '<w:styles><w:style w:type="paragraph" w:styleId="Titre1"><w:name w:val="heading 1"/></w:style>'
      + '<w:style w:type="paragraph" w:styleId="TM1"><w:name w:val="toc 1"/></w:style></w:styles>';
    const xml = doc(styled('TM1', 'Regles 2') + styled('Titre1', 'Regles') + p('Une regle.'));
    expect(docxXmlToRulesText(xml, styles)).toBe('# Regles\nUne regle.');
    // Without styles.xml the unknown style ids are just paragraphs.
    expect(docxXmlToRulesText(xml)).toBe('Regles 2\nRegles\nUne regle.');
  });

  it('honours an outline level as a heading', () => {
    expect(docxXmlToRulesText(doc(p('Fees', '<w:outlineLvl w:val="0"/>') + p('Pay on time.')))).toBe('# Fees\nPay on time.');
  });

  it('decodes entities, tabs and manual line breaks; ignores tab-stop settings', () => {
    const xml = doc(
      p('Fair play &amp; respect &#8211; always &#x2014; &lt;no exceptions&gt;')
      + '<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t></w:r></w:p>'
      + '<w:p><w:r><w:t>Line one</w:t><w:br/><w:t>Line two</w:t></w:r></w:p>',
    );
    expect(docxXmlToRulesText(xml)).toBe('Fair play & respect – always — <no exceptions>\nA B\nLine one\nLine two');
  });

  it('writes a table row as one line and skips empty paragraphs', () => {
    const row = (a: string, b: string) => `<w:tr><w:tc>${p(a)}</w:tc><w:tc>${p(b)}${p('')}</w:tc></w:tr>`;
    const xml = doc(`<w:p/>${p('   ')}<w:tbl>${row('Gold', 'Max 3')}${row('Silver', 'Max 4')}</w:tbl>`);
    expect(docxXmlToRulesText(xml)).toBe('Gold — Max 3\nSilver — Max 4');
  });

  it('reads alternate content once (the fallback copy is skipped) and ignores deleted text', () => {
    const xml = doc(
      '<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:t>Shown once</w:t></mc:Choice>'
      + '<mc:Fallback><w:t>Shown once</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p>'
      + '<w:p><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:r><w:t>kept</w:t></w:r></w:p>',
    );
    expect(docxXmlToRulesText(xml)).toBe('Shown once\nkept');
  });

  it('returns an empty string for a document with no text', () => {
    expect(docxXmlToRulesText(doc('<w:p/><w:sectPr/>'))).toBe('');
    expect(docxXmlToRulesText('')).toBe('');
  });
});

// ─── ZIP reader ───────────────────────────────────────────────────────────────

describe('zip reader', () => {
  const zip = storedZip({
    '[Content_Types].xml': '<Types/>',
    'word/document.xml': doc(styled('Heading1', 'Rules') + p('Café rule.')),
  });

  it('lists entries from the central directory', () => {
    expect(listZipEntries(zip).map((e) => [e.name, e.method])).toEqual([
      ['[Content_Types].xml', 0],
      ['word/document.xml', 0],
    ]);
  });

  it('reads a stored entry as UTF-8 text, and null for a missing one', async () => {
    const entries = listZipEntries(zip);
    expect(await readZipText(zip, entries, '[Content_Types].xml')).toBe('<Types/>');
    expect(await readZipText(zip, entries, 'word/styles.xml')).toBeNull();
  });

  it('extracts rules text from a .docx end to end', async () => {
    expect(await extractDocxRulesText(zip.buffer as ArrayBuffer)).toBe('# Rules\nCafé rule.');
  });

  it('rejects files that are not ZIP archives or not Word documents', async () => {
    expect(() => listZipEntries(new TextEncoder().encode('just some text, definitely not a zip'))).toThrow('Not a ZIP');
    expect(() => listZipEntries(new Uint8Array(0))).toThrow('Not a ZIP');
    await expect(extractDocxRulesText(storedZip({ 'hello.txt': 'hi' }).buffer as ArrayBuffer)).rejects.toThrow('Not a Word document');
  });

  it('rejects an unsupported compression method and a truncated entry', async () => {
    const odd = storedZip({ 'word/document.xml': doc(p('x')) });
    const entries = listZipEntries(odd);
    await expect(readZipText(odd, [{ ...entries[0], method: 99 }], 'word/document.xml')).rejects.toThrow('Unsupported');
    await expect(readZipText(odd, [{ ...entries[0], compressedSize: 10_000_000 }], 'word/document.xml')).rejects.toThrow('Corrupt');
  });
});
