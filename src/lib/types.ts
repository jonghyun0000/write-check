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

export const AI_ESTIMATE_VERSION = 'ko-deberta-v1';

// Positions use half-open UTF-16 offsets into the corresponding report.text.
export interface EstimateRange {
  start: number;
  end: number;
  chars: number;
  ai: boolean;
}

export interface EstimateCoverage {
  shortOrNonKoreanChars: number;
  unsampledChars: number;
  abstainedChars: number;
}

export type AiEstimate =
  | {
      status: 'ready';
      percent: number;
      aiChars: number;
      analyzedChars: number;
      eligibleChars: number;
      units: number;
      aiUnits: number;
      ranges?: EstimateRange[];
      coverage?: EstimateCoverage;
      version: string;
    }
  | {
      status: 'insufficient' | 'unavailable';
      eligibleChars: number;
      version: string;
    };

export interface Report {
  aiEstimate?: AiEstimate;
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
