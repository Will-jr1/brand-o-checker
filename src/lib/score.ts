import type { Status } from '../types';

/** Nota mínima para a peça ser considerada aprovada. */
export const SCORE_PASS = 85;
/** Nota mínima para "requer ajustes"; abaixo disso a peça é reprovada. */
export const SCORE_WARN = 65;

export const SCORE_LABEL: Record<Status, string> = {
  pass: 'Aprovada',
  warn: 'Requer ajustes',
  fail: 'Reprovada'
};

/** Única fonte de verdade para transformar nota (0–100) em status. */
export function scoreStatus(score: number): Status {
  if (score >= SCORE_PASS) return 'pass';
  if (score >= SCORE_WARN) return 'warn';
  return 'fail';
}
