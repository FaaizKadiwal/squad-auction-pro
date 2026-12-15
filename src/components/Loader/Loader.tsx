import type { ReactNode } from 'react';
import styles from './Loader.module.css';

interface LoaderProps {
  /** Diameter: a pixel number, or any CSS length such as a `clamp()`. */
  size?: number | string;
  /** Shown in the middle of the ring (an icon or a logo). */
  children?: ReactNode;
  /** Announced to screen readers; without it the loader is decorative. */
  label?: string;
}

/** The app's one waiting indicator: two arcs turning around an optional mark. */
export function Loader({ size = 64, children, label }: LoaderProps) {
  return (
    <span
      className={styles.loader}
      style={{ '--loader-size': typeof size === 'number' ? `${size}px` : size } as React.CSSProperties}
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <span className={styles.ring} />
      <span className={styles.ringInner} />
      {children && <span className={styles.mark}>{children}</span>}
    </span>
  );
}
