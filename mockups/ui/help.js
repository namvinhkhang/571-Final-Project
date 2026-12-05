// Plain-language help behind the (i) buttons.

import { hideTip, showTipAt } from '../lib/tooltip.js';
import { statesListTip } from '../views/list.js';

const INFO = {
  classes: `<div class="tt-title">Severity</div><div class="tt-text">
    <p><b class="sev c1">Class I</b>: could cause serious illness or death.</p>
    <p><b class="sev c2">Class II</b>: could cause temporary or treatable illness.</p>
    <p><b class="sev c3">Class III</b>: unlikely to cause illness, such as a labeling mistake.</p></div>`,
  unit: `<div class="tt-title">Events or products</div><div class="tt-text">
    <p>A <b>recall event</b> is one announcement by one company. It can cover many <b>products</b> (sizes, flavors, lot codes).</p>
    <p>Events show how often recalls happen. Products show how many items were affected.</p></div>`,
  alert: `<div class="tt-title">Recall labels</div><div class="tt-text">
    <p><b>Public alert</b>: a USDA warning instead of a recall, usually because the food is no longer sold but may still be in homes.</p>
    <p><b class="status open">Ongoing</b> or <b class="status open">Pending</b> means the recall is still open.</p></div>`,
  dots: `<div class="tt-title">Gray circles</div><div class="tt-text">
    <p>Where the recalling companies are based, not where the food was sold. Bigger means more companies.</p></div>`,
  links: `<div class="tt-title">How incidents are built</div><div class="tt-text">
    <p>Firms are grouped when they recalled the same ingredient for the same cause within 60 days of the first one. The grouping is inferred and may be wrong.</p>
    <p>A solid line means a recall notice names one firm as the other's supplier.</p>
    <p>This view looks across all dates, not only the selected range.</p></div>`,
  cdc: `<div class="tt-title">CDC outbreak data</div><div class="tt-text">
    <p>Illnesses in foodborne outbreaks reported to the CDC (NORS), by cause.</p>
    <p>Published through 2023. When the selected dates are newer, the latest five years are shown.</p>
    <p>Outbreaks are not linked to individual recalls. Only the date and state filters apply.</p></div>`,
};

export function wireHelp() {
  // ⓘ help and "and N more": hover, keyboard focus, or click/tap
  const helpHtml = (el) => (el.classList.contains('info') ? INFO[el.dataset.info] : statesListTip(el.dataset.states.split(',')));
  document.addEventListener('mouseover', (e) => { const el = e.target.closest('.info, .more-states'); if (el) showTipAt(el, helpHtml(el)); });
  document.addEventListener('mouseout', (e) => { if (e.target.closest('.info, .more-states')) hideTip(); });
  document.addEventListener('focusin', (e) => { const el = e.target.closest('.info, .more-states'); if (el) showTipAt(el, helpHtml(el)); });
  document.addEventListener('focusout', (e) => { if (e.target.closest('.info, .more-states')) hideTip(true); });
  document.addEventListener('click', (e) => {
    const el = e.target.closest('.info');
    if (!el) return;
    e.preventDefault();
    showTipAt(el, helpHtml(el), { pinned: true });
  });
  document.addEventListener('keydown', (e) => {
    const el = e.target.closest?.('.more-states');
    if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); showTipAt(el, helpHtml(el), { pinned: true }); }
    if (e.key === 'Escape') hideTip(true);
  });
}
