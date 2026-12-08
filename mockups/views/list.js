// The recall record list and the wording it uses (T1, T3, T9, T12).
/* global d3, topojson */

import { fmt } from '../lib/config.js';
import { escapeHtml, niceName, rangePhrase, unitShort } from '../lib/format.js';
import { S, filtersFor } from '../lib/state.js';
import { applyFilters } from '../../js/data/aggregate.js';
import { CLASS_LABEL, STATES } from '../../js/data/constants.js';
import { OPEN_STATUSES } from '../../js/data/normalize.js';

export function statesSummary(r) {
  if (r.nationwide) return 'nationwide';
  if (!r.states.length) return '';
  return r.states.length > 3 ? `${r.states.slice(0, 3).join(', ')} and ${r.states.length - 3} more` : r.states.join(', ');
}

/** List-row HTML. "and N more" is hoverable/tappable and reveals every state. */
function shippedPhrase(r) {
  if (r.nationwide) return 'Shipped nationwide';
  if (!r.states.length) return 'Distribution not listed';
  if (r.states.length <= 3) return `Shipped to ${r.states.join(', ')}`;
  return `Shipped to ${r.states.slice(0, 3).join(', ')} <span class="more-states" tabindex="0" role="button" data-states="${r.states.join(',')}">and ${r.states.length - 3} more</span>`;
}

export const statesListTip = (codes) => `<div class="tt-title">Shipped to ${codes.length} states</div><div class="tt-text">${escapeHtml(codes.map((c) => STATES[c] ?? c).join(', '))}</div>`;

export const sevLabel = (c) => `<span class="sev ${c ? `c${c}` : 'cna'}">${c ? CLASS_LABEL[c] : 'Public alert'}</span>`;

export const statusLabel = (r) => `<span class="status ${OPEN_STATUSES.has(r.status) ? 'open' : ''}">${escapeHtml(r.status ?? '')}</span>`;

const LIST_LIMIT = 150;

export function renderList() {
  const rows = applyFilters(S.records, filtersFor());
  let list = rows;
  if (S.listTab === 'watch') list = S.records.filter((r) => S.watch.has(r.id));
  if (S.listTab === 'open' || S.listTab === 'acted') {
    list = rows.filter((r) => OPEN_STATUSES.has(r.status) && (S.listTab !== 'acted' || S.acted.has(r.id)));
  }
  if (S.listSort === 'severity') list = [...list].sort((a, b) => (a.classification ?? 9) - (b.classification ?? 9) || b.reportDate.localeCompare(a.reportDate));
  const shown = list.slice(0, LIST_LIMIT);
  // Same unit as the headline numbers and map; in event mode also say how many product rows that is.
  const nEvents = new Set(list.map((r) => r.eventId)).size;
  d3.select('#list-sub').text(S.unit === 'event'
    ? `${fmt(nEvents)} ${unitShort(nEvents)}, ${fmt(list.length)} ${list.length === 1 ? 'product' : 'products'}`
    : `${fmt(list.length)} ${unitShort(list.length)}`);
  const el = d3.select('#list');
  if (!shown.length) {
    if (S.listTab === 'watch') el.html('<div class="list-empty">No saved recalls yet.</div>');
    else if (S.listTab === 'acted') el.html('<div class="list-empty">No open recalls marked done match these filters.</div>');
    else el.html(emptyListHtml());
    return;
  }
  el.html(shown.map((r) => `
    <div class="rrow${S.acted.has(r.id) ? ' done' : ''}" data-id="${r.id}" tabindex="0">
      <div class="top">${sevLabel(r.classification)} ${statusLabel(r)}
        <span class="actions">
          <button type="button" class="${S.watch.has(r.id) ? 'on' : ''}" data-act="watch">${S.watch.has(r.id) ? 'Saved' : 'Save'}</button>
          <button type="button" class="${S.acted.has(r.id) ? 'on' : ''}" data-act="acted" title="Mark that you've dealt with this recall">${S.acted.has(r.id) ? 'Done' : 'Mark done'}</button>
        </span>
        <span class="date">${r.reportDate}</span></div>
      <div class="title">${escapeHtml(r.product || '(no description)')}</div>
      <div class="meta"><b>${escapeHtml(niceName(r.firm))}</b>. ${escapeHtml(r.cause)}${r.allergens.length ? ` (${escapeHtml(r.allergens.join(', '))})` : ''}. ${shippedPhrase(r)}.</div>
    </div>`).join('')
    + (list.length > shown.length ? `<div class="list-more">Showing the first ${LIST_LIMIT} of ${fmt(list.length)}.</div>` : ''));
}

/** Empty result: say that filters or dates limit it, so nobody reads it as "nothing was recalled". */
function emptyListHtml() {
  const n = S.activeCount;
  const why = n
    ? `<b>No matching recalls</b> with ${n === 1 ? 'this filter' : `these ${n} filters`} ${escapeHtml(rangePhrase())}.`
    : `<b>No recalls</b> ${escapeHtml(rangePhrase())}.`;
  const actions = [
    S.f.range !== 'all' ? '<button type="button" class="outlined-button" data-empty="all-dates">Search all dates</button>' : '',
    n ? '<button type="button" class="outlined-button" data-empty="reset">Reset filters</button>' : '',
  ].join('');
  return `<div class="list-empty">${why}${actions ? `<div class="empty-actions">${actions}</div>` : ''}</div>`;
}
