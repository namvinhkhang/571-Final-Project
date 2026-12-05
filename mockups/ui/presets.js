// Role scenarios, the question strip, and the side-panel tabs.
/* global d3, topojson */

import { S, render } from '../lib/state.js';
import { renderNetwork } from '../views/incidents.js';
import { isDesktopLayout } from '../layout.js';

/** True when the panels fill the window (≥1000px); false for the stacked single-column layout. */
export const isDashboardLayout = isDesktopLayout;

// Each role starts the dashboard in a state that answers that role's first question.
// `brief` is shown in the strip under the title: the question, then who it is for and which tasks it covers.
const PRESETS = {
  consumer: {
    f: { range: '365' }, listSort: 'severity', listTab: 'all', focus: '#f-text', scroll: '#sec-list',
    brief: ['Is anything I might have bought recalled, and how serious is it?', 'For shoppers. Search a product, pick your state, open a record for lot codes.'],
  },
  grocery: {
    f: { range: '30', openOnly: true }, listSort: 'severity', listTab: 'open', scroll: '#sec-list',
    brief: ['Which recalls are still open and must come off my shelves this month?', 'For grocery stores. Open recalls from the last 30 days, most serious first.'],
  },
  restaurant: {
    f: { range: '365', openOnly: true, categories: ['Leafy greens', 'Produce', 'Dairy', 'Meat & poultry', 'Seafood'] }, listTab: 'open', scroll: '#sec-list',
    brief: ['Which open recalls affect the fresh food I buy?', 'For restaurants. Open recalls on produce, dairy, meat and seafood.'],
  },
  distributor: {
    f: { range: '1825' }, firmSort: 'severity', unit: 'event', scroll: '#sec-firms',
    brief: ['Which suppliers have the most serious recall history?', 'For suppliers. Five years of recalls, firms ranked by severity.'],
  },
  health: {
    f: { range: '1825' }, map: 'outbreaks', scroll: '#sec-causes',
    brief: ['Where do outbreak illnesses concentrate, and which recall causes match them?', 'For public health. CDC illnesses on the map, causes by category.'],
  },
};

const DEFAULT_BRIEF = ['Which recalled foods reached my state, how serious are they, and who is behind them?', 'Shoppers, grocery and restaurant staff, suppliers and public-health analysts. Start with a role on the left.'];

export function renderBrief() {
  const [q, meta] = PRESETS[S.preset]?.brief ?? DEFAULT_BRIEF;
  d3.select('#brief-q').text(q);
  d3.select('#brief-meta').text(meta);
}

/** Bring a view into sight: switch the side panel to its tab, and on phones scroll to it. */
function reveal(sel) {
  const el = document.querySelector(sel);
  if (!el) return;
  showPane(el.id);
  if (!isDashboardLayout()) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Side panel: one view at a time, so every view fits on screen. */
function showPane(id) {
  document.querySelectorAll('#side-tabs [role="tab"]').forEach((t) => {
    const on = t.dataset.pane === id;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll('.side-column .pane').forEach((p) => { p.hidden = p.id !== id; });
  if (id === 'sec-network') renderNetwork();
}

export function wireTabs() {
  const tabs = [...document.querySelectorAll('#side-tabs [role="tab"]')];
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => showPane(tab.dataset.pane));
    // Arrow keys move between tabs (roving tabindex), as in the ARIA tabs pattern.
    tab.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      const next = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs[tabs.length - 1] : tabs[(i + step + tabs.length) % tabs.length];
      showPane(next.dataset.pane);
      next.focus();
    });
  });
}

export function applyPreset(name) {
  const p = PRESETS[name];
  if (!p) { S.preset = ''; return; }
  const keepStates = S.f.states;
  S.f = { ...S.f, text: '', categories: [], causes: [], firmKeys: [], months: [], classes: [1, 2, 3], openOnly: false, sources: ['FDA', 'FSIS'], states: keepStates, ...p.f };
  S.preset = name;
  if (p.listSort) S.listSort = p.listSort;
  if (p.listTab) S.listTab = p.listTab;
  if (p.firmSort) S.firmSort = p.firmSort;
  if (p.unit) S.unit = p.unit;
  S.mapMode = p.map ?? 'recalls';
  render();
  reveal(p.scroll);
  if (p.focus) document.querySelector(p.focus).focus({ preventScroll: true });
}
