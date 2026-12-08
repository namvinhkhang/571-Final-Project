const INTRO = 'rw.dashboardIntro';

export function startDashboardIntro() {
  const progress = localStorage.getItem(INTRO);
  if (progress === 'complete') return;
  if (progress === 'overview-seen') {
    showRoleGuide();
    return;
  }

  const overview = document.getElementById('dashboard-overview');
  overview.addEventListener('close', () => {
    localStorage.setItem(INTRO, 'overview-seen');
    showRoleGuide();
  }, { once: true });
  overview.showModal();
}

function showRoleGuide() {
  const dialog = document.getElementById('role-guide');
  const presets = document.getElementById('presets');
  const form = presets.parentElement;
  const nextGroup = presets.nextElementSibling;
  const target = document.getElementById('role-guide-target');

  function positionGuide() {
    const { left, top, width } = form.getBoundingClientRect();
    const anchored = width > 0 && innerWidth >= 1200;
    dialog.classList.toggle('anchored', anchored);
    if (anchored) {
      dialog.style.setProperty('--guide-left', `${left + 1}px`);
      dialog.style.setProperty('--guide-top', `${Math.min(top, Math.max(12, innerHeight - 410))}px`);
      dialog.style.setProperty('--guide-width', `${width - 2}px`);
    }
  }

  function restorePresets() {
    form.insertBefore(presets, nextGroup);
    localStorage.setItem(INTRO, 'complete');
    removeEventListener('resize', positionGuide);
  }

  // Move the existing controls into the spotlight so keyboard and mouse users use the same presets.
  target.append(presets);
  positionGuide();
  addEventListener('resize', positionGuide);
  dialog.addEventListener('close', restorePresets, { once: true });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || event.target.closest('#role-guide-skip')) dialog.close();
    else if (event.target.closest('[data-preset]')) {
      // Restore the controls before the preset's click handler can focus a filter on the page.
      restorePresets();
      dialog.removeEventListener('close', restorePresets);
      dialog.close();
    }
  }, true);
  dialog.showModal();
  document.getElementById('role-guide-title').focus();
}
