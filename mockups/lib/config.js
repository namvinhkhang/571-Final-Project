// Chart colours (read from the CSS tokens), month names and number formats shared by every view.
/* global d3, topojson */

import { STATE_FIPS } from '../../js/data/constants.js';

export const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

export const CLASS_COLOR = { 1: css('--class-1'), 2: css('--class-2'), 3: css('--class-3') };

export const SEQ = ['--seq-100', '--seq-200', '--seq-300', '--seq-400', '--seq-500', '--seq-600', '--seq-700'].map(css);

export const ORANGE = ['--ob-100', '--ob-200', '--ob-300', '--ob-400', '--ob-500', '--ob-600', '--ob-700'].map(css); // 2nd sequential context

export const SERIES_1 = css('--seq-500');

export const EMPTY_FILL = css('--chart-empty');

export const INK = css('--chart-ink');

export const DIM_FILL = css('--chart-dim');

export const UNKNOWN_FILL = css('--chart-unknown');

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const FIPS_TO_CODE = Object.fromEntries(Object.entries(STATE_FIPS).map(([c, f]) => [f, c]));

export const fmt = d3.format(',');

export const pct0 = d3.format('.0%');

// Rates per million are small numbers: keep one decimal below 100.
export const fmtRate = (v) => (v < 100 ? d3.format(',.1f')(v) : d3.format(',.0f')(v));

export const PATHOGEN_CAUSES = new Set(['Listeria', 'Salmonella', 'E. coli', 'Botulism']);

export const SOURCE_LABEL = { FDA: 'FDA', FSIS: 'USDA' };
