import { useEffect, useRef, useState, Fragment } from 'react';
import type { TournamentConfig, CategoryDefinition, ValidationError, Player } from '@/types';
import { APP_NAME, DEFAULT_CONFIG, getSquadSize, getTotalSlots } from '@/constants/auction';
import { normaliseConfig, validateConfig } from '@/utils/auction';
import { validateDraftConfig, getFixedPicks, getOpenRounds } from '@/utils/draft';
import { formatPts } from '@/utils/format';
import { darken, withAlpha } from '@/utils/color';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { ImageUpload } from '@/components/ImageUpload/ImageUpload';
import { Icon } from '@/components/Icon/Icon';
import styles from './ConfigScreen.module.css';

// ─── Types ────────────────────────────────────────────────────────────────────

interface ConfigScreenProps {
  mode?: 'create' | 'edit';
  initialConfig?: TournamentConfig;
  onLaunch: (config: TournamentConfig) => void;
  onSave?: (config: TournamentConfig) => void;
  onCancel?: () => void;
  hasSoldPlayers?: boolean;
  existingPlayers?: Player[];
  /** Edit mode: checks the edited settings against the sales already made (`budget` / `cat_max_{i}` errors). */
  validateEdit?: (config: TournamentConfig) => ValidationError[];
}

type Step = 1 | 2 | 3;

const STEP_LABELS: Record<Step, string> = {
  1: 'Structure',
  2: 'Categories',
  3: 'Confirm',
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getErr(errors: ValidationError[], field: string): string | undefined {
  return errors.find((e) => e.field === field)?.message;
}

// ─── Step 1: Structure ────────────────────────────────────────────────────────

interface Step1Props {
  draft: TournamentConfig;
  onChange: (partial: Partial<TournamentConfig>) => void;
  errors: ValidationError[];
  lockStructural: boolean;
}

function Step1({ draft, onChange, errors, lockStructural }: Step1Props) {
  const squadSize = getSquadSize(draft);

  return (
    <div>
      <h2 className={styles.stepTitle}>Tournament Structure</h2>
      <p className={styles.stepDesc}>
        Choose the format, then define the size of your tournament. These settings apply globally to all teams.
      </p>

      {/* Mode selector — auction (bidding) vs draft (turn-based picking) */}
      <div className={styles.modeToggle} role="group" aria-label="Tournament format">
        <button
          type="button"
          className={`${styles.modeBtn} ${draft.mode !== 'draft' ? styles.modeBtnActive : ''}`}
          onClick={() => onChange({ mode: 'auction' })}
          disabled={lockStructural}
          aria-pressed={draft.mode !== 'draft'}
        >
          <Icon name="gavel" size={18} />
          <span className={styles.modeName}>Auction</span>
          <span className={styles.modeDesc}>Teams bid points to buy players</span>
        </button>
        <button
          type="button"
          className={`${styles.modeBtn} ${draft.mode === 'draft' ? styles.modeBtnActive : ''}`}
          onClick={() => onChange({ mode: 'draft' })}
          disabled={lockStructural}
          aria-pressed={draft.mode === 'draft'}
        >
          <Icon name="users" size={18} />
          <span className={styles.modeName}>Draft</span>
          <span className={styles.modeDesc}>Teams pick players in turns — no bidding</span>
        </button>
      </div>
      {lockStructural && <p className={styles.hintLocked} style={{ marginTop: -8, marginBottom: 12 }}>Format is locked once players are acquired.</p>}

      <div className={styles.formGrid}>
        <div className={`${styles.formGroup} ${styles.formGroupFull} ${styles.logoRow}`}>
          <div className={styles.logoCol}>
            <ImageUpload
              value={draft.logoBase64}
              onChange={(v) => onChange({ logoBase64: v })}
              label="Tournament Logo"
              size={72}
              circle={false}
              maxDim={600}
              placeholder={<Icon name="trophy" size={28} />}
            />
          </div>
          <div className={styles.nameCol}>
            <label className={styles.label}>Tournament Name</label>
            <input
              className={styles.input}
              value={draft.tournamentName}
              maxLength={60}
              placeholder="e.g. Community Premier League 2026"
              onChange={(e) => onChange({ tournamentName: e.target.value })}
            />
          </div>
        </div>

        <div className={styles.formGroup}>
          <label className={styles.label}>Total Teams</label>
          <div className={`${styles.catStepper} ${lockStructural ? styles.catStepperDisabled : ''} ${getErr(errors, 'totalTeams') ? styles.catStepperError : ''}`}>
            <button type="button" className={styles.catStepBtn}
              onClick={() => onChange({ totalTeams: Math.max(2, draft.totalTeams - 1) })}
              aria-label="Decrease teams" disabled={lockStructural || draft.totalTeams <= 2}
            ><Icon name="minus" size={11} /></button>
            <span className={styles.catStepVal}>{draft.totalTeams}</span>
            <button type="button" className={styles.catStepBtn}
              onClick={() => onChange({ totalTeams: Math.min(20, draft.totalTeams + 1) })}
              aria-label="Increase teams" disabled={lockStructural || draft.totalTeams >= 20}
            ><Icon name="plus" size={11} /></button>
          </div>
          {getErr(errors, 'totalTeams')
            ? <span className={styles.fieldError}>{getErr(errors, 'totalTeams')}</span>
            : lockStructural
              ? <span className={styles.hintLocked}>Locked — players have been sold</span>
              : <span className={styles.hint}>Min 2 · Max 20 teams</span>
          }
        </div>

        <div className={styles.formGroup}>
          <label className={styles.label}>Players per Team (incl. Captain)</label>
          <div className={`${styles.catStepper} ${lockStructural ? styles.catStepperDisabled : ''} ${getErr(errors, 'playersPerTeam') ? styles.catStepperError : ''}`}>
            <button type="button" className={styles.catStepBtn}
              onClick={() => onChange({ playersPerTeam: Math.max(3, draft.playersPerTeam - 1) })}
              aria-label="Decrease players per team" disabled={lockStructural || draft.playersPerTeam <= 3}
            ><Icon name="minus" size={11} /></button>
            <span className={styles.catStepVal}>{draft.playersPerTeam}</span>
            <button type="button" className={styles.catStepBtn}
              onClick={() => onChange({ playersPerTeam: Math.min(15, draft.playersPerTeam + 1) })}
              aria-label="Increase players per team" disabled={lockStructural || draft.playersPerTeam >= 15}
            ><Icon name="plus" size={11} /></button>
          </div>
          {getErr(errors, 'playersPerTeam')
            ? <span className={styles.fieldError}>{getErr(errors, 'playersPerTeam')}</span>
            : lockStructural
              ? <span className={styles.hintLocked}>Locked — players have been sold</span>
              : <span className={styles.hint}>
                  1 captain + {squadSize} {draft.mode === 'draft' ? 'draft' : 'auction'} pick{squadSize !== 1 ? 's' : ''}
                </span>
          }
        </div>

        {draft.mode !== 'draft' && (<>
        <div className={styles.formGroup}>
          <label className={styles.label}>Budget per Team (pts)</label>
          <div className={`${styles.catStepper} ${getErr(errors, 'budget') ? styles.catStepperError : ''}`}>
            <button type="button" className={styles.catStepBtn}
              onClick={() => onChange({ budget: Math.max(100, draft.budget - 500) })}
              aria-label="Decrease budget" disabled={draft.budget <= 100}
            ><Icon name="minus" size={11} /></button>
            <input
              type="number" min={100}
              className={styles.catStepInput}
              value={draft.budget}
              onChange={(e) => onChange({ budget: Number(e.target.value) })}
              aria-label="Budget per team in points"
            />
            <button type="button" className={styles.catStepBtn}
              onClick={() => onChange({ budget: draft.budget + 500 })}
              aria-label="Increase budget"
            ><Icon name="plus" size={11} /></button>
          </div>
          {getErr(errors, 'budget')
            ? <span className={styles.fieldError}>{getErr(errors, 'budget')}</span>
            : <span className={styles.hint}>Points each captain has to spend · ±500 per click</span>
          }
        </div>

        <div className={styles.formGroup}>
          <label className={styles.label}>Min Reserve per Remaining Slot (pts)</label>
          <div className={`${styles.catStepper} ${getErr(errors, 'minBidReserve') ? styles.catStepperError : ''}`}>
            <button type="button" className={styles.catStepBtn}
              onClick={() => onChange({ minBidReserve: Math.max(0, draft.minBidReserve - 20) })}
              aria-label="Decrease minimum reserve" disabled={draft.minBidReserve <= 0}
            ><Icon name="minus" size={11} /></button>
            <input
              type="number" min={0}
              className={styles.catStepInput}
              value={draft.minBidReserve}
              onChange={(e) => onChange({ minBidReserve: Number(e.target.value) })}
              aria-label="Minimum bid reserve per slot"
            />
            <button type="button" className={styles.catStepBtn}
              onClick={() => onChange({ minBidReserve: draft.minBidReserve + 20 })}
              aria-label="Increase minimum reserve"
            ><Icon name="plus" size={11} /></button>
          </div>
          {getErr(errors, 'minBidReserve')
            ? <span className={styles.fieldError}>{getErr(errors, 'minBidReserve')}</span>
            : <span className={styles.hint}>Bid cap reserve · 0 = no minimum hold-back · ±20 per click</span>
          }
        </div>
        </>)}
      </div>
    </div>
  );
}

// ─── Category Helpers ─────────────────────────────────────────────────────────

function blankCategory(): CategoryDefinition {
  return { name: '', color: '#888888', bgColor: '#151515', min: 0, max: 0, draftCount: 0 };
}

// ─── Step 2: Custom Categories ───────────────────────────────────────────────

interface Step2Props {
  draft: TournamentConfig;
  onChange: (partial: Partial<TournamentConfig>) => void;
  errors: ValidationError[];
  setErrors: (errors: ValidationError[]) => void;
  existingPlayers?: Player[];
  lockStructural?: boolean;
}

function Step2({ draft, onChange, errors, setErrors, existingPlayers, lockStructural = false }: Step2Props) {
  const squadSize = getSquadSize(draft);
  const cats = draft.categories;
  const fixedPicks = getFixedPicks(draft);
  const openRounds = getOpenRounds(draft);
  // In an in-progress draft, changing pick counts or category order would desync
  // the generated schedule from picks already made, so lock those controls.
  const lockDraftStructure = draft.mode === 'draft' && lockStructural;

  function updateCat(index: number, partial: Partial<CategoryDefinition>) {
    const updated = cats.map((c, i) => {
      if (i !== index) return c;
      const merged = { ...c, ...partial };
      // Auto-derive a dark badge bgColor when the colour changes
      if (partial.color) merged.bgColor = darken(partial.color, 0.16);
      return merged;
    });
    onChange({ categories: updated });
  }

  function addCategory() {
    onChange({ categories: [...cats, blankCategory()] });
  }

  function removeCategory(index: number) {
    const catName = cats[index].name;
    if (existingPlayers && catName) {
      const count = existingPlayers.filter((p) => p.category === catName).length;
      if (count > 0) {
        setErrors([{ field: `cat_name_${index}`, message: `Cannot remove — ${count} player${count !== 1 ? 's' : ''} assigned to this category.` }]);
        return;
      }
    }
    onChange({ categories: cats.filter((_, i) => i !== index) });
  }

  function moveCategory(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= cats.length) return;
    const updated = [...cats];
    [updated[index], updated[target]] = [updated[target], updated[index]];
    onChange({ categories: updated });
  }

  const catErr = getErr(errors, 'categories');

  return (
    <div>
      <h2 className={styles.stepTitle}>Player Categories</h2>
      <p className={styles.stepDesc}>
        {draft.mode === 'draft'
          ? <>Define tiers from highest to lowest, and how many players every team is guaranteed from each. Rounds run tier by tier. Any of the {squadSize} picks you leave over become open rounds at the end, where a team may take any player left — use them when a tier doesn't divide evenly between {draft.totalTeams} teams.</>
          : <>Define tiers from highest to lowest. Unsold players demote to the next tier; the lowest-tier unsold players get their base price halved. Set max to 0 for no limit (capped by squad size of {squadSize}).</>}
      </p>

      {draft.mode === 'draft' && (() => {
        const ok = fixedPicks <= squadSize;
        return (
          <div className={`${styles.draftTotal} ${ok ? styles.draftTotalOk : styles.draftTotalBad}`} role="status">
            <Icon name={ok ? 'check-circle' : 'alert-triangle'} size={14} />
            Picks per team: {!ok
              ? `${fixedPicks} / ${squadSize} — lower one or more tiers`
              : openRounds === 0
                ? `${fixedPicks} / ${squadSize}`
                : `${fixedPicks} from the tiers + ${openRounds} open round${openRounds !== 1 ? 's' : ''} = ${squadSize}`}
          </div>
        );
      })()}

      {catErr && <div className={styles.fieldError} style={{ marginBottom: 12 }}>{catErr}</div>}
      {getErr(errors, 'draftCount') && <div className={styles.fieldError} style={{ marginBottom: 12 }}>{getErr(errors, 'draftCount')}</div>}

      <div className={styles.catList}>
        {cats.map((cat, i) => {
          const nameErr = getErr(errors, `cat_name_${i}`);
          const maxErr  = getErr(errors, `cat_max_${i}`);
          return (
            <div key={i} className={styles.catCard} style={{ borderColor: withAlpha(cat.color, 0.25) }}>
              <div className={styles.catCardHeader}>
                <div className={styles.catTierBadge} style={{ background: cat.bgColor, color: cat.color, borderColor: withAlpha(cat.color, 0.19) }}>
                  Tier {i + 1}
                </div>
                <div className={styles.catActions}>
                  <button
                    type="button"
                    className={styles.catArrowBtn}
                    disabled={i === 0 || lockDraftStructure}
                    onClick={() => moveCategory(i, -1)}
                    aria-label="Move up"
                  >↑</button>
                  <button
                    type="button"
                    className={styles.catArrowBtn}
                    disabled={i === cats.length - 1 || lockDraftStructure}
                    onClick={() => moveCategory(i, 1)}
                    aria-label="Move down"
                  >↓</button>
                  {cats.length > 1 && !lockDraftStructure && (
                    <button
                      type="button"
                      className={styles.catRemoveBtn}
                      onClick={() => removeCategory(i)}
                      aria-label={`Remove ${cat.name || 'category'}`}
                    >×</button>
                  )}
                </div>
              </div>

              <div className={`${styles.catFields} ${draft.mode === 'draft' ? styles.catFieldsDraft : ''}`}>
                <div className={styles.catFieldName}>
                  <label className={styles.label}>Name</label>
                  <input
                    className={`${styles.input} ${nameErr ? styles.inputError : ''}`}
                    value={cat.name}
                    maxLength={30}
                    placeholder="e.g. Gold"
                    onChange={(e) => updateCat(i, { name: e.target.value })}
                  />
                  {nameErr && <span className={styles.fieldError}>{nameErr}</span>}
                </div>

                <div className={styles.catFieldColor}>
                  <label className={styles.label}>Color</label>
                  <input
                    type="color"
                    className={styles.colorInput}
                    value={cat.color}
                    title="Category color"
                    onChange={(e) => updateCat(i, { color: e.target.value })}
                  />
                </div>

                {draft.mode === 'draft' ? (
                  <div className={styles.catFieldNum}>
                    <label className={styles.label}>Picks/Team</label>
                    <div className={styles.catStepper}>
                      <button type="button" className={styles.catStepBtn}
                        onClick={() => updateCat(i, { draftCount: Math.max(0, cat.draftCount - 1) })}
                        aria-label="Decrease picks per team" disabled={cat.draftCount <= 0 || lockDraftStructure}
                      ><Icon name="minus" size={10} /></button>
                      <span className={styles.catStepVal}>{cat.draftCount}</span>
                      <button type="button" className={styles.catStepBtn}
                        onClick={() => updateCat(i, { draftCount: Math.min(squadSize, cat.draftCount + 1) })}
                        aria-label="Increase picks per team" disabled={cat.draftCount >= squadSize || lockDraftStructure}
                      ><Icon name="plus" size={10} /></button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className={styles.catFieldNum}>
                      <label className={styles.label}>Min</label>
                      <div className={styles.catStepper}>
                        <button type="button" className={styles.catStepBtn}
                          onClick={() => updateCat(i, { min: Math.max(0, cat.min - 1) })}
                          aria-label="Decrease minimum" disabled={cat.min <= 0}
                        ><Icon name="minus" size={10} /></button>
                        <span className={styles.catStepVal}>{cat.min}</span>
                        <button type="button" className={styles.catStepBtn}
                          onClick={() => updateCat(i, { min: Math.min(squadSize, cat.min + 1) })}
                          aria-label="Increase minimum" disabled={cat.min >= squadSize}
                        ><Icon name="plus" size={10} /></button>
                      </div>
                    </div>

                    <div className={styles.catFieldNum}>
                      <label className={styles.label}>Max</label>
                      <div className={`${styles.catStepper} ${maxErr ? styles.catStepperError : ''}`}>
                        <button type="button" className={styles.catStepBtn}
                          onClick={() => updateCat(i, { max: Math.max(0, cat.max - 1) })}
                          aria-label="Decrease maximum" disabled={cat.max <= 0}
                        ><Icon name="minus" size={10} /></button>
                        <span className={styles.catStepVal}>{cat.max}</span>
                        <button type="button" className={styles.catStepBtn}
                          onClick={() => updateCat(i, { max: Math.min(squadSize, cat.max + 1) })}
                          aria-label="Increase maximum" disabled={cat.max >= squadSize}
                        ><Icon name="plus" size={10} /></button>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {maxErr ? (
                <span className={styles.fieldError}>{maxErr}</span>
              ) : (
                <span className={styles.hint}>
                  {draft.mode === 'draft'
                    ? openRounds > 0
                      ? `Each team drafts at least ${cat.draftCount} from this tier (${cat.draftCount * draft.totalTeams} needed) — more in open rounds`
                      : `Each team drafts exactly ${cat.draftCount} from this tier (${cat.draftCount * draft.totalTeams} needed)`
                    : <>
                        {cat.min > 0 ? `Min ${cat.min}` : 'No minimum'}
                        {' · '}
                        {cat.max > 0 ? `Max ${cat.max} per team` : 'No limit'}
                      </>}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {!lockDraftStructure && <button type="button" className={styles.addCatBtn} onClick={addCategory}>+ Add Category</button>}

      <div style={{ marginTop: 16, padding: '12px 16px', background: 'var(--surface2)', borderRadius: 10, fontSize: 13, color: 'var(--muted)', lineHeight: 1.6 }}>
        {draft.mode === 'draft'
          ? <>Tier order matters — the draft runs tier by tier, from the top of this list down, with any open rounds last.</>
          : <>Tier order matters — unsold players demote down the list. The lowest tier's unsold players
              get their base price halved instead of being removed.</>}
      </div>
    </div>
  );
}

// ─── Step 3: Confirm ─────────────────────────────────────────────────────────

interface Step3Props {
  draft: TournamentConfig;
  mode: 'create' | 'edit';
}

function Step3({ draft, mode }: Step3Props) {
  const squadSize  = getSquadSize(draft);
  const totalSlots = getTotalSlots(draft);
  const totalPot   = draft.totalTeams * draft.budget;
  const openRounds = draft.mode === 'draft' ? getOpenRounds(draft) : 0;

  const summaryItems = [
    { label: 'Format',         value: draft.mode === 'draft' ? 'Draft' : 'Auction' },
    { label: 'Tournament',     value: draft.tournamentName || '—' },
    { label: 'Teams',          value: String(draft.totalTeams) },
    { label: 'Squad Size',     value: `${draft.playersPerTeam} (1 captain + ${squadSize} picks)` },
    { label: 'Total Slots',    value: String(totalSlots) },
    ...(draft.mode === 'draft'
      ? [
          { label: 'Rounds',      value: openRounds > 0 ? `${squadSize} (${openRounds} open)` : String(squadSize) },
          { label: 'Total Picks', value: String(totalSlots) },
        ]
      : [
          { label: 'Budget / Team', value: `${formatPts(draft.budget)} pts` },
          { label: 'Total Pot',     value: `${formatPts(totalPot)} pts` },
          { label: 'Min Reserve',   value: `${draft.minBidReserve} pts / slot` },
        ]),
    { label: 'Categories',     value: `${draft.categories.length} tiers` },
  ];

  return (
    <div>
      <h2 className={styles.stepTitle}>{mode === 'edit' ? 'Review Changes' : 'Confirm & Launch'}</h2>
      <p className={styles.stepDesc}>
        {mode === 'edit'
          ? 'Review your updated settings below. Click "Save Changes" to apply without resetting teams or players.'
          : 'Review your tournament settings below. Once launched you will move to the Setup page to enter team details and add players.'
        }
      </p>

      <div className={styles.summaryGrid}>
        {summaryItems.map((item) => (
          <div key={item.label} className={styles.summaryCard}>
            <div className={styles.summaryCardTitle}>{item.label}</div>
            <div className={styles.summaryCardValue} style={{ fontSize: item.value.length > 14 ? 14 : 20, paddingTop: 4 }}>
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {/* Dynamic category summary */}
      <div className={styles.catSummaryRow}>
        {draft.categories.map((cat, i) => (
          <div key={i} className={styles.catSummaryChip} style={{ borderColor: withAlpha(cat.color, 0.25), color: cat.color }}>
            <span className={styles.catSummaryDot} style={{ background: cat.color }} />
            <span className={styles.catSummaryName}>{cat.name}</span>
            <span className={styles.catSummaryLimits}>
              {draft.mode === 'draft'
                ? `${openRounds > 0 ? 'at least ' : '×'}${cat.draftCount} per team`
                : <>
                    {cat.min > 0 ? `min ${cat.min}` : ''}
                    {cat.min > 0 && cat.max > 0 ? ' · ' : ''}
                    {cat.max > 0 ? `max ${cat.max}` : cat.min === 0 ? 'no limit' : ''}
                  </>}
            </span>
          </div>
        ))}
      </div>

      <div className={styles.confirmNote}>
        {mode === 'edit'
          ? 'Your teams, players, and history will be preserved. Category renames will propagate to existing players.'
          : draft.mode === 'draft'
            ? 'After launching, add teams and players, then run the draft: shuffle the pick order, review the fairness preview, and pick players round by round. All data is auto-saved — a refresh won\'t lose progress.'
            : 'After launching, you can add teams, upload logos and photos, add players with their base prices, then start the live auction. All data is auto-saved — a refresh won\'t lose progress.'
        }
      </div>
    </div>
  );
}

// ─── ConfigScreen ─────────────────────────────────────────────────────────────

export function ConfigScreen({
  mode = 'create',
  initialConfig,
  onLaunch,
  onSave,
  onCancel,
  hasSoldPlayers = false,
  existingPlayers,
  validateEdit,
}: ConfigScreenProps) {
  const [step, setStep]   = useState<Step>(1);
  const [draft, setDraft] = useState<TournamentConfig>(
    initialConfig ? { ...initialConfig } : { ...DEFAULT_CONFIG }
  );
  const [errors, setErrors] = useState<ValidationError[]>([]);

  const isEdit = mode === 'edit';
  // Trap focus in the wizard panel; Escape closes only the edit overlay
  // (the first-launch wizard has nothing to fall back to).
  const panelRef = useFocusTrap<HTMLDivElement>(isEdit ? onCancel : undefined);

  // The step body scrolls, so a refused "Next" can leave its message below the
  // fold. Bring the first one into view — the click must never look like it did nothing.
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (errors.length === 0) return;
    bodyRef.current?.querySelector(`.${styles.fieldError}`)?.scrollIntoView({ block: 'center' });
  }, [errors]);

  function updateDraft(partial: Partial<TournamentConfig>) {
    setDraft((d) => ({ ...d, ...partial }));
    setErrors([]);
  }

  /** Edit mode only: what the sales already made rule out (a budget or category max set too low). */
  function getEditErrors(): ValidationError[] {
    return isEdit && validateEdit ? validateEdit(normaliseConfig(draft)) : [];
  }

  function handleNext() {
    if (step === 1) {
      let errs = validateConfig(draft.totalTeams, draft.playersPerTeam, draft.budget, draft.minBidReserve);
      // Draft mode has no budget/reserve fields, so ignore those checks.
      if (draft.mode === 'draft') errs = errs.filter((e) => e.field === 'totalTeams' || e.field === 'playersPerTeam');
      if (errs.length === 0) errs = getEditErrors().filter((e) => e.field === 'budget');
      if (errs.length) { setErrors(errs); return; }
    }
    if (step === 2) {
      const errs: ValidationError[] = [];
      if (draft.categories.length === 0) {
        errs.push({ field: 'categories', message: 'At least one category is required.' });
      }
      const names = new Set<string>();
      draft.categories.forEach((cat, i) => {
        const trimmed = cat.name.trim();
        if (!trimmed) {
          errs.push({ field: `cat_name_${i}`, message: 'Name is required.' });
        } else if (names.has(trimmed.toLowerCase())) {
          errs.push({ field: `cat_name_${i}`, message: 'Duplicate name.' });
        } else {
          names.add(trimmed.toLowerCase());
        }
        if (draft.mode !== 'draft' && cat.max > 0 && cat.min > cat.max) {
          errs.push({ field: `cat_name_${i}`, message: 'Min cannot exceed max.' });
        }
      });
      if (draft.mode === 'draft') errs.push(...validateDraftConfig(draft));
      errs.push(...getEditErrors().filter((e) => e.field.startsWith('cat_max_')));
      if (errs.length) { setErrors(errs); return; }
    }
    setStep((s) => Math.min(3, s + 1) as Step);
  }

  function handleBack() {
    setStep((s) => Math.max(1, s - 1) as Step);
    setErrors([]);
  }

  function handleFinish() {
    // Names are saved without stray spaces around them — a category called
    // "Gold " would not match "Gold" anywhere else.
    const clean = normaliseConfig(draft);
    if (isEdit) {
      onSave?.(clean);
    } else {
      onLaunch(clean);
    }
  }

  return (
    <div className={styles.overlay}>
      <div ref={panelRef} className={styles.panel} role="dialog" aria-modal="true" aria-label={isEdit ? 'Edit tournament settings' : 'Tournament configuration'}>

        {/* Header */}
        <div className={styles.panelHeader}>
          <span className={styles.logo} aria-hidden="true"><Icon name="trophy" size={28} /></span>
          <div className={styles.titleBlock}>
            <div className={styles.appTitle}>{APP_NAME}</div>
            <div className={styles.appSub}>{isEdit ? 'Edit Tournament Settings' : 'Tournament Setup Wizard'}</div>
          </div>
          {isEdit && onCancel && (
            <button className={styles.closeBtn} onClick={onCancel} aria-label="Close editor"><Icon name="x" size={14} /></button>
          )}
        </div>

        {/* Step indicators */}
        <div className={styles.steps} aria-label="Setup progress">
          {([1, 2, 3] as Step[]).map((s, i) => (
            <Fragment key={s}>
              {i > 0 && (
                <div className={`${styles.stepLine} ${step > s - 1 ? styles.stepLineDone : ''}`} aria-hidden="true" />
              )}
              <div className={styles.step}>
                <div className={`${styles.stepDot} ${step === s ? styles.stepDotActive : step > s ? styles.stepDotDone : ''}`}>
                  {step > s ? <Icon name="check" size={12} /> : s}
                </div>
                <span className={`${styles.stepLabel} ${step === s ? styles.stepLabelActive : step > s ? styles.stepLabelDone : ''}`}>
                  {STEP_LABELS[s]}
                </span>
              </div>
            </Fragment>
          ))}
        </div>

        {/* Body */}
        <div ref={bodyRef} className={styles.body}>
          {step === 1 && (
            <Step1
              draft={draft}
              onChange={updateDraft}
              errors={errors}
              lockStructural={isEdit && hasSoldPlayers}
            />
          )}
          {step === 2 && (
            <Step2
              draft={draft}
              onChange={updateDraft}
              errors={errors}
              setErrors={setErrors}
              existingPlayers={existingPlayers}
              lockStructural={isEdit && hasSoldPlayers}
            />
          )}
          {step === 3 && <Step3 draft={draft} mode={mode} />}
        </div>

        {/* Footer */}
        <div className={styles.footer}>
          {step > 1
            ? <button className={styles.btnBack} onClick={handleBack}>← Back</button>
            : isEdit && onCancel
              ? <button className={styles.btnBack} onClick={onCancel}>Cancel</button>
              : <div />
          }
          {step < 3
            ? <button className={styles.btnNext} onClick={handleNext}>Next →</button>
            : <button className={styles.btnLaunch} onClick={handleFinish}>
                {isEdit ? <><Icon name="save" size={14} /> Save Changes</> : <><Icon name="rocket" size={14} /> Launch Tournament</>}
              </button>
          }
        </div>
      </div>
    </div>
  );
}
