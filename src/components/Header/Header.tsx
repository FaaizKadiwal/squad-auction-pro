import { useLayoutEffect, useRef } from 'react';
import type { TabId, SoldPlayer } from '@/types';
import { APP_NAME, getTabs, getMode, getTotalSlots } from '@/constants/auction';
import { formatPts } from '@/utils/format';
import { getTotalSpent } from '@/utils/auction';
import { useTournament } from '@/context/TournamentContext';
import { useFitLevel } from '@/hooks/useFitLevel';
import { Icon } from '@/components/Icon/Icon';
import styles from './Header.module.css';

// Header layouts, roomiest first — see the "Fit levels" block in Header.module.css.
const FIT_LEVELS = ['full', 'tight', 'stacked'] as const;

interface HeaderProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  soldPlayers: SoldPlayer[];
  onReset: () => void;
  onEditConfig: () => void;
  onExportBackup: () => void;
  onImportBackup: (text: string) => void;
}

export function Header({ activeTab, onTabChange, soldPlayers, onReset, onEditConfig, onExportBackup, onImportBackup }: HeaderProps) {
  const { config } = useTournament();
  const isDraft = getMode(config) === 'draft';
  const totalSpent = getTotalSpent(soldPlayers);
  const totalPlayers = getTotalSlots(config);
  const importRef = useRef<HTMLInputElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const title = config.tournamentName || APP_NAME;

  // How wide one row has to be depends on the name, the logo and the figures,
  // so the layout is chosen by measuring, not by breakpoint.
  useFitLevel(headerRef, FIT_LEVELS);

  // Publish the header's height: a panel that sticks below it (the rules
  // editor) offsets itself by it, and the two-row layout is taller.
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty('--header-h', `${el.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--header-h');
    };
  }, []);

  // Open the read-only projector view in a second window (same origin, ?mode=live).
  const handleOpenLive = () => {
    window.open(`${window.location.pathname}?mode=live`, 'cap_live_viewer');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then(onImportBackup).catch(() => onImportBackup(''));
    e.target.value = ''; // allow re-importing the same file
  };

  return (
    <header ref={headerRef} className={styles.header} role="banner">
      <div className={styles.logoWrap}>
        {config.logoBase64 ? (
          <img src={config.logoBase64} alt="Tournament logo" className={styles.logoImg} />
        ) : (
          <span className={styles.logoIcon} aria-hidden="true"><Icon name="trophy" size={24} /></span>
        )}
        <div className={styles.logoName}>
          {/* The name truncates in the two-row layout; the tooltip keeps it whole. */}
          <div className={styles.logoText} title={title}>{title}</div>
          <div className={styles.logoSub}>Tournament Management System</div>
        </div>
      </div>

      <nav className={styles.navTabs} role="navigation" aria-label="Main navigation">
        {getTabs(getMode(config)).map((tab) => (
          <button
            key={tab.id}
            className={`${styles.navTab} ${activeTab === tab.id ? styles.active : ''}`}
            onClick={() => onTabChange(tab.id)}
            aria-current={activeTab === tab.id ? 'page' : undefined}
          >
            <Icon name={tab.icon} size={14} />
            {tab.label}
          </button>
        ))}
      </nav>

      <div className={styles.statsWrap} aria-live="polite">
        <div className={styles.statItem}>
          <span className={styles.statLabel}>{isDraft ? 'Drafted' : 'Sold'}</span>
          <span key={soldPlayers.length} className={styles.statValue} style={{ color: 'var(--success)' }}>
            {soldPlayers.length} / {totalPlayers}
          </span>
        </div>
        {!isDraft && (
          <>
            <div className={styles.divider} aria-hidden="true" />
            <div className={styles.statItem}>
              <span className={styles.statLabel}>Total Spent</span>
              <span key={totalSpent} className={styles.statValue} style={{ color: 'var(--accent)' }}>
                {formatPts(totalSpent)} pts
              </span>
            </div>
          </>
        )}
      </div>

      {/* Actions — reachable at every width (unlike the stats above); on a phone
          the labels go and each button is its icon, aria-label and tooltip. */}
      <div className={styles.headerActions}>
        <button className={styles.liveBtn} onClick={handleOpenLive} aria-label="Open the live viewer in a new window" title="Open Live Viewer">
          <Icon name="monitor" size={13} />
          <span className={styles.actionLabel}>Live Viewer</span>
        </button>
        <button className={styles.iconBtn} onClick={onExportBackup} aria-label="Export a full backup" title="Export backup (JSON)">
          <Icon name="save" size={14} />
        </button>
        <button className={styles.iconBtn} onClick={() => importRef.current?.click()} aria-label="Import a backup" title="Import backup (JSON)">
          <Icon name="undo" size={14} />
        </button>
        <input ref={importRef} type="file" accept="application/json,.json" onChange={handleImportFile} style={{ display: 'none' }} aria-hidden="true" />
        <button className={styles.editConfigBtn} onClick={onEditConfig} aria-label="Edit tournament settings" title="Edit Config">
          <Icon name="pencil" size={13} />
          <span className={styles.actionLabel}>Edit Config</span>
        </button>
        <button className={styles.resetBtn} onClick={onReset} aria-label="Reset the entire tournament" title="Reset tournament">
          <Icon name="refresh" size={13} />
          <span className={styles.actionLabel}>Reset</span>
        </button>
      </div>
    </header>
  );
}
