import { useCallback, useId, useRef, useState } from 'react';
import type { ToastType } from '@/types';
import type { RuleSection, RulesDoc } from '@/types/rules';
import {
  MAX_RULES_TEXT, countRules, normaliseImportedText, parseRulesText, rulesToText,
} from '@/utils/rules';
import { Icon } from '@/components/Icon/Icon';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import styles from './RulesTab.module.css';

/** Uploads larger than this are refused before reading — a rules document is far smaller. */
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

const PLACEHOLDER = [
  '# Eligibility',
  'Every player must be registered before the event.',
  '! Late registrations are not accepted.',
  '',
  '# Conduct',
  'The organisers’ decision is final.',
].join('\n');

interface RulesEditorProps {
  rules: RulesDoc;
  onRulesChange: (doc: RulesDoc) => void;
  /** The full built-in rule set — the source for "Start from built-in rules". */
  builtIn: RuleSection[];
  /** "auction" or "draft", for the labels. */
  formatLabel: string;
  onToast: (msg: string, type: ToastType) => void;
  onDone: () => void;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Join a new block of rules onto the existing text, separated by one blank line. */
function appendText(existing: string, addition: string): string {
  return existing.trim() ? `${existing.trimEnd()}\n\n${addition}` : addition;
}

/**
 * The left-hand panel of the Rules page in edit mode. It has no draft state of
 * its own: every change goes straight to `onRulesChange` (and so to storage),
 * like the rest of the app — nothing typed here can be lost to a tab switch or
 * reload. The live preview beside it is the Rules page itself.
 */
export function RulesEditor({ rules, onRulesChange, builtIn, formatLabel, onToast, onDone }: RulesEditorProps) {
  const textId = useId();
  const hintId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [reading, setReading] = useState(false);

  const own = parseRulesText(rules.text);

  /** Append rules that came from outside the textarea, respecting the size limit. */
  const addRules = useCallback((addition: string, patch: Partial<RulesDoc> = {}): boolean => {
    const next = appendText(rules.text, addition);
    if (next.length > MAX_RULES_TEXT) {
      onToast(`That would make the rules too long (limit ${MAX_RULES_TEXT.toLocaleString()} characters).`, 'warn');
      return false;
    }
    onRulesChange({ ...rules, ...patch, text: next });
    return true;
  }, [rules, onRulesChange, onToast]);

  const handleFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // let the same file be chosen again
    if (!file) return;

    const ext = file.name.toLowerCase().split('.').pop() ?? '';
    if (ext === 'pdf') {
      onToast('A PDF can’t be read directly — open it, copy the text and paste it here, or upload the Word or text version.', 'warn');
      return;
    }
    if (ext === 'doc') {
      onToast('Old .doc files aren’t supported — save it as .docx in Word and upload that.', 'warn');
      return;
    }
    if (!['docx', 'txt', 'md', 'markdown', 'text'].includes(ext)) {
      onToast('Upload a Word (.docx), text (.txt) or Markdown (.md) file.', 'warn');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      onToast('That file is too large to be a rules document.', 'warn');
      return;
    }

    setReading(true);
    try {
      let text: string;
      if (ext === 'docx') {
        // Loaded on demand — most sessions never open a Word file.
        const { extractDocxRulesText } = await import('@/utils/docx');
        text = await extractDocxRulesText(await file.arrayBuffer());
      } else {
        text = normaliseImportedText(await file.text());
      }
      const sections = parseRulesText(text);
      const count = countRules(sections);
      if (count === 0 && sections.length === 0) {
        onToast(`No text was found in "${file.name}".`, 'warn');
        return;
      }
      if (addRules(text)) {
        onToast(`Added ${plural(count, 'rule')} in ${plural(sections.length, 'section')} from "${file.name}". Check the preview and tidy up as needed.`, 'ok');
      }
    } catch (err) {
      console.warn('Rules upload failed:', err);
      onToast(`"${file.name}" couldn’t be read. Save it again as .docx, or paste the text instead.`, 'warn');
    } finally {
      setReading(false);
    }
  }, [addRules, onToast]);

  const startFromBuiltIn = useCallback(() => {
    // Copy the generated rules in as editable text, and hide the generated copy
    // so the page doesn't show every rule twice.
    if (addRules(rulesToText(builtIn), { showBuiltIn: false })) {
      onToast(`The built-in ${formatLabel} rules are now part of your rules — edit them freely. The generated copy is hidden to avoid showing them twice.`, 'ok');
    }
  }, [addRules, builtIn, formatLabel, onToast]);

  const clearAll = useCallback(() => {
    onRulesChange({ ...rules, text: '' });
    setConfirmingClear(false);
    onToast('Your rules were cleared.', 'warn');
  }, [rules, onRulesChange, onToast]);

  const ruleCount = countRules(own);

  return (
    <section className={styles.editor} aria-label="Edit your rules">
      <div className={styles.editorHead}>
        <h2 className={styles.editorTitle}>Your Rules</h2>
        <span className={styles.editorSaved}><Icon name="check" size={12} /> Saved automatically</span>
      </div>

      <div className={styles.editorToolbar} role="group" aria-label="Rules tools">
        <button type="button" className={styles.toolBtnAccent} onClick={() => fileRef.current?.click()} disabled={reading}>
          <Icon name="upload" size={13} /> {reading ? 'Reading…' : 'Upload document'}
        </button>
        <button type="button" className={styles.toolBtn} onClick={startFromBuiltIn}>
          <Icon name="layers" size={13} /> Start from built-in rules
        </button>
        <button
          type="button"
          className={`${styles.toolBtn} ${styles.toolBtnDanger}`}
          onClick={() => setConfirmingClear(true)}
          disabled={!rules.text}
        >
          <Icon name="x" size={13} /> Clear
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".docx,.txt,.md,.markdown,.text,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={handleFile}
          style={{ display: 'none' }}
          aria-hidden="true"
          tabIndex={-1}
        />
      </div>

      <label className={styles.editorLabel} htmlFor={textId}>Rules text</label>
      <textarea
        id={textId}
        className={styles.textarea}
        value={rules.text}
        onChange={(e) => onRulesChange({ ...rules, text: e.target.value })}
        maxLength={MAX_RULES_TEXT}
        rows={18}
        spellCheck
        placeholder={PLACEHOLDER}
        aria-describedby={hintId}
      />

      <div className={styles.editorMeta} role="status" aria-live="polite">
        {own.length === 0 ? 'Nothing written yet' : `${plural(own.length, 'section')} · ${plural(ruleCount, 'rule')}`}
      </div>

      <ul id={hintId} className={styles.editorHint}>
        <li>Start a line with <code>#</code> for a section heading.</li>
        <li>Every other line is one rule — type, paste, or upload a Word, text or Markdown file.</li>
        <li>Start a line with <code>!</code> to highlight an important rule.</li>
      </ul>

      <label className={styles.toggle}>
        <input
          type="checkbox"
          checked={rules.showBuiltIn}
          onChange={(e) => onRulesChange({ ...rules, showBuiltIn: e.target.checked })}
        />
        <span>
          Also show the built-in {formatLabel} rules
          <span className={styles.toggleNote}>Generated from your tournament settings, so the figures always match.</span>
        </span>
      </label>

      <div className={styles.editorActions}>
        <button type="button" className={styles.doneBtn} onClick={onDone}>
          <Icon name="check" size={14} /> Done
        </button>
      </div>

      {confirmingClear && (
        <ConfirmDialog
          title="Clear your rules?"
          message={<>This deletes everything you wrote or uploaded ({plural(ruleCount, 'rule')}). The built-in {formatLabel} rules are not affected.</>}
          confirmLabel="Clear rules"
          tone="danger"
          onConfirm={clearAll}
          onCancel={() => setConfirmingClear(false)}
        />
      )}
    </section>
  );
}
