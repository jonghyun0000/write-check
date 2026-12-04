export const fields = [
  '미선택',
  '인문',
  '사회',
  '교육',
  '공학',
  '자연',
  '의약',
  '예체능',
  '기타',
] as const;
export const purposes = [
  '미선택',
  'AI 문체 확인',
  '인용·표절 우려',
  '제출 전 퇴고',
  '기타',
] as const;
export type Purpose = (typeof purposes)[number];
export type Field = (typeof fields)[number];
export type FileMethod = 'pdf' | 'hwp' | 'hwpx' | 'doc' | 'docx';
export type InputMethod = 'paste' | FileMethod;
export interface CollectionReceipt {
  statistics: 'recorded' | 'unavailable' | 'skipped';
  retention: 'not_requested' | 'saved' | 'unavailable';
  expiresAt?: string;
  deletionToken?: string;
}
