// The detail drawer for one record, and the save/done actions.
/* global d3, topojson */

import { escapeHtml, niceName } from '../lib/format.js';
import { S, persist, setFilter } from '../lib/state.js';
import { renderList, sevLabel, statesSummary, statusLabel } from './list.js';

export function openDrawer(id) {
  const r = S.records.find((x) => x.id === id);
  if (!r) return;
  const sourceLink = r.source === 'FDA'
    ? `https://api.fda.gov/food/enforcement.json?search=recall_number:%22${encodeURIComponent(r.id)}%22`
    : r.url;
  const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
  const parsed = statesSummary(r) || 'none found';
  d3.select('#drawer').html(`
    <div class="drawer-head">
      <button type="button" class="close link-button" id="drawer-close">Close</button>
      <div class="top">${sevLabel(r.classification)} ${statusLabel(r)}</div>
      <h2>${escapeHtml(r.product)}</h2>
      <div class="firm">${escapeHtml(niceName(r.firm))}${r.firmCity ? `, ${escapeHtml(niceName(r.firmCity))}, ${r.firmState}` : ''}</div>
      <div class="drawer-actions">
        <button type="button" class="${S.watch.has(r.id) ? 'outlined-button' : 'filled-button'}" data-act="watch" data-id="${r.id}">${S.watch.has(r.id) ? 'Saved' : 'Save'}</button>
        <button type="button" class="outlined-button" data-act="acted" data-id="${r.id}">${S.acted.has(r.id) ? 'Done' : 'Mark done'}</button>
        <button type="button" class="link-button" data-act="firm" data-id="${r.id}">All recalls by this firm</button>
      </div>
    </div>
    <div class="drawer-body"><dl>
      ${row('Recall number', r.id)}
      ${row('Source', r.source === 'FDA' ? 'FDA Enforcement Report' : `USDA FSIS ${r.recordType}`)}
      ${row('Reason', escapeHtml(r.reason))}
      ${row('Cause (grouped)', r.cause)}
      ${row('Allergens', r.allergens.join(', '))}
      ${row('Category (grouped)', r.category)}
      ${row('Distribution', `${escapeHtml(r.distribution)}<br/><span class="muted">States found: ${parsed}${r.international ? ', plus international' : ''}</span>`)}
      ${row('Lot codes', escapeHtml(r.codeInfo))}
      ${row('Quantity', escapeHtml(r.quantity))}
      ${row('Initiated', r.initiationDate)}
      ${row('Reported', r.reportDate)}
      ${row('Terminated', r.terminationDate ? `${r.terminationDate} (${r.durationDays} days)` : '')}
      ${row('Recall type', r.voluntary ? 'Voluntary' : 'Mandated')}
      ${sourceLink ? row('Source record', `<a href="${sourceLink}" target="_blank" rel="noopener">View</a>`) : ''}
    </dl></div>`);
  const wasOpen = d3.select('#drawer').classed('open');
  d3.select('#drawer').classed('open', true).attr('aria-hidden', false);
  d3.select('#drawer-backdrop').classed('open', true);
  if (!wasOpen) {
    drawerReturnFocus = document.activeElement;
    document.getElementById('drawer-close')?.focus({ preventScroll: true });
  }
}

let drawerReturnFocus = null;

export function closeDrawer() {
  if (!d3.select('#drawer').classed('open')) return;
  d3.select('#drawer').classed('open', false).attr('aria-hidden', true);
  d3.select('#drawer-backdrop').classed('open', false);
  if (drawerReturnFocus?.isConnected) drawerReturnFocus.focus({ preventScroll: true });
  drawerReturnFocus = null;
}

export function handleAction(act, id) {
  if (act === 'watch') S.watch.has(id) ? S.watch.delete(id) : S.watch.add(id);
  if (act === 'acted') S.acted.has(id) ? S.acted.delete(id) : S.acted.add(id);
  if (act === 'firm') {
    const r = S.records.find((x) => x.id === id);
    S.firmNames.set(r.firmKey, r.firm);
    closeDrawer();
    setFilter({ firmKeys: [r.firmKey] });
    return;
  }
  persist();
  renderList();
  if (d3.select('#drawer').classed('open')) openDrawer(id);
}
