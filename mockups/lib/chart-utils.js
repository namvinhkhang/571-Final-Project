// Small SVG helpers: measuring a chart box and shortening labels.
/* global d3, topojson */

export function size(svgSel) {
  const r = svgSel.node().getBoundingClientRect();
  return { w: Math.max(200, r.width), h: Math.max(120, r.height) };
}

export const trunc = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Give an SVG label its full text as a native tooltip, for labels that trunc() shortened. */
export const withTitle = (sel, full) => sel.each(function (d) { d3.select(this).selectAll('title').data([full(d)]).join('title').text((t) => t); });
