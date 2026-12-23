import type { Letter } from './types';

/**
 * Emotional weight is a living number.
 * - New letters start at a base weight derived from length + intensity cues
 * - Sealed letters slowly decay if left alone (acceptance)
 * - Revisiting a sealed letter without unlocking bumps weight (rumination)
 * - Unlocking and rewriting as a mirror drops weight significantly
 */

const INTENSITY_WORDS = [
  'hate', 'love', 'never', 'always', 'sorry', 'forgive', 'betray',
  'miss', 'wish', 'afraid', 'angry', 'hurt', 'broken', 'please',
  'goodbye', 'forever', 'regret', 'shame', 'proud', 'grateful',
];

export function estimateInitialWeight(body: string, title: string): number {
  const text = `${title} ${body}`.toLowerCase();
  const lenScore = Math.min(40, Math.floor(body.length / 40));
  let intensity = 0;
  for (const w of INTENSITY_WORDS) {
    if (text.includes(w)) intensity += 4;
  }
  intensity = Math.min(45, intensity);
  const exclaim = (body.match(/!/g) || []).length * 2;
  const question = (body.match(/\?/g) || []).length;
  return Math.min(100, Math.max(8, lenScore + intensity + exclaim + question));
}

export function decayWeight(letter: Letter, now = Date.now()): number {
  if (letter.status !== 'sealed' || !letter.sealedAt) return letter.weight;
  const days = (now - new Date(letter.sealedAt).getTime()) / (1000 * 60 * 60 * 24);
  const decayed = letter.weight - days * 0.6;
  return Math.max(5, Math.round(decayed * 10) / 10);
}

export function weightColor(w: number): string {
  if (w >= 75) return 'var(--weight-heavy)';
  if (w >= 45) return 'var(--weight-mid)';
  return 'var(--weight-light)';
}

export function weightLabel(w: number): string {
  if (w >= 80) return 'Heavy';
  if (w >= 55) return 'Present';
  if (w >= 30) return 'Settling';
  return 'Light';
}
