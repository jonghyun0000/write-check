export type Genre = '일반 과제' | '보고서' | '논문' | '자기소개서' | '감상문';
export type Exclusion = 'quotes' | 'references' | 'cover' | 'toc';

export interface Options {
  genre: Genre;
  exclude: Record<Exclusion, boolean>;
  includeParagraphs: number[];
}

export interface Finding {
  kind: 'repetition' | 'source' | 'length' | 'endings' | 'flow';
  title: string;
  reason: string;
  suggestion: string;
  evidence: string;
}

export interface Sentence {
  id: string;
  paragraph: number;
  start: number;
  end: number;
  text: string;
  status: 'review' | 'clear' | 'excluded';
  excludedReason?: string;
  excludedRanges?: { start: number; end: number; reason: string }[];
  findings: Finding[];
}

export interface Report {
  text: string;
  options: Options;
  sentences: Sentence[];
  counts: {
    total: number;
    review: number;
    clear: number;
    excluded: number;
    eligible: number;
  };
  chars: number;
  version: string;
}
