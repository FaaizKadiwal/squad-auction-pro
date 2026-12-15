import { useMemo, useState } from 'react';
import type { ToastType } from '@/types';
import type { RuleSection, RulesDoc } from '@/types/rules';
import { getMode } from '@/constants/auction';
import { getBuiltInRules, parseRulesText } from '@/utils/rules';
import { useTournament } from '@/context/TournamentContext';
import { formatPts } from '@/utils/format';
import { fileBase } from '@/utils/export';
import { Icon } from '@/components/Icon/Icon';
import { RulesEditor } from './RulesEditor';
import styles from './RulesTab.module.css';

// ─── Themed rule list ─────────────────────────────────────────────────────────

function RuleSections({ sections }: { sections: RuleSection[] }) {
  return (
    <>
      {sections.map((section, si) => (
        <section key={si} className={styles.section} aria-label={section.title}>
          <h2 className={`${styles.sectionTitle} ${section.hl ? styles.sectionTitleHL : ''}`}>
            <Icon name={section.icon ?? 'list'} size={16} style={{ marginRight: 8, flexShrink: 0 }} />
            {section.title}
          </h2>
          <ol className={styles.ruleList}>
            {section.items.map((item, ii) => (
              <li key={ii} className={`${styles.ruleItem} ${item.hl ? styles.ruleItemHL : ''}`}>
                <span className={`${styles.ruleNum} ${item.hl ? styles.ruleNumHL : ''}`}>{ii + 1}.</span>
                <span>{item.text}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </>
  );
}

// ─── RulesTab ─────────────────────────────────────────────────────────────────

interface RulesTabProps {
  /** The organiser's own rules + whether the built-in ones are shown. Owned and persisted by App. */
  rules: RulesDoc;
  onRulesChange: (doc: RulesDoc) => void;
  onToast: (msg: string, type: ToastType) => void;
}

export function RulesTab({ rules, onRulesChange, onToast }: RulesTabProps) {
  const { config, squadSize } = useTournament();
  const isDraft = getMode(config) === 'draft';
  const formatLabel = isDraft ? 'draft' : 'auction';
  const [editing, setEditing] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const builtInAll = useMemo(() => getBuiltInRules(config), [config]);
  const own        = useMemo(() => parseRulesText(rules.text), [rules.text]);
  const builtIn    = useMemo(() => (rules.showBuiltIn ? builtInAll : []), [rules.showBuiltIn, builtInAll]);
  const sections   = useMemo(() => [...own, ...builtIn], [own, builtIn]);
  const hasOwn     = own.length > 0;
  /** Shown between the organiser's rules and the generated ones — on the page and in the PDF. */
  const groupLabel = hasOwn && builtIn.length > 0
    ? `${isDraft ? 'Draft' : 'Auction'} format — generated from the tournament settings`
    : null;

  const handleDownload = async () => {
    if (downloading || sections.length === 0) return;
    setDownloading(true);
    try {
      const subtitle = [
        isDraft
          ? `${config.totalTeams} teams · ${squadSize} draft rounds · ${config.playersPerTeam} players per squad (incl. captain)`
          : `${config.totalTeams} teams · ${formatPts(config.budget)} pts budget per team · ${config.playersPerTeam} players per squad (incl. captain)`,
        isDraft ? 'All captains must acknowledge these rules before the draft begins.' : 'All captains must acknowledge these rules before bidding begins.',
      ].join('\n');
      const filename = `${fileBase(config.tournamentName, 'tournament')}_${formatLabel}_rules.pdf`;
      // Lazy-load the PDF generator (jsPDF + its deps) only on demand so it
      // stays out of the initial bundle that loads on the projector.
      const { downloadRulesPdf } = await import('@/utils/pdf');
      const pdfSections = groupLabel
        ? [...own, { ...builtIn[0], groupLabel }, ...builtIn.slice(1)]
        : sections;
      const { lossy } = downloadRulesPdf(config.tournamentName, subtitle, pdfSections, filename, `OFFICIAL ${isDraft ? 'DRAFT' : 'AUCTION'} RULES`);
      if (lossy) {
        onToast('Some characters could not be drawn in the PDF and appear as "?" — it supports Latin-script text only.', 'warn');
      }
    } catch (err) {
      console.error('Rules PDF failed:', err);
      onToast('The PDF could not be created. Please try again.', 'warn');
    } finally {
      setDownloading(false);
    }
  };

  const body = (
    <>
      {sections.length === 0 && (
        <div className={styles.emptyNote} role="status">
          <Icon name="list" size={18} />
          <span>
            No rules to show yet. {editing ? 'Write' : 'Add'} your own rules, or turn the built-in {formatLabel} rules back on.
          </span>
        </div>
      )}

      <RuleSections sections={own} />

      {groupLabel && (
        <div className={styles.groupDivider} role="separator">
          <span>{groupLabel}</span>
        </div>
      )}

      <RuleSections sections={builtIn} />
    </>
  );

  return (
    <main
      className={`${styles.page} ${editing ? styles.pageEditing : ''}`}
      aria-label={isDraft ? 'Official draft rules' : 'Official auction rules'}
    >
      <div className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>Official {isDraft ? 'Draft' : 'Auction'} Rules</h1>
        <div className={styles.headerActions}>
          <button
            className={styles.editBtn}
            onClick={() => setEditing((v) => !v)}
            aria-pressed={editing}
          >
            {editing ? <><Icon name="check" size={14} /> Done</> : <><Icon name="pencil" size={14} /> Edit Rules</>}
          </button>
          <button
            className={styles.downloadBtn}
            onClick={handleDownload}
            disabled={downloading || sections.length === 0}
            aria-label="Download rules as PDF"
          >
            {downloading ? 'Generating...' : <><Icon name="download" size={14} /> Download PDF</>}
          </button>
        </div>
      </div>

      <p className={styles.pageSubtitle}>
        {config.tournamentName} · {config.totalTeams} teams ·{' '}
        {isDraft
          ? <>{squadSize} draft rounds</>
          : <>{formatPts(config.budget)} pts budget per team</>} ·{' '}
        {config.playersPerTeam} players per squad (incl. captain)
        <br />
        All captains must acknowledge these rules before {isDraft ? 'the draft begins' : 'bidding begins'}.
      </p>

      {editing ? (
        <div className={styles.editLayout}>
          <RulesEditor
            rules={rules}
            onRulesChange={onRulesChange}
            builtIn={builtInAll}
            formatLabel={formatLabel}
            onToast={onToast}
            onDone={() => setEditing(false)}
          />
          <div className={styles.preview} aria-label="Preview">
            <div className={styles.previewLabel}>Preview — the page and the PDF will read like this</div>
            {body}
          </div>
        </div>
      ) : (
        <>
          {!hasOwn && (
            <div className={styles.ownPrompt}>
              <span className={styles.ownPromptText}>
                {rules.showBuiltIn
                  ? <>These {formatLabel} rules are generated from your tournament settings. Add your tournament&rsquo;s own rules alongside them — write them here or upload a document.</>
                  : <>Write your tournament&rsquo;s rules here, or upload a document.</>}
              </span>
              <button className={styles.ownPromptBtn} onClick={() => setEditing(true)}>
                <Icon name="plus" size={13} /> Add your own rules
              </button>
            </div>
          )}
          {body}
        </>
      )}
    </main>
  );
}
