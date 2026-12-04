'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { defaultOptions } from '../lib/analysis';
import type { Options, Report } from '../lib/types';
import type {
  Field,
  Purpose,
  InputMethod,
  CollectionReceipt,
} from '../lib/collection-ui';
import type { AdvancedOutcome } from '../lib/run-check';

function useWritingSession() {
  const [field, setField] = useState<Field>('미선택');
  const [purpose, setPurpose] = useState<Purpose>('미선택');
  const [inputMethod, setInputMethod] = useState<InputMethod>('paste');
  const [receipt, setReceipt] = useState<CollectionReceipt | null>(null);
  const [text, setText] = useState('');
  const [reference, setReference] = useState('');
  const [options, setOptions] = useState<Options>(defaultOptions);
  const [report, setReport] = useState<Report | null>(null);
  const [previous, setPrevious] = useState<Report | null>(null);
  const [view, setView] = useState<'edit' | 'review'>('edit');
  const [advancedMemory] = useState(() => new WeakMap<Report, AdvancedOutcome>());
  return {
    text,
    setText,
    reference,
    setReference,
    options,
    setOptions,
    report,
    setReport,
    previous,
    setPrevious,
    view,
    setView,
    advancedMemory,
    purpose,
    setPurpose,
    field,
    setField,
    inputMethod,
    setInputMethod,
    receipt,
    setReceipt,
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
