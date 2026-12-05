// The shared tooltip: hover, pinned, and keyboard-triggered.
/* global d3, topojson */

import { escapeHtml } from './format.js';

export const tip = d3.select('#tooltip');

// A pinned tooltip (touch taps, ⓘ clicks) stays put and takes clicks until the next tap elsewhere.
export function showTip(event, html, { pinned = false } = {}) {
  if (tip.classed('pinned') && !pinned) return;
  tip.html(html).style('opacity', 1).classed('pinned', pinned);
  moveTip(event);
}

/** Show the tooltip under an element (keyboard focus, taps, ⓘ buttons). */
export function showTipAt(el, html, opts) {
  const r = el.getBoundingClientRect();
  showTip({ clientX: r.left + Math.min(r.width / 2, 40), clientY: r.bottom - 6 }, html, opts);
}

function moveTip(event) {
  const node = tip.node();
  const w = node.offsetWidth;
  const h = node.offsetHeight;
  let x = event.clientX + 14;
  let y = event.clientY + 14;
  if (x + w > innerWidth - 8) x = event.clientX - w - 14;
  if (y + h > innerHeight - 8) y = event.clientY - h - 14;
  x = Math.max(8, Math.min(x, innerWidth - w - 8)); // keep it on screen on narrow phones
  y = Math.max(8, y);
  tip.style('left', `${x}px`).style('top', `${y}px`);
}

export function hideTip(force = false) {
  if (tip.classed('pinned') && force !== true) return;
  tip.style('opacity', 0).classed('pinned', false);
}

// Labels and values are escaped here, so record text (firm names, products) can't inject HTML.
export const ttRow = (label, value, color) => `<div class="tt-row"><span>${color ? `<i style="background:${color}"></i>` : ''}${escapeHtml(label)}</span><b>${escapeHtml(value)}</b></div>`;
