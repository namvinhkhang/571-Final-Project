// Wording helpers: units, ranges, ordinals, chart titles and HTML escaping.
/* global d3, topojson */

import { pct0 } from './config.js';
import { S, dateWindow } from './state.js';
import { byUnit } from '../../js/data/aggregate.js';

export const unitWord = (n) => (S.unit === 'event' ? (n === 1 ? 'recall event' : 'recall events') : (n === 1 ? 'product' : 'products'));

// Shorter noun for headlines: "recalls" reads better than "recall events" in a sentence.
export const unitShort = (n) => (S.unit === 'event' ? (n === 1 ? 'recall' : 'recalls') : (n === 1 ? 'recalled product' : 'recalled products'));

export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const pctWord = (chg) => `${chg > 0 ? 'up' : 'down'} ${pct0(Math.abs(chg))}`;

export const signedPct = (chg) => `${chg > 0 ? '+' : '−'}${pct0(Math.abs(chg))}`;

export const andList = (xs) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** "TYSON FOODS, INC." -> "Tyson Foods, Inc." (only for names typed in all caps). */
export function niceName(s) {
  if (!s || s !== s.toUpperCase() || !/[A-Z]/.test(s)) return s;
  return s.toLowerCase().replace(/(^|[\s(/&-])([a-z])/g, (m, p, c) => p + c.toUpperCase())
    .replace(/\b(Llc|Usa|Us|Ltd)\b/g, (m) => m.toUpperCase());
}

export function rangePhrase() {
  const [from, to] = dateWindow();
  if (S.f.range === 'all') return 'since 2012';
  if (S.f.range === 'custom') return `from ${from} to ${to}`;
  return { 30: 'in the last 30 days', 365: 'in the last 12 months', 1825: 'in the last five years' }[S.f.range];
}

/** A chart title that states what the chart shows right now; `fallback` is used when the data cannot support a claim. */
export const setTitle = (id, text, fallback) => d3.select(id).text(text || fallback);

export const ordinal = (n) => { const t = ['th', 'st', 'nd', 'rd']; const v = n % 100; return n + (t[(v - 20) % 10] || t[v] || t[0]); };

// Every record on file, for the "X of Y" count next to the filter sentence (cached per unit).
export const totals = {};

export const totalCount = () => (totals[S.unit] ??= byUnit(S.records, S.unit).length);

/** The month (YYYY-MM) of the newest data when that month is not over yet, else null. */
export function partialMonth() {
  const [y, m, d] = S.maxDate.split('-').map(Number);
  return d < new Date(Date.UTC(y, m, 0)).getUTCDate() ? S.maxDate.slice(0, 7) : null;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
