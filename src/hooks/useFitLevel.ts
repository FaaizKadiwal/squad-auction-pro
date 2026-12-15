import { useLayoutEffect, type RefObject } from 'react';

/**
 * Picks the roomiest layout a container's content fits in — for a row whose
 * needed width depends on its content (a name, a logo, live figures), where no
 * fixed breakpoint can be right.
 *
 * `levels` runs from roomiest to most compact. Each one is applied in turn as a
 * `data-fit` attribute and the first that does not overflow horizontally is
 * kept; the last is the fallback and must be styled so it can never overflow
 * (wrap or truncate). The stylesheet gives each level its layout:
 * `.bar[data-fit='stacked'] { … }`.
 *
 * It measures before the first paint and again whenever the container or one of
 * its direct children changes size (window resize, fonts arriving, new content).
 * For that to see every content change, style the children to be content-sized
 * at every level — a stretched child keeps its size when its content shrinks.
 *
 * - `levels` must be a stable reference (a module constant).
 * - The attribute is set on the element directly: don't render `data-fit` from React.
 * - Don't hang transitions on a property that changes with the level — the
 *   measurement would read the transition's start value.
 */
export function useFitLevel<T extends HTMLElement>(ref: RefObject<T>, levels: readonly string[]): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || levels.length === 0) return;

    const measure = () => {
      for (const level of levels) {
        el.setAttribute('data-fit', level);
        if (el.scrollWidth <= el.clientWidth) break;
      }
    };
    measure();

    // Re-measure on the next frame, not inside the observer callback: changing
    // the layout there re-triggers the observer within the same frame.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    });
    observer.observe(el);
    for (const child of Array.from(el.children)) observer.observe(child);

    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      el.removeAttribute('data-fit');
    };
  }, [ref, levels]);
}
