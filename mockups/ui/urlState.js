// Share links: encode and decode the filter state in the URL hash.

import { S } from '../lib/state.js';
import { STATES } from '../../js/data/constants.js';

// share: the whole view state lives in the URL hash
export function encodeState() {
  const f = S.f;
  const q = new URLSearchParams();
  if (f.text) q.set('q', f.text);
  if (f.states.length) q.set('st', f.states.join(','));
  if (f.categories.length) q.set('cat', f.categories.join('|'));
  if (f.causes.length) q.set('cause', f.causes.join('|'));
  if (f.firmKeys.length) q.set('firm', f.firmKeys.join('|'));
  if (f.months.length) q.set('mo', f.months.join(','));
  if (f.classes.length < 3) q.set('cls', f.classes.join(','));
  if (f.openOnly) q.set('open', '1');
  if (f.sources.length < 2) q.set('src', f.sources.join(','));
  q.set('range', f.range);
  if (f.range === 'custom') { q.set('from', f.dateFrom); q.set('to', f.dateTo); }
  if (S.unit !== 'event') q.set('unit', S.unit);
  if (!S.includeNationwide) q.set('nw', '0');
  if (S.mapMode !== 'recalls') q.set('map', S.mapMode);
  if (S.mapRate) q.set('rate', '1');
  if (S.listTab !== 'all') q.set('tab', S.listTab);
  if (S.firmSort !== 'total') q.set('fsort', S.firmSort);
  return q.toString();
}

export function decodeState() {
  const q = new URLSearchParams(location.hash.slice(1));
  if (![...q.keys()].length) return;
  const list = (k, sep) => (q.get(k) ? q.get(k).split(sep) : []);
  Object.assign(S.f, {
    text: q.get('q') ?? '', states: list('st', ',').filter((c) => STATES[c]), categories: list('cat', '|'), causes: list('cause', '|'),
    firmKeys: list('firm', '|'), months: list('mo', ',').map(Number), classes: q.get('cls') ? list('cls', ',').map(Number) : [1, 2, 3],
    openOnly: q.get('open') === '1', sources: q.get('src') ? list('src', ',') : ['FDA', 'FSIS'],
    range: ['30', '365', '1825', 'all', 'custom'].includes(q.get('range')) ? q.get('range') : '365', dateFrom: q.get('from'), dateTo: q.get('to'),
  });
  if (q.get('unit')) S.unit = q.get('unit');
  S.includeNationwide = q.get('nw') !== '0';
  if (q.get('map') === 'outbreaks') S.mapMode = 'outbreaks';
  S.mapRate = q.get('rate') === '1';
  if (['all', 'open'].includes(q.get('tab'))) S.listTab = q.get('tab');
  if (['total', 'severity', 'fewest'].includes(q.get('fsort'))) S.firmSort = q.get('fsort');
}
