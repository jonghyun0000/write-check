'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { defaultOptions } from '../lib/analysis';
import type { Options, Report } from '../lib/types';
import type { AdvancedResultMemory } from './AdvancedPanel';

function useWritingSession() {
  const [text, setText] = useState('');
  const [options, setOptions] = useState<Options>(defaultOptions);
  const [report, setReport] = useState<Report | null>(null);
  const [previous, setPrevious] = useState<Report | null>(null);
  const [view, setView] = useState<'edit' | 'review'>('edit');
  const [advancedMemory] = useState<AdvancedResultMemory>(() => new WeakMap());
  return {
    text,
    setText,
    options,
    setOptions,
    report,
    setReport,
    previous,
    setPrevious,
    view,
    setView,
    advancedMemory,
  };
}

const Session = createContext<ReturnType<typeof useWritingSession> | null>(
  null,
);

export function WorkspaceSession({ children }: { children: ReactNode }) {
  const session = useWritingSession();
  return <Session.Provider value={session}>{children}</Session.Provider>;
}

export function useWorkspaceSession() {
  const session = useContext(Session);
  if (!session) throw new Error('WorkspaceSession is required.');
  return session;
}
