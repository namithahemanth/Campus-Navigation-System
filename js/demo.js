/**
 * demo.js — Guided Presentation / Demo Mode
 * Campus Navigation System
 * GSSS Institute of Engineering and Technology for Women, Mysuru
 *
 * Responsibility:
 *   Provides a clean, non-blocking 7-step guided walkthrough for live
 *   presentations and teacher demonstrations using only real existing
 *   campus data, routes, building cards, layer controls, GPS UI, and QR UI.
 *
 *   Never modifies coordinates, graph edges, survey statuses, or fabricates
 *   missing descriptions/measurements or fake GPS fixes.
 */

const DEMO_STEPS = [
  {
    id: 'overview',
    title: '1. Campus Navigation Overview',
    badge: 'System Overview',
    body:
      'Welcome to the GSSSIETW Mysuru Campus Navigation System. The map currently displays ' +
      '51 user-facing destinations across 18 approximate building zones, connected by 60 ' +
      'walking edges and 4 internal junctions.',
    note:
      'Transparency: Building polygons and route distances (~60 m/min) are coordinate-derived ' +
      'estimates until physical campus surveying is completed.',
    actionType: 'overview'
  },
  {
    id: 'search',
    title: '2. Destination Search & Category Filters',
    badge: 'Search Workflow',
    body:
      'Search instantly across all 51 destinations (while keeping internal routing junctions ' +
      'hidden) or combine 9 category chips. Here we filter for "Library" — matching map ' +
      'markers stay highlighted while non-matching markers dim.',
    note:
      'Tip: Click any result in the sidebar to pan directly to its marker, or click Clear filter to show all 51 locations.',
    actionType: 'search',
    query: 'Library'
  },
  {
    id: 'building-card',
    title: '3. Interactive Building Zones & Info Cards',
    badge: 'Building Details',
    body:
      'Clicking a building zone or map marker opens its information card. Here we inspect A Block ' +
      'showing its approximate footprint notice, 3 recorded entrances, contained departments/labs, ' +
      'recorded floors, and a one-click Navigate Here action.',
    note:
      'Accuracy policy: Missing descriptions, floors, or accessibility fields are omitted rather than invented.',
    actionType: 'building',
    buildingId: 'a-block'
  },
  {
    id: 'routing',
    title: '4. Indoor & Outdoor Dijkstra Routing',
    badge: 'Shortest Path',
    body:
      'Clicking Navigate Here pre-fills the destination. Here Dijkstra calculates the shortest path ' +
      'from College Entrance to CSE Department (1st Floor): solid gold lines show outdoor paths, ' +
      'teal dashed lines show indoor connections, and diamonds mark walkway junctions.',
    note:
      'You can swap endpoints, switch origins, or press Clear Route anytime without reloading the map.',
    actionType: 'route',
    originId: 'college-entrance',
    destId: 'cse-department-1f'
  },
  {
    id: 'gps',
    title: '5. Opt-In Live GPS Navigation',
    badge: 'Live Geolocation',
    body:
      'Visitors on campus can tap "Use My Current Location" to request browser Geolocation. ' +
      'Tracking starts ONLY on explicit user click, snaps to the nearest campus node within ' +
      '1000 m with a dashed approach line, and updates dynamically while walking.',
    note:
      'Privacy & limits: Coordinates stay strictly in browser memory, Stop Location Tracking clears the watch anytime, and indoor GPS (>35 m) shows an accuracy warning.',
    actionType: 'gps'
  },
  {
    id: 'layers',
    title: '6. Multi-Style Map & Zoom-Tiered Layers',
    badge: 'Map Controls',
    body:
      'Use the layer control in the top-right corner to switch between Campus Road Map (OSM), ' +
      'Clean Street (Esri), and Satellite Imagery, or toggle Building Zones, Labels, and the ' +
      'full Routing Network. Markers and labels progressively reveal as you zoom closer.',
    note:
      'Use Focus Campus anytime to re-center on all 18 building zones.',
    actionType: 'layers'
  },
  {
    id: 'qr',
    title: '7. QR Codes & Deep-Link Access',
    badge: 'Campus Signage',
    body:
      'The QR Codes panel generates downloadable PNG QR codes for all 51 campus destinations ' +
      '(?location={id}). Scanning a signboard QR code opens the destination card with Navigate Here ' +
      'ready, and supports setting a public GitHub Pages URL before printing.',
    note:
      'Press "Open QR Codes" below to preview all 51 cards, or "Exit Demo" to return to normal use.',
    actionType: 'qr'
  }
];

let _deps = null;
let _isActive = false;
let _stepIndex = 0;

/**
 * initDemoMode(deps)
 * Wires the header "Demo Mode" toggle and floating guided presentation panel.
 *
 * @param {Object} deps
 */
export function initDemoMode(deps = {}) {
  _deps = deps;

  const openBtn   = document.getElementById('btn-demo-mode');
  const panel     = document.getElementById('demo-panel');
  const prevBtn   = document.getElementById('btn-demo-prev');
  const nextBtn   = document.getElementById('btn-demo-next');
  const exitBtn   = document.getElementById('btn-demo-exit');
  const closeBtn  = document.getElementById('btn-demo-close');
  const extraBtn  = document.getElementById('btn-demo-extra');

  if (!openBtn || !panel) return;

  openBtn.addEventListener('click', () => {
    if (_isActive) {
      exitDemoMode();
    } else {
      startDemoMode();
    }
  });

  prevBtn?.addEventListener('click', () => {
    if (_stepIndex > 0) goToDemoStep(_stepIndex - 1);
  });

  nextBtn?.addEventListener('click', () => {
    if (_stepIndex < DEMO_STEPS.length - 1) {
      goToDemoStep(_stepIndex + 1);
    } else {
      exitDemoMode();
    }
  });

  exitBtn?.addEventListener('click', () => exitDemoMode());
  closeBtn?.addEventListener('click', () => exitDemoMode());

  extraBtn?.addEventListener('click', () => {
    const step = DEMO_STEPS[_stepIndex];
    if (step?.actionType === 'qr') {
      document.getElementById('btn-qr-panel')?.click();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && _isActive) {
      exitDemoMode();
    }
  });
}

/**
 * startDemoMode(startStep = 0)
 * Enters guided presentation mode at the given step index.
 */
export function startDemoMode(startStep = 0) {
  const panel   = document.getElementById('demo-panel');
  const openBtn = document.getElementById('btn-demo-mode');
  if (!panel) return;

  _isActive = true;
  panel.classList.remove('hidden');
  panel.setAttribute('aria-hidden', 'false');
  openBtn?.classList.add('is-active');
  openBtn?.setAttribute('aria-pressed', 'true');

  goToDemoStep(Math.max(0, Math.min(startStep, DEMO_STEPS.length - 1)));
}

/**
 * exitDemoMode()
 * Exits Demo Mode cleanly and restores normal interactive navigation state.
 */
export function exitDemoMode() {
  const panel   = document.getElementById('demo-panel');
  const openBtn = document.getElementById('btn-demo-mode');

  if (!_isActive && panel?.classList.contains('hidden')) return;

  _isActive = false;
  panel?.classList.add('hidden');
  panel?.setAttribute('aria-hidden', 'true');
  openBtn?.classList.remove('is-active');
  openBtn?.setAttribute('aria-pressed', 'false');

  // Clean up any demo visual state cleanly
  _highlightDemoElement(null);
  _deps?.clearSearch?.();
  _deps?.closeInfoCard?.();
  _closeQRPanelIfOpen();
  _deps?.focusCampus?.();
}

/**
 * goToDemoStep(index)
 * Renders the specified step and performs its non-destructive live showcase action.
 *
 * @param {number} index
 */
export function goToDemoStep(index) {
  if (index < 0 || index >= DEMO_STEPS.length) return;
  _stepIndex = index;
  const step = DEMO_STEPS[index];

  _renderStepContent(step, index);
  _executeStepShowcase(step);
}

/**
 * getDemoState()
 * Returns a snapshot of Demo Mode state (useful for testing/diagnostics).
 */
export function getDemoState() {
  return {
    isActive: _isActive,
    stepIndex: _stepIndex,
    totalSteps: DEMO_STEPS.length,
    currentStepId: DEMO_STEPS[_stepIndex]?.id ?? null
  };
}

/* ============================================================
   PRIVATE HELPERS
   ============================================================ */

function _renderStepContent(step, index) {
  const badgeEl = document.getElementById('demo-step-badge');
  const countEl = document.getElementById('demo-step-counter');
  const titleEl = document.getElementById('demo-step-title');
  const bodyEl  = document.getElementById('demo-step-body');
  const noteEl  = document.getElementById('demo-step-note');
  const prevBtn = document.getElementById('btn-demo-prev');
  const nextBtn = document.getElementById('btn-demo-next');
  const extraBtn = document.getElementById('btn-demo-extra');
  const dotsEl  = document.getElementById('demo-step-dots');

  if (badgeEl) badgeEl.textContent = step.badge;
  if (countEl) countEl.textContent = `Step ${index + 1} of ${DEMO_STEPS.length}`;
  if (titleEl) titleEl.textContent = step.title;
  if (bodyEl)  bodyEl.textContent  = step.body;
  if (noteEl)  noteEl.textContent  = step.note;

  if (prevBtn) prevBtn.disabled = index === 0;
  if (nextBtn) {
    nextBtn.textContent = index === DEMO_STEPS.length - 1 ? 'Finish Demo ✓' : 'Next →';
  }

  if (extraBtn) {
    if (step.actionType === 'qr') {
      extraBtn.textContent = '⬛ Open QR Codes';
      extraBtn.classList.remove('hidden');
    } else {
      extraBtn.classList.add('hidden');
    }
  }

  if (dotsEl) {
    dotsEl.innerHTML = DEMO_STEPS.map((s, i) =>
      `<span class="demo-dot${i === index ? ' is-current' : (i < index ? ' is-done' : '')}" aria-hidden="true"></span>`
    ).join('');
  }
}

function _executeStepShowcase(step) {
  _highlightDemoElement(null);
  _closeQRPanelIfOpen();

  switch (step.actionType) {
    case 'overview':
      _deps?.closeInfoCard?.();
      _deps?.clearSearch?.();
      _deps?.clearRoute?.();
      _deps?.focusCampus?.();
      break;

    case 'search':
      _deps?.closeInfoCard?.();
      _deps?.applySearch?.(step.query ?? 'Library');
      _highlightDemoElement(document.getElementById('search-input'));
      break;

    case 'building':
      _deps?.clearSearch?.();
      if (step.buildingId) {
        _deps?.openBuildingCard?.(step.buildingId);
      }
      break;

    case 'route':
      _deps?.closeInfoCard?.();
      _deps?.clearSearch?.();
      _deps?.demonstrateRoute?.(step.originId, step.destId);
      _highlightDemoElement(document.getElementById('nav-result'));
      break;

    case 'gps':
      _deps?.closeInfoCard?.();
      _highlightDemoElement(document.getElementById('btn-use-location'));
      break;

    case 'layers':
      _deps?.closeInfoCard?.();
      _deps?.focusCampus?.();
      _highlightDemoElement(document.getElementById('btn-focus-campus'));
      break;

    case 'qr':
      _deps?.closeInfoCard?.();
      _highlightDemoElement(document.getElementById('btn-qr-panel'));
      break;

    default:
      break;
  }
}

function _highlightDemoElement(el) {
  document.querySelectorAll?.('.demo-highlight-ring')?.forEach(node => {
    node.classList.remove('demo-highlight-ring');
  });
  if (el && el.classList) {
    el.classList.add('demo-highlight-ring');
  }
}

function _closeQRPanelIfOpen() {
  const qrPanel = document.getElementById('qr-panel');
  if (qrPanel?.classList.contains('open')) {
    document.getElementById('btn-close-qr-panel')?.click();
  }
}
