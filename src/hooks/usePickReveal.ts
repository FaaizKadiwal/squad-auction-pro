import { useEffect, useRef, useState } from 'react';
import type { SoldPlayer } from '@/types';

/**
 * The pick that should be holding the projector right now, as its index in
 * `soldPlayers`, or -1. A pick counts as new when there is exactly one more
 * player than a moment ago; anything else (an undo, a restore, the first
 * snapshot) reveals nothing. `holdMs` is how long it holds the screen.
 */
export function usePickReveal(soldPlayers: SoldPlayer[], holdMs: number): number {
  const count = soldPlayers.length;
  const prevCount = useRef(count);
  const latestSold = useRef(soldPlayers);
  latestSold.current = soldPlayers;
  const [revealId, setRevealId] = useState<number | null>(null);

  useEffect(() => {
    const prev = prevCount.current;
    prevCount.current = count;
    if (count === prev) return;
    setRevealId(count === prev + 1 ? latestSold.current[count - 1].id : null);
  }, [count]);

  useEffect(() => {
    if (revealId === null) return;
    const timer = window.setTimeout(() => setRevealId(null), holdMs);
    return () => window.clearTimeout(timer);
  }, [revealId, holdMs]);

  // Looked up fresh each render, so a pick that is undone mid-reveal drops out.
  return revealId === null ? -1 : soldPlayers.findIndex((p) => p.id === revealId);
}
