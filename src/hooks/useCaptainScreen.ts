import { useEffect, useMemo, useState } from 'react';
import type { Player, SoldPlayer } from '@/types';
import type { CaptainSnapshot } from '@/types/remote';
import { getCaptainView, describeCaptainTurn } from '@/utils/remote';
import type { PickAttempt } from '@/hooks/useCaptainClient';

/** The state behind the captain screen: the team's view, the half-made choice and the pick just won. */
export function useCaptainScreen(
  snapshot: CaptainSnapshot,
  teamId: number,
  attempt: PickAttempt,
  onClearAttempt: () => void,
) {
  const view = useMemo(() => getCaptainView(snapshot, teamId), [snapshot, teamId]);
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<Player | null>(null);
  const { ctx, myTurn } = view;

  // A buzz when the turn arrives, where the device supports it. Browsers refuse
  // (and log a warning) until the page has been touched once, so ask first.
  useEffect(() => {
    if (myTurn && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(200);
  }, [myTurn]);

  // The pick on the clock moved: a half-made choice belonged to the old one.
  const pickNumber = ctx?.pickNumber ?? 0;
  useEffect(() => {
    setPending(null);
    setSearch('');
  }, [pickNumber]);

  // A success message clears itself; a failure stays until dismissed.
  useEffect(() => {
    if (attempt.status !== 'done') return;
    const timer = window.setTimeout(onClearAttempt, 6000);
    return () => window.clearTimeout(timer);
  }, [attempt.status, onClearAttempt]);

  // The pick this device just made, once the organiser's screen has it.
  const wonIndex = attempt.status === 'done' ? snapshot.soldPlayers.findIndex((p) => p.id === attempt.playerId) : -1;
  const won: SoldPlayer | null = wonIndex >= 0 ? snapshot.soldPlayers[wonIndex] : null;

  return { view, ...describeCaptainTurn(view), search, setSearch, pending, setPending, won, wonIndex };
}
