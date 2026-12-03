export const filingPath = '/https://filings.example.test/issuer/quarterly';
export const freshFiling = '# Synthetic quarterly filing\n\nRevision 2 · Genève 東京\n';
export const oldOffset = Date.parse('2026-10-25T02:30:00+02:00');
export const newOffset = Date.parse('2026-10-25T02:30:00+01:00');
export const group = '/qa/fallback-hour';
export const events = [
  { eventId: 'before', message: 'ERROR earlier', timestamp: oldOffset - 1 },
  { eventId: 'first', message: 'ERROR first occurrence', timestamp: oldOffset },
  { eventId: 'other-pattern', message: 'INFO second occurrence', timestamp: newOffset },
  { eventId: 'second', message: 'ERROR second occurrence', timestamp: newOffset },
];
