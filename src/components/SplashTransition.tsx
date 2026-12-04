'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import styles from './SplashTransition.module.css';

const StartTransition = createContext<() => boolean>(() => true);

export function useSplashTransition() {
  return useContext(StartTransition);
}

export default function SplashTransition({
  children,
}: {
  children: ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  const cleanup = useRef<number | null>(null);

  const finish = useCallback(() => {
    if (cleanup.current !== null) window.clearTimeout(cleanup.current);
    cleanup.current = null;
    setVisible(false);
  }, []);

  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) finish();
    };
    window.addEventListener('popstate', finish);
    window.addEventListener('pagehide', finish);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('popstate', finish);
      window.removeEventListener('pagehide', finish);
      window.removeEventListener('pageshow', restore);
      if (cleanup.current !== null) window.clearTimeout(cleanup.current);
    };
  }, [finish]);

  const begin = useCallback(() => {
    if (cleanup.current !== null) return false;

    // This timer only releases the decoration and duplicate-click guard.
    // Next's link starts fetching and navigating in the same click.
    cleanup.current = window.setTimeout(finish, 720);
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      setVisible(true);
    return true;
  }, [finish]);

  return (
    <StartTransition.Provider value={begin}>
      {children}
      {visible && (
        <div
          className={styles.veil}
          data-start-transition=""
          aria-hidden="true"
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) finish();
          }}
        >
          <div className={styles.paper}>
            <i className={styles.rule} />
            <svg viewBox="0 0 64 64" fill="none" focusable="false">
              <path
                d="m12 20 8 24 11-16 6 13 15-23"
                pathLength="1"
                stroke="currentColor"
                strokeWidth="6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>
      )}
    </StartTransition.Provider>
  );
}
