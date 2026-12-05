// Cleaning and derived attributes. Pure functions only — no I/O — so the same code
// runs in the Node build script, in the browser, and in the unit tests.

import {
  STATES, US_STATE_CODES, NAME_TO_CODE, AMBIGUOUS_CODES, NATIONWIDE_RE, INTERNATIONAL_RE,
  NEGATED_INTERNATIONAL_RE, CAUSE_RULES, ALLERGEN_RULES, ALLERGEN_TRIGGER, CATEGORY_RULES,
  INGREDIENT_TERMS, NORS_PATHOGEN_RULES,
} from './constants.js';

const MS_PER_DAY = 86_400_000;

// ---------------------------------------------------------------- dates

/** "20160808" | "2016-08-08" | "08/08/2016" → "2016-08-08" (ISO date string) or null. */
export function parseDate(value) {
  if (value == null) return null;
  const s = String(value).trim();
  if (!s) return null;
  let y, m, d;
  let match;
  if ((match = s.match(/^(\d{4})(\d{2})(\d{2})$/))) [, y, m, d] = match;
  else if ((match = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) [, y, m, d] = match;
  else if ((match = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [, m, d, y] = match;
  else {
    const t = Date.parse(s);
    if (Number.isNaN(t)) return null;
    return new Date(t).toISOString().slice(0, 10);
  }
  const date = new Date(Date.UTC(+y, +m - 1, +d));
  // Reject roll-over dates such as 2020-02-31.
  if (date.getUTCFullYear() !== +y || date.getUTCMonth() !== +m - 1 || date.getUTCDate() !== +d) return null;
  return date.toISOString().slice(0, 10);
}

/** Whole days between two ISO dates (b − a), or null if either is missing. */
export function daysBetween(a, b) {
  if (!a || !b) return null;
  return Math.round((Date.parse(b) - Date.parse(a)) / MS_PER_DAY);
}

/** "2024-03-15" → "20240315" (openFDA query format). */
export function toFdaDate(iso) {
  return iso.replaceAll('-', '');
}

// ---------------------------------------------------------------- classification / status

/** "Class I" | "Class II" | "Class III" | "1" → 1 | 2 | 3 | null. Lower = more severe. */
export function parseClassification(value) {
  if (value == null) return null;
  const s = String(value).trim().toUpperCase();
  const m = s.match(/\b(III|II|I|[123])\b\s*$/) || s.match(/CLASS\s*(III|II|I|[123])/);
  if (!m) return null;
  return { I: 1, II: 2, III: 3, 1: 1, 2: 2, 3: 3 }[m[1]] ?? null;
}

/** Normalizes status into one of: Ongoing, Pending, Completed, Terminated, Unknown. */
export function normalizeStatus(value) {
  const s = String(value ?? '').trim().toLowerCase();
  if (!s) return 'Unknown';
  if (s.startsWith('on') || s === 'active' || s === 'open') return 'Ongoing';
  if (s.startsWith('pend')) return 'Pending';
  if (s.startsWith('compl')) return 'Completed';
  if (s.startsWith('term') || s === 'closed') return 'Terminated';
  return 'Unknown';
}

export const OPEN_STATUSES = new Set(['Ongoing', 'Pending']);

// ---------------------------------------------------------------- distribution → states

/**
 * Parses free-text distribution_pattern into a set of US states.
 * Handles abbreviations, full names, "Nationwide", DC, and the common
 * all-caps problem where "IN", "OR", "ME" are words rather than states.
 * @returns {{states: string[], nationwide: boolean, international: boolean}}
 */
export function parseDistribution(text) {
  const raw = String(text ?? '');
  const result = { states: [], nationwide: false, international: false };
  if (!raw.trim()) return result;

  const found = new Set();
  if (NATIONWIDE_RE.test(raw)) result.nationwide = true;
  // "New Mexico" must not count as Mexico, and "No foreign accounts" is not international.
  const forIntl = raw.replace(/\bnew\s+mexico\b/gi, ' ').replace(NEGATED_INTERNATIONAL_RE, ' ');
  if (INTERNATIONAL_RE.test(forIntl)) result.international = true;

  // Remove "U.S." / "USA" so the "US" token can't be misread; handle P.R. and D.C.
  let work = raw.replace(/\bU\.\s?S\.(\s?A\.?)?/g, ' ').replace(/\bUSA\b/g, ' ');
  if (/\bP\.\s?R\.?(?=\W|$)/.test(work)) {
    found.add('PR');
    work = work.replace(/\bP\.\s?R\.?(?=\W|$)/g, ' ');
  }
  if (/\bD\.\s?C\.?|\bdistrict of columbia\b|\bwashington,?\s+DC\b/i.test(work)) {
    found.add('DC');
    work = work.replace(/\bwashington,?\s+(D\.\s?C\.?|DC)\b|\bdistrict of columbia\b|\bD\.\s?C\.?/gi, ' ');
  }

  // Full state names, longest first ("West Virginia" before "Virginia").
  const names = Object.keys(NAME_TO_CODE).sort((a, b) => b.length - a.length);
  for (const name of names) {
    const re = new RegExp(`\\b${name.replace(/\s+/g, '\\s+')}\\b`, 'gi');
    if (re.test(work)) {
      found.add(NAME_TO_CODE[name]);
      work = work.replace(re, ' ');
    }
  }

  // Two-letter codes. In mixed-case text an uppercase "IN" is a state; in
  // ALL-CAPS text, ambiguous codes need list context to count.
  const letters = work.replace(/[^A-Za-z]/g, '');
  const upperShare = letters ? letters.replace(/[^A-Z]/g, '').length / letters.length : 0;
  const shouting = upperShare > 0.8;
  const codeRe = /\b([A-Z]{2})\b/g;
  let m;
  while ((m = codeRe.exec(work))) {
    const code = m[1];
    if (!STATES[code]) continue;
    if (shouting && AMBIGUOUS_CODES.has(code)) {
      const before = work.slice(Math.max(0, m.index - 6), m.index);
      const after = work.slice(m.index + 2, m.index + 8);
      const listBefore = /([,;/(]|\bAND)\s*$/i.test(before);
      const listAfter = /^\s*([,;/).]|AND\b|$)/i.test(after);
      if (!listBefore && !listAfter) continue;
    }
    found.add(code);
  }

  // "US", "United States", "domestic distribution only" with no state list → nationwide.
  if (!result.nationwide && found.size === 0 && mentionsUnspecifiedUS(raw)) result.nationwide = true;

  if (result.nationwide) US_STATE_CODES.forEach((c) => found.add(c));
  result.states = [...found].sort();
  return result;
}

/** True when the text names the US as a whole ("US", "U.S. only", "domestic distribution", ...). */
function mentionsUnspecifiedUS(text) {
  return /\b(US|USA|U\.\s?S\.?(\s?A\.?)?)(?=\W|$)/.test(text) // case-sensitive: not the pronoun "us"
    || /\b(united\s+states|domestic(ally)?|national(ly)?\s+distribut\w*|distributed\s+nationally)\b/i.test(text);
}

// ---------------------------------------------------------------- firms

const FIRM_SUFFIXES =
  /\b(incorporated|inc|llc|l\.l\.c|ltd|limited|corp|corporation|co|company|lp|llp|plc|pllc|gmbh|s\.?a|dba|d\/b\/a|the|enterprises?|holdings?|group|usa|us|intl|international)\b/g;

/** A stable key for grouping firm-name variants: "ACME Foods, Inc." → "acme foods". */
export function normalizeFirmKey(name) {
  return String(name ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\bd\/b\/a\b.*$/, ' ') // drop "d/b/a Other Name"
    .replace(/[.,'"’()]/g, ' ')
    .replace(FIRM_SUFFIXES, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------- text classifiers

/** First matching cause label from reason_for_recall, or "Other". */
export function classifyCause(reason) {
  const s = String(reason ?? '');
  for (const [label, re] of CAUSE_RULES) if (re.test(s)) return label;
  return 'Other';
}

/** Allergen labels mentioned in an allergen-type recall reason. */
export function extractAllergens(reason) {
  const s = String(reason ?? '');
  if (!ALLERGEN_TRIGGER.test(s)) return [];
  return ALLERGEN_RULES.filter(([, re]) => re.test(s)).map(([label]) => label);
}

/** Product category from the product description (the first ~140 characters, which hold the product name). */
export function classifyCategory(description) {
  const s = String(description ?? '');
  const head = s.slice(0, 140);
  for (const [label, re] of CATEGORY_RULES) if (re.test(head)) return label;
  for (const [label, re] of CATEGORY_RULES) if (re.test(s)) return label;
  return 'Other';
}

/** Ingredient terms appearing in the reason or product text (for the inferred network). */
export function extractIngredients(...texts) {
  const s = texts.map((t) => String(t ?? '')).join(' ').toLowerCase();
  const hits = [];
  for (const term of INGREDIENT_TERMS) {
    // Prefix match so plurals still count, but "salmon" must not match "Salmonella" or "egg" "eggplant".
    if (new RegExp(`\\b${term}(?!ella|plant)`, 'i').test(s) && !hits.some((h) => h.includes(term))) hits.push(term);
  }
  return hits;
}

/** Tries to pull an upstream supplier name out of reason text,
 *  e.g. "...ingredient supplied by Valley Farms, which..." → "Valley Farms". */
export function extractSupplier(reason) {
  const m = String(reason ?? '').match(
    /\b(?:supplied by|supplier,?|received from|manufactured by|sourced from|provided by|purchased from)\s+([A-Z][\w&'.-]*(?:\s+[A-Z][\w&'.-]*){0,5})/,
  );
  return m ? m[1].replace(/[.,]+$/, '').trim() : null;
}

/** Truncates long free-text fields to keep the snapshot small. */
export function clip(text, max) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

// ---------------------------------------------------------------- record normalizers

/**
 * openFDA food/enforcement record → unified recall record.
 * Unified records are shared by FDA and FSIS so every view treats them the same way.
 */
export function normalizeFdaRecord(r) {
  const dist = parseDistribution(r.distribution_pattern);
  const initiationDate = parseDate(r.recall_initiation_date);
  const terminationDate = parseDate(r.termination_date);
  const reason = clip(r.reason_for_recall, 600);
  const product = clip(r.product_description, 400);
  return {
    id: r.recall_number,
    source: 'FDA',
    recordType: 'Recall',
    eventId: r.event_id ? `FDA-${r.event_id}` : `FDA-${r.recall_number}`,
    classification: parseClassification(r.classification),
    status: normalizeStatus(r.status),
    firm: clip(r.recalling_firm, 120),
    firmKey: normalizeFirmKey(r.recalling_firm),
    firmCity: r.city || '',
    firmState: STATES[r.state] ? r.state : '',
    firmCountry: r.country || '',
    states: dist.states,
    nationwide: dist.nationwide,
    international: dist.international,
    distribution: clip(r.distribution_pattern, 300),
    product,
    category: classifyCategory(r.product_description),
    reason,
    cause: classifyCause(r.reason_for_recall),
    allergens: extractAllergens(r.reason_for_recall),
    ingredients: extractIngredients(r.reason_for_recall, r.product_description),
    supplier: extractSupplier(r.reason_for_recall),
    codeInfo: clip(r.code_info, 250),
    quantity: clip(r.product_quantity, 80),
    voluntary: /voluntary/i.test(r.voluntary_mandated ?? ''),
    initiationDate,
    reportDate: parseDate(r.report_date),
    classificationDate: parseDate(r.center_classification_date),
    terminationDate,
    durationDays: daysBetween(initiationDate, terminationDate),
    url: null,
  };
}

const ENTITIES = { amp: '&', nbsp: ' ', quot: '"', apos: "'", lt: '<', gt: '>', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—' };

/** FSIS values are strings or arrays of strings, and may contain HTML. Returns plain text. */
export function fsisText(value) {
  const s = Array.isArray(value) ? value.filter(Boolean).join(', ') : String(value ?? '');
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCharCode(+e.slice(1)) : ENTITIES[e.toLowerCase()] ?? m))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Finds the "...shipped to retail locations in X, Y and Z" sentence in an FSIS summary. */
function fsisDistributionSentence(summary) {
  const m = summary.match(/[^.]*\b(shipped|distributed|sold)\b[^.]*\./i);
  return m ? m[0] : '';
}

/**
 * USDA FSIS recall API record → unified recall record (meat, poultry, egg products).
 * Field shapes as of 2026-11: most fields are arrays of strings, and the summary is HTML.
 * "Public Health Alert" entries are not classified recalls: classification is null
 * and recordType says so.
 */
export function normalizeFsisRecord(r) {
  const title = fsisText(r.field_title);
  const summary = fsisText(r.field_summary);
  const reasonList = fsisText(r.field_recall_reason);
  let statesText = fsisText(r.field_states);
  let dist = parseDistribution(statesText);
  if (!dist.states.length) {
    // ~28% of FSIS records leave field_states empty; fall back to the summary text.
    const sentence = fsisDistributionSentence(summary);
    if (sentence) {
      dist = parseDistribution(sentence);
      statesText = sentence;
    }
  }
  const initiationDate = parseDate(r.field_recall_date);
  const closedYear = Number(r.field_closed_year) || null;
  const recallType = fsisText(r.field_recall_type); // "Active Recall" | "Closed Recall" | "Public Health Alert"
  const active = /^true$/i.test(fsisText(r.field_active_notice));
  const status = /active/i.test(recallType) || active ? 'Ongoing' : /closed/i.test(recallType) || closedYear ? 'Completed' : 'Unknown';
  const recallNumber = fsisText(r.field_recall_number) || title.slice(0, 40);
  const firm = fsisText(r.field_establishment) || title.split(/\s+recalls?\s+/i)[0];
  const product = clip(fsisText(r.field_product_items) || title, 400);
  const description = `${title} ${product}`;
  const category = classifyCategory(description);
  // The title is the most specific cause statement ("…Due to Possible Listeria Contamination").
  const causeText = `${title}. ${reasonList}`;
  const titleCause = classifyCause(causeText);
  const cause = titleCause !== 'Other' ? titleCause : classifyCause(`${causeText} ${summary.slice(0, 800)}`);
  return {
    id: `FSIS-${recallNumber}`,
    source: 'FSIS',
    eventId: `FSIS-${recallNumber}`,
    recordType: /public health alert/i.test(recallType) ? 'Public Health Alert' : 'Recall',
    classification: parseClassification(r.field_recall_classification),
    status,
    firm: clip(firm, 120),
    firmKey: normalizeFirmKey(firm),
    firmCity: '',
    firmState: '',
    firmCountry: 'United States',
    states: dist.states,
    nationwide: dist.nationwide,
    international: dist.international,
    distribution: clip(statesText, 300),
    product,
    category: category === 'Other' ? 'Meat & poultry' : category,
    reason: clip(`${title}. ${reasonList}`, 600),
    cause,
    allergens: extractAllergens(causeText),
    ingredients: extractIngredients(causeText, description),
    supplier: extractSupplier(summary),
    codeInfo: '',
    quantity: clip(fsisText(r.field_qty_recovered), 80),
    voluntary: true,
    initiationDate,
    reportDate: initiationDate,
    classificationDate: null,
    terminationDate: null,
    durationDays: null,
    url: fsisText(r.field_recall_url) || null,
  };
}

/** CDC NORS outbreak row → normalized outbreak record (context layer, not a recall). */
export function normalizeNorsRecord(r) {
  const etiology = r.etiology || '';
  const stateName = String(r.state ?? '').trim();
  const code = NAME_TO_CODE[stateName.toLowerCase()] ?? null;
  return {
    year: Number(r.year) || null,
    month: Number(r.month) || null,
    state: code, // null for "Multistate" or unknown
    multistate: /multistate/i.test(stateName),
    etiology,
    pathogen: etiology ? NORS_PATHOGEN_RULES.find(([, re]) => re.test(etiology))[0] : 'Unknown',
    confirmed: /confirmed/i.test(r.etiology_status ?? ''),
    setting: r.setting || '',
    illnesses: Number(r.illnesses) || 0,
    hospitalizations: Number(r.hospitalizations) || 0,
    deaths: Number(r.deaths) || 0,
    foodVehicle: r.food_vehicle || '',
    ifsacCategory: r.ifsac_category || '',
  };
}

/** Removes duplicate recall records by id, keeping the most recently reported version. */
export function dedupeById(records) {
  const byId = new Map();
  for (const r of records) {
    const prev = byId.get(r.id);
    if (!prev || (r.reportDate ?? '') >= (prev.reportDate ?? '')) byId.set(r.id, r);
  }
  return [...byId.values()];
}

// ---------------------------------------------------------------- snapshot (de)serialization

const RECORD_DEFAULTS = {
  recordType: 'Recall', firmCity: '', firmState: '', firmCountry: 'United States', states: [], nationwide: false,
  international: false, distribution: '', product: '', reason: '', allergens: [], ingredients: [],
  supplier: null, codeInfo: '', quantity: '', voluntary: false, initiationDate: null, reportDate: null,
  classificationDate: null, terminationDate: null, durationDays: null, url: null,
};

/** Snapshot text limits. The full text stays one click away via the record id on openFDA. */
const SNAPSHOT_CLIP = { product: 240, reason: 320, distribution: 200, codeInfo: 140, quantity: 60 };
const SNAPSHOT_DROP = new Set(['durationDays', 'firmKey', 'classificationDate']); // derivable / unused

/** Shrinks a record for the JSON snapshot. Nationwide recalls don't repeat all 51 state codes,
 *  and fields at their default values are dropped. Reverse it with hydrateRecord(). */
export function compactRecord(r) {
  const out = {};
  for (let [k, v] of Object.entries(r)) {
    if (SNAPSHOT_DROP.has(k)) continue;
    if (SNAPSHOT_CLIP[k] && typeof v === 'string') v = clip(v, SNAPSHOT_CLIP[k]);
    const d = RECORD_DEFAULTS[k];
    if (d !== undefined && (v === d || (Array.isArray(v) && v.length === 0) || v === '' || v == null)) continue;
    out[k] = v;
  }
  if (r.nationwide) {
    const us = new Set(US_STATE_CODES);
    const extra = r.states.filter((s) => !us.has(s));
    if (extra.length) out.states = extra;
    else delete out.states;
  }
  return out;
}

/** Restores a compacted snapshot record to the full unified shape. */
export function hydrateRecord(c) {
  const r = { ...RECORD_DEFAULTS, ...c };
  if (r.nationwide) r.states = [...new Set([...US_STATE_CODES, ...(c.states ?? [])])].sort();
  r.durationDays = daysBetween(r.initiationDate, r.terminationDate);
  r.firmKey = normalizeFirmKey(r.firm);
  return r;
}
