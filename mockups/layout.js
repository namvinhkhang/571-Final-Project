// Resizable and collapsible dashboard columns, saved in localStorage.
// Sizes are applied as CSS variables on .dashboard; the CSS does the rest.

const KEY = 'rw.layout.v2';
const DEFAULTS = { filters: 256, charts: 400, filtersCollapsed: false, chartsCollapsed: false };
const MIN = { filters: 240, center: 480, charts: 380 };
const RAIL = 44;        // width of a collapsed rail
const DIVIDER = 8;      // width of each divider, including its hit area

let prefs = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
const dash = document.querySelector('.dashboard');
const chartsExpand = document.getElementById('charts-expand');

const save = () => localStorage.setItem(KEY, JSON.stringify(prefs));
const wide = () => matchMedia('(min-width: 1200px)').matches;    // filters can sit in the layout
const desktop = () => matchMedia('(min-width: 1000px)').matches; // panels fill the window
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Clamp the saved sizes to what fits right now, then write them to CSS variables. */
function apply() {
  const total = dash.clientWidth - 24; // minus .dashboard padding
  const filtersOpen = wide() && !prefs.filtersCollapsed;
  const chartsCollapsed = desktop() && prefs.chartsCollapsed;
  const filters = filtersOpen ? clamp(prefs.filters, MIN.filters, 400) : RAIL;
  const charts = clamp(prefs.charts, MIN.charts, Math.max(MIN.charts, total - filters - MIN.center - 2 * DIVIDER));
  dash.style.setProperty('--filters-w', `${filters}px`);
  dash.style.setProperty('--charts-w', `${charts}px`);
  dash.classList.toggle('filters-collapsed', !filtersOpen);
  dash.classList.toggle('charts-collapsed', chartsCollapsed);
  chartsExpand.setAttribute('aria-expanded', String(!chartsCollapsed));
  setAria('filters', filters, MIN.filters, 400);
  setAria('charts', charts, MIN.charts, Math.max(MIN.charts, total - filters - MIN.center));
}

function setAria(name, now, min, max) {
  const el = document.querySelector(`[data-divider="${name}"]`);
  if (!el) return;
  el.setAttribute('aria-valuenow', Math.round(now));
  el.setAttribute('aria-valuemin', Math.round(min));
  el.setAttribute('aria-valuemax', Math.round(max));
}

/** Current width of the column a divider controls, read from the page. */
const current = (name) => document.querySelector(name === 'filters' ? '.filters-column' : '.side-column').offsetWidth;

function setSize(name, value) {
  prefs[name] = Math.round(value);
  apply();
  save();
}

function wireDivider(el) {
  const name = el.dataset.divider;
  // Dragging right grows the filters; dragging left grows the side panel.
  const sign = name === 'charts' ? -1 : 1;

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    el.setPointerCapture(e.pointerId);
    const start = e.clientX;
    const startSize = current(name);
    el.classList.add('dragging');
    const move = (m) => { prefs[name] = startSize + sign * (m.clientX - start); apply(); };
    const up = () => {
      el.classList.remove('dragging');
      el.removeEventListener('pointermove', move);
      setSize(name, current(name));
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up, { once: true });
  });

  el.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 64 : 16;
    const keys = { ArrowLeft: -sign, ArrowRight: sign };
    if (keys[e.key]) {
      e.preventDefault();
      setSize(name, current(name) + keys[e.key] * step);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      reset(name);
    }
  });
  el.addEventListener('dblclick', () => reset(name));
}

function reset(name) {
  prefs[name] = DEFAULTS[name];
  apply();
  save();
}

export function toggleFilters(collapsed = !prefs.filtersCollapsed) {
  prefs.filtersCollapsed = collapsed;
  apply();
  save();
}

function toggleCharts(collapsed) {
  prefs.chartsCollapsed = collapsed;
  apply();
  save();
}

export function resetLayout() {
  prefs = { ...DEFAULTS };
  localStorage.removeItem(KEY);
  apply();
}

export const filtersInLayout = () => wide();
export { desktop as isDesktopLayout };

export function initLayout() {
  const chartsCollapse = document.getElementById('charts-collapse');
  chartsCollapse.addEventListener('click', () => { toggleCharts(true); chartsExpand.focus(); });
  chartsExpand.addEventListener('click', () => { toggleCharts(false); chartsCollapse.focus(); });
  document.querySelectorAll('[data-divider]').forEach(wireDivider);
  // Re-fit when the window changes size.
  new ResizeObserver(apply).observe(dash);
  apply();
}
