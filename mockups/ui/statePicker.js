// State picker: searchable multi-select, region chips and ZIP lookup.
/* global d3, topojson */

import { andList, escapeHtml } from '../lib/format.js';
import { S, setFilter } from '../lib/state.js';
import { NEIGHBORS, REGIONS, STATES, zipToState } from '../../js/data/constants.js';

const MAX_CHIPS = 10;

export function renderStatePicker() {
  const sel = S.f.states;
  const shown = sel.slice(0, MAX_CHIPS);
  const chips = d3.select('#state-chips').selectAll('button.chip').data(shown, (c) => c).join((enter) => {
    const b = enter.append('button').attr('type', 'button').attr('class', 'chip');
    b.append('span').attr('class', 'nm');
    b.append('span').attr('class', 'x ico').attr('aria-hidden', true).style('--ico', 'var(--i-x)');
    return b;
  });
  chips.attr('aria-label', (c) => `Remove ${STATES[c]}`).attr('title', (c) => `Remove ${STATES[c]}`)
    .on('click', (e, c) => { setFilter({ states: S.f.states.filter((x) => x !== c) }); document.getElementById('f-state-input').focus(); })
    .select('.nm').text((c) => (sel.length > 3 ? c : STATES[c]));
  const extra = sel.length - shown.length;
  d3.select('#state-chips').selectAll('button.chip-more').data(extra > 0 ? [extra] : []).join('button')
    .attr('type', 'button').attr('class', 'chip chip-more')
    .attr('title', 'Clear all states').text((n) => `+${n} more, clear all`)
    .on('click', () => setFilter({ states: [] }));
  d3.select('#f-state-input').attr('placeholder', sel.length ? 'Add a state' : 'State or ZIP code');
}

let suggestItems = [];

let suggestActive = 0;

function stateSuggestions(q) {
  q = q.trim().toLowerCase();
  // A ZIP code only tells us the state (records list states, not cities), so it becomes a state suggestion.
  if (/^\d{5}/.test(q)) {
    const code = zipToState(q);
    return code ? [{ kind: 'zip', key: code, label: `ZIP ${q.slice(0, 5)}: ${STATES[code]}`, note: 'whole state' }] : [];
  }
  if (/^\d+$/.test(q)) return [];
  const regions = Object.keys(REGIONS).filter((r) => q && r.toLowerCase().startsWith(q))
    .map((r) => ({ kind: 'region', key: r, label: `${r} (all ${REGIONS[r].length} states)` }));
  const avail = Object.keys(STATES).filter((c) => !S.f.states.includes(c));
  const score = (c) => {
    const name = STATES[c].toLowerCase();
    if (!q) return 0;
    if (c.toLowerCase() === q) return 0;
    if (name.startsWith(q)) return 1;
    if (name.split(/\s+/).some((wd) => wd.startsWith(q))) return 2;
    if (name.includes(q)) return 3;
    return null;
  };
  const states = avail.map((c) => ({ c, s: score(c) })).filter((d) => d.s != null)
    .sort((a, b) => a.s - b.s || STATES[a.c].localeCompare(STATES[b.c]))
    .map(({ c }) => ({ kind: 'state', key: c, label: STATES[c] }));
  return [...regions, ...states];
}

function renderSuggest(open) {
  const input = document.getElementById('f-state-input');
  const ul = d3.select('#state-suggest');
  if (!open) { ul.attr('hidden', true); input.setAttribute('aria-expanded', 'false'); return; }
  suggestItems = stateSuggestions(input.value);
  suggestActive = Math.min(suggestActive, Math.max(0, suggestItems.length - 1));
  ul.attr('hidden', null);
  input.setAttribute('aria-expanded', 'true');
  // Open upward when the list would run past the bottom of the filters column.
  const room = document.querySelector('.filters-column').getBoundingClientRect().bottom - input.getBoundingClientRect().bottom;
  ul.classed('up', room < 220);
  ul.selectAll('li').data(suggestItems.length ? suggestItems : [null]).join('li')
    .attr('id', (d, i) => `sug-${i}`)
    .attr('role', (d) => (d ? 'option' : null))
    .attr('class', (d, i) => (!d ? 'empty' : i === suggestActive ? 'active' : null))
    .attr('aria-selected', (d, i) => (d ? i === suggestActive : null))
    .html((d) => (!d ? (/^\d/.test(input.value.trim()) ? 'Enter a 5-digit ZIP code' : 'No matching state')
      : `<span>${escapeHtml(d.label)}</span><small>${d.note ?? (d.kind === 'state' ? d.key : 'region')}</small>`))
    .on('mousedown', (e, d) => { e.preventDefault(); if (d) chooseSuggestion(d); });
  input.setAttribute('aria-activedescendant', suggestItems.length ? `sug-${suggestActive}` : '');
  document.getElementById(`sug-${suggestActive}`)?.scrollIntoView({ block: 'nearest' });
}

function chooseSuggestion(d) {
  const input = document.getElementById('f-state-input');
  input.value = '';
  suggestActive = 0;
  const states = d.kind === 'region' ? [...REGIONS[d.key]]
    : d.kind === 'zip' ? [d.key] // a ZIP means "my state", so it replaces the selection
      : [...S.f.states, d.key];
  setFilter({ states });
  input.focus();
  renderSuggest(true);
}

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

export function renderRegionChips() {
  const sel = S.f.states;
  const added = [...new Set(sel.flatMap((c) => NEIGHBORS[c] ?? []))].filter((c) => !sel.includes(c));
  const data = [
    ...Object.keys(REGIONS).map((r) => ({ kind: 'region', key: r, label: r, on: sameSet(sel, REGIONS[r]), title: `Select the ${REGIONS[r].length} ${r} states` })),
    { kind: 'sep', key: 'sep' },
    { kind: 'neighbors', key: 'nb', label: '+ neighbors', disabled: !added.length, title: sel.length ? (added.length ? `Add ${andList(added.map((c) => STATES[c]))}` : 'No bordering states to add') : 'Select a state first' },
  ];
  d3.select('#region-chips').selectAll('.rc').data(data, (d) => d.key).join((enter) => enter.append((d) => document.createElement(d.kind === 'sep' ? 'span' : 'button')))
    .attr('class', (d) => (d.kind === 'sep' ? 'rc sep' : `rc ${d.on ? 'on' : ''}`))
    .attr('type', (d) => (d.kind === 'sep' ? null : 'button'))
    .attr('aria-pressed', (d) => (d.kind === 'region' ? d.on : null))
    .attr('title', (d) => d.title ?? null)
    .property('disabled', (d) => !!d.disabled)
    .text((d) => d.label ?? '')
    .on('click', (e, d) => {
      if (d.kind === 'region') setFilter({ states: d.on ? [] : [...REGIONS[d.key]] });
      if (d.kind === 'neighbors') setFilter({ states: [...sel, ...added] });
    });
}

export function wireStateInput() {
  // searchable multi-select
  const input = document.getElementById('f-state-input');
  d3.select('#state-box').on('click', (e) => { if (!e.target.closest('.chip')) input.focus(); });
  input.addEventListener('focus', () => renderSuggest(true));
  input.addEventListener('blur', () => setTimeout(() => renderSuggest(false), 120));
  input.addEventListener('input', () => { suggestActive = 0; renderSuggest(true); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = suggestItems.length || 1;
      suggestActive = (suggestActive + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      renderSuggest(true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (suggestItems[suggestActive]) chooseSuggestion(suggestItems[suggestActive]);
    } else if (e.key === 'Escape') {
      renderSuggest(false);
    } else if (e.key === 'Backspace' && !input.value && S.f.states.length) {
      setFilter({ states: S.f.states.slice(0, -1) });
    }
  });
}
