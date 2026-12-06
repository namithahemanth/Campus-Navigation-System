/**
 * ui.js — Building information card, sidebar rendering, URL deep-link handler
 * Campus Navigation System
 * GSSS Institute of Engineering and Technology for Women, Mysuru
 *
 * Responsibility:
 *   Opens and closes the slide-in building information card panel.
 *   Populates the panel with data from data.js (name, category, description,
 *   floors, accessibility, image placeholder).
 *   Handles the ?location=<id> URL parameter to deep-link to a building on load.
 *   Wires the "Navigate Here" button to pre-fill the destination dropdown.
 *
 *   This module reads from data.js only — it never modifies campus data.
 *
 * Exported functions:
 *   initUI(fn, options)     — registers all event listeners; call once on startup
 *   openInfoCard(id)        — shows the info panel for a location
 *   openBuildingCard(id)    — shows the info panel for a campus building zone
 *   closeInfoCard()         — hides the info panel
 *   populateInfoCard(loc)   — fills the panel with building/location details
 *   populateBuildingCard(b) — fills the panel with building contents & entrances
 *   handleDeepLink()        — parses ?location= on page load
 *
 * Events listened to (dispatched by map.js and campus-overlay.js):
 *   campusnav:markerclick      — { detail: { locationId } } from map marker clicks
 *   campusnav:buildingclick    — { detail: { buildingId } } from building zone clicks
 */

/* ============================================================
   CATEGORY DISPLAY LABELS & BADGE CLASSES
   Must match the nine categories in campus-data.schema.json.
   ============================================================ */
const CATEGORY_LABELS = {
  'academic':          'Academic',
  'administrative':    'Administrative',
  'library':           'Library',
  'laboratories':      'Laboratories',
  'food-refreshments': 'Food & Refreshments',
  'sports-recreation': 'Sports & Recreation',
  'hostel':            'Hostel',
  'amenities':         'Amenities',
  'entrance-parking':  'Entrance & Parking'
};

const CATEGORY_ICONS = {
  'academic':          '🏛️',
  'administrative':    '🏢',
  'library':           '📚',
  'laboratories':      '🔬',
  'food-refreshments': '🍽️',
  'sports-recreation': '⚽',
  'hostel':            '🏠',
  'amenities':         '🚿',
  'entrance-parking':  '🚪'
};

/** Relative path used when a location has no imagePath set. */
const PLACEHOLDER_IMAGE = 'assets/images/building-placeholder.svg';

/* ============================================================
   PRIVATE STATE
   ============================================================ */

/** data.js getters — injected by initUI() to avoid circular imports. */
let _getLocationById         = null;
let _getBuildingById         = null;
let _getBuildingByLocationId = null;

/** Currently open location/building state. */
let _openLocationId = null;
let _isPanelOpen    = false;

/** Cached DOM references — resolved once in initUI(). */
let _panel      = null;
let _titleEl    = null;
let _bodyEl     = null;
let _closeBtnEl = null;

/** Element that had focus before the panel opened — restored on close. */
let _focusReturnEl = null;

/* ============================================================
   PUBLIC API
   ============================================================ */

/**
 * initUI(getLocationByIdFn, options)
 *
 * Registers all event listeners and caches DOM references.
 * Must be called once after the DOM is ready, passing the
 * getLocationById function from data.js and optional building getters.
 *
 * @param {Function} getLocationByIdFn — data.js getLocationById()
 * @param {Object}   [options]         — { getBuildingById, getBuildingByLocationId }
 */
export function initUI(getLocationByIdFn, options = {}) {
  _getLocationById         = getLocationByIdFn;
  _getBuildingById         = options.getBuildingById         ?? null;
  _getBuildingByLocationId = options.getBuildingByLocationId ?? null;

  // Cache panel elements
  _panel      = document.getElementById('info-card-panel');
  _titleEl    = document.getElementById('info-card-title');
  _bodyEl     = document.getElementById('info-card-body');
  _closeBtnEl = document.getElementById('btn-close-info-card');

  if (!_panel) {
    console.error('[CampusNav:ui] #info-card-panel not found in the DOM.');
    return;
  }

  // ── Close button ────────────────────────────────────────────────────────────
  if (_closeBtnEl) {
    _closeBtnEl.addEventListener('click', closeInfoCard);
  }

  // ── Keyboard: Escape closes the panel ───────────────────────────────────────
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && _isPanelOpen) {
      closeInfoCard();
    }
  });

  // ── Click outside the panel closes it ───────────────────────────────────────
  // Excluded: clicks inside the panel itself, map markers, clickable building
  // zones, the QR panel, and the QR open button.
  document.addEventListener('click', (e) => {
    if (
      _isPanelOpen &&
      !_panel.contains(e.target) &&
      !e.target.closest('.map-marker') &&
      !e.target.closest('.campus-zone') &&
      !e.target.closest('#qr-panel') &&
      e.target.id !== 'btn-qr-panel'
    ) {
      closeInfoCard();
    }
  });

  // ── Custom event fired by map.js when a map marker is clicked ──────────────
  document.addEventListener('campusnav:markerclick', (e) => {
    openInfoCard(e.detail?.locationId);
  });

  // ── Custom event fired by campus-overlay.js when a building zone is clicked ─
  document.addEventListener('campusnav:buildingclick', (e) => {
    openBuildingCard(e.detail?.buildingId);
  });
}

/**
 * openInfoCard(locationId)
 *
 * Looks up the location by id, populates the card body, and slides the
 * panel into view. If the id is unknown or empty, shows a graceful error.
 *
 * @param {string} locationId
 */
export function openInfoCard(locationId) {
  if (!_panel) return;

  if (!locationId || typeof locationId !== 'string') {
    _showCardError('No location selected.');
    return;
  }

  if (!_getLocationById) {
    _showCardError('Data module not ready. Please try again.');
    return;
  }

  const location = _getLocationById(locationId);

  if (!location) {
    _showCardError(`Location "${_escapeHtml(locationId)}" was not found. It may not have been configured yet.`);
    // Still open the panel to show the message
    _openPanel();
    return;
  }

  _openLocationId = locationId;
  _isPanelOpen    = true;
  populateInfoCard(location);
  _openPanel();
}

/**
 * openBuildingCard(buildingId)
 *
 * Looks up a campus building zone by id, renders its overview, approximate
 * footprint notice, entrances, and contained departments/facilities, and
 * slides the existing info panel into view.
 *
 * @param {string} buildingId
 */
export function openBuildingCard(buildingId) {
  if (!_panel) return;

  if (!buildingId || typeof buildingId !== 'string') {
    _showCardError('No building selected.');
    return;
  }

  if (!_getBuildingById) {
    _showCardError('Building data not ready. Please try again.');
    return;
  }

  const building = _getBuildingById(buildingId);
  if (!building) {
    _showCardError(`Building "${_escapeHtml(buildingId)}" was not found.`);
    return;
  }

  _openLocationId = building.hubId ?? null;
  _isPanelOpen    = true;
  populateBuildingCard(building);
  _openPanel();
}

/**
 * closeInfoCard()
 *
 * Slides the panel out of view and resets internal state.
 */
export function closeInfoCard() {
  if (!_panel) return;

  _panel.classList.remove('open');
  _panel.setAttribute('aria-hidden', 'true');
  _openLocationId = null;
  _isPanelOpen    = false;

  // Return keyboard focus to the element that triggered the open
  if (_focusReturnEl && typeof _focusReturnEl.focus === 'function') {
    _focusReturnEl.focus();
    _focusReturnEl = null;
  }
}

/**
 * populateInfoCard(location)
 *
 * Fills the card body with the building's details.
 * All fields except id, name, category and coordinates are optional.
 *
 * @param {Object} location — a validated location object from data.js
 */
export function populateInfoCard(location) {
  if (!_bodyEl || !_titleEl) return;

  _titleEl.textContent = location.name ?? 'Location Information';

  const categorySlug   = location.category ?? '';
  const owningBuilding = _getBuildingByLocationId ? _getBuildingByLocationId(location.id) : null;
  const isBuildingHub  = Boolean(owningBuilding && owningBuilding.hubId === location.id);
  const isSelfEntrance = Boolean(
    owningBuilding?.entranceIds?.includes(location.id) ||
    location.id === 'college-entrance' ||
    location.id.includes('entrance')
  );

  const badgeHtml = _buildCategoryBadgeHtml(categorySlug);
  const heroHtml  = _buildMediaOrHeroHtml(
    location.imagePath,
    location.name,
    categorySlug,
    isBuildingHub ? 'Campus Building / Facility' : (owningBuilding ? `Inside ${owningBuilding.name}` : 'Campus Destination')
  );

  const descHtml = _buildLocationDescriptionHtml(location, owningBuilding, isBuildingHub, isSelfEntrance);
  const detailsHtml = _buildLocationDetailsGridHtml(location, owningBuilding, isBuildingHub);

  let buildingExtraHtml = '';
  if (isBuildingHub) {
    buildingExtraHtml = _buildBuildingSectionsHtml(owningBuilding);
  } else {
    const parentLinkHtml = owningBuilding
      ? `<div class="building-parent-link">
           <span class="building-parent-label">Parent building: <strong>${_escapeHtml(owningBuilding.name)}</strong></span>
           <button type="button" class="btn btn-secondary btn-compact" data-open-building="${_escapeHtml(owningBuilding.id)}">
             View Building
           </button>
         </div>`
      : '';

    const entranceHtml = _buildLocationEntranceSectionHtml(location, owningBuilding, isSelfEntrance);
    buildingExtraHtml = `${parentLinkHtml}${entranceHtml}`;
  }

  const navBtnHtml = `<button
    class="btn btn-primary info-card-nav-btn"
    id="btn-navigate-here"
    data-nav-id="${_escapeHtml(location.id)}"
    data-location-id="${_escapeHtml(location.id)}"
    aria-label="Set ${_escapeHtml(location.name)} as navigation destination"
  >Navigate Here</button>`;

  _bodyEl.innerHTML = `
    ${heroHtml}
    ${badgeHtml}
    ${descHtml}
    ${detailsHtml}
    ${buildingExtraHtml}
    <div class="info-card-divider"></div>
    ${navBtnHtml}`;

  _wireCardActions();
}

/**
 * populateBuildingCard(building)
 *
 * Fills the info panel with a campus building zone's details:
 * name, category, description/fallback, recorded floors, associated
 * destination counts, approximate/verified footprint notice, entrances,
 * contained departments/labs/facilities, and Navigate Here actions.
 *
 * @param {Object} building — validated entry from campus-buildings.json
 */
export function populateBuildingCard(building) {
  if (!_bodyEl || !_titleEl) return;

  _titleEl.textContent = building.name ?? 'Building Information';

  const hubLoc       = building.hubId && _getLocationById ? _getLocationById(building.hubId) : null;
  const categorySlug = building.category ?? hubLoc?.category ?? '';
  const badgeHtml    = _buildCategoryBadgeHtml(categorySlug);
  const heroHtml     = _buildMediaOrHeroHtml(
    building.imagePath || hubLoc?.imagePath,
    building.name,
    categorySlug,
    building.isApproximate ? 'Campus Building Zone (Approximate)' : 'Campus Building'
  );

  const descHtml    = _buildBuildingDescriptionHtml(building, hubLoc);
  const detailsHtml = _buildBuildingDetailsGridHtml(building, hubLoc);
  const sections    = _buildBuildingSectionsHtml(building);

  const primaryNavHtml = hubLoc
    ? `<div class="info-card-divider"></div>
       <button
         class="btn btn-primary info-card-nav-btn"
         id="btn-navigate-here"
         data-nav-id="${_escapeHtml(hubLoc.id)}"
         data-location-id="${_escapeHtml(hubLoc.id)}"
         aria-label="Set ${_escapeHtml(building.name)} as navigation destination"
       >Navigate to ${_escapeHtml(building.name)}</button>`
    : '';

  _bodyEl.innerHTML = `
    ${heroHtml}
    ${badgeHtml}
    ${descHtml}
    ${detailsHtml}
    ${sections}
    ${primaryNavHtml}`;

  _wireCardActions();
}

/**
 * handleDeepLink()
 *
 * Checks the URL for a ?location=<id> parameter.
 * If found and valid, opens the info card for that location.
 * Called once from app.js after all data is loaded.
 */
export function handleDeepLink() {
  try {
    const params = new URLSearchParams(window.location.search);
    const rawId  = params.get('location');
    if (rawId === null) return;

    const locationId = rawId.trim();
    if (!locationId) {
      _showCardError('The scanned QR code is missing a destination ID.');
      return;
    }

    const loc = _getLocationById ? _getLocationById(locationId) : null;
    if (!loc || loc.isJunction) {
      _showCardError(`Destination "${locationId}" was not found or cannot be navigated to directly.`);
      return;
    }

    openInfoCard(locationId);
    document.dispatchEvent(
      new CustomEvent('campusnav:locationfocus', { detail: { locationId } })
    );
  } catch (err) {
    // URLSearchParams may throw in very old browsers — fail silently
    console.warn('[CampusNav:ui] Could not parse URL parameters:', err.message);
  }
}

/* ============================================================
   PRIVATE HELPERS
   ============================================================ */

/**
 * _openPanel()
 * Slides the panel into view, updates ARIA, and traps focus.
 */
function _openPanel() {
  if (!_panel) return;

  // Remember what was focused before we opened the panel
  _focusReturnEl = document.activeElement;
  _isPanelOpen   = true;

  _panel.setAttribute('aria-hidden', 'false');
  _panel.classList.add('open');

  // Move focus into the panel for keyboard users
  // We target the close button as the first focusable element
  requestAnimationFrame(() => {
    if (_closeBtnEl) _closeBtnEl.focus();
  });
}

function _buildCategoryBadgeHtml(categorySlug) {
  if (!categorySlug) return '';
  const categoryLabel = CATEGORY_LABELS[categorySlug] ?? categorySlug;
  const categoryIcon  = CATEGORY_ICONS[categorySlug] ?? '📍';
  return `<span class="category-badge badge-${categorySlug}" role="note" aria-label="Category: ${_escapeHtml(categoryLabel)}"><span aria-hidden="true">${categoryIcon}</span> ${_escapeHtml(categoryLabel)}</span>`;
}

function _buildMediaOrHeroHtml(imagePath, altText, categorySlug, subtitle) {
  if (imagePath && imagePath.trim()) {
    return `<img
      src="${_escapeHtml(imagePath.trim())}"
      alt="${_escapeHtml(altText)}"
      class="info-card-image"
      onerror="this.src='${PLACEHOLDER_IMAGE}'; this.onerror=null;"
    />`;
  }

  const icon  = CATEGORY_ICONS[categorySlug] ?? '📍';
  const badge = `badge-${categorySlug || 'academic'}`;
  return `
    <div class="info-card-hero" role="img" aria-label="${_escapeHtml(altText)}">
      <div class="info-card-hero-icon ${badge}" aria-hidden="true">${icon}</div>
      <div class="info-card-hero-text">
        <span class="info-card-hero-subtitle">${_escapeHtml(subtitle)}</span>
        <span class="info-card-hero-note">No verified photograph recorded yet</span>
      </div>
    </div>`;
}

function _getBuildingStats(building) {
  const excludeIds = new Set([
    ...(building.hubId ? [building.hubId] : []),
    ...(building.entranceIds ?? [])
  ]);

  const members = (building.memberIds ?? [])
    .filter(id => !excludeIds.has(id))
    .map(id => (_getLocationById ? _getLocationById(id) : null))
    .filter(Boolean);

  const entrances = (building.entranceIds ?? [])
    .map(id => (_getLocationById ? _getLocationById(id) : null))
    .filter(Boolean);

  const hubLoc = building.hubId && _getLocationById ? _getLocationById(building.hubId) : null;
  const floorSources = [...members, ...(hubLoc ? [hubLoc] : [])];
  const recordedFloors = [...new Set(
    floorSources.map(m => m.floor).filter(f => typeof f === 'number' && f >= 1)
  )].sort((a, b) => a - b);

  const uniqueAssociated = new Set([
    ...(building.hubId ? [building.hubId] : []),
    ...members.map(m => m.id),
    ...entrances.map(e => e.id)
  ]);

  return {
    members,
    entrances,
    recordedFloors,
    totalCount: uniqueAssociated.size
  };
}

function _buildLocationDescriptionHtml(location, owningBuilding, isBuildingHub, isSelfEntrance) {
  if (location.description && location.description.trim()) {
    return `<p class="info-card-description">${_escapeHtml(location.description.trim())}</p>`;
  }

  const categoryLabel = CATEGORY_LABELS[location.category] ?? location.category ?? 'campus';
  let summary = '';

  if (isBuildingHub && owningBuilding) {
    const stats = _getBuildingStats(owningBuilding);
    if (stats.members.length > 0 && stats.entrances.length > 0) {
      summary = `${location.name} is a ${categoryLabel} building grouping ${stats.members.length} recorded internal destination(s) and ${stats.entrances.length} recorded entrance(s).`;
    } else if (stats.members.length > 0) {
      summary = `${location.name} is a ${categoryLabel} building grouping ${stats.members.length} recorded internal destination(s).`;
    } else if (stats.entrances.length > 0) {
      summary = `${location.name} is a ${categoryLabel} facility accessed via ${stats.entrances.length} recorded entrance(s).`;
    } else {
      summary = `${location.name} is a ${categoryLabel} facility on the GSSSIETW campus.`;
    }
  } else if (isSelfEntrance && owningBuilding) {
    summary = `${location.name} is a recorded ${categoryLabel} access point for ${owningBuilding.name}.`;
  } else if (owningBuilding) {
    const floorPart = typeof location.floor === 'number' && location.floor >= 1
      ? ` on Floor ${location.floor}`
      : '';
    summary = `${location.name} is a ${categoryLabel} destination located inside ${owningBuilding.name}${floorPart}.`;
  } else {
    summary = `${location.name} is a ${categoryLabel} destination on the GSSSIETW campus.`;
  }

  return `
    <p class="info-card-description">${_escapeHtml(summary)}</p>
    <p class="info-card-missing-note">Detailed description and accessibility survey have not yet been recorded.</p>`;
}

function _buildBuildingDescriptionHtml(building, hubLoc) {
  const explicitDesc = (building.description && building.description.trim()) ||
                       (hubLoc?.description && hubLoc.description.trim());
  if (explicitDesc) {
    return `<p class="info-card-description">${_escapeHtml(explicitDesc)}</p>`;
  }

  const categoryLabel = CATEGORY_LABELS[building.category] ?? building.category ?? 'campus';
  const stats = _getBuildingStats(building);

  let summary = '';
  if (stats.members.length > 0 && stats.entrances.length > 0) {
    summary = `${building.name} is a ${categoryLabel} building containing ${stats.members.length} recorded department(s)/facility(ies) and ${stats.entrances.length} recorded entrance(s).`;
  } else if (stats.members.length > 0) {
    summary = `${building.name} is a ${categoryLabel} building containing ${stats.members.length} recorded department(s)/facility(ies).`;
  } else if (stats.entrances.length > 0) {
    summary = `${building.name} is a ${categoryLabel} facility with ${stats.entrances.length} recorded entrance(s).`;
  } else {
    summary = `${building.name} is a ${categoryLabel} campus facility.`;
  }

  return `
    <p class="info-card-description">${_escapeHtml(summary)}</p>
    <p class="info-card-missing-note">Detailed building description and accessibility survey have not yet been recorded.</p>`;
}

function _buildLocationDetailsGridHtml(location, owningBuilding, isBuildingHub) {
  const rows = [];

  // Building / facility association
  if (isBuildingHub && owningBuilding) {
    const stats = _getBuildingStats(owningBuilding);
    const assocText = stats.members.length > 0
      ? `${owningBuilding.name} (${stats.totalCount} associated destinations)`
      : `${owningBuilding.name} (Primary facility)`;
    rows.push({ label: 'Association', value: assocText });
  } else if (owningBuilding) {
    rows.push({ label: 'Parent Building', value: owningBuilding.name });
  } else {
    rows.push({ label: 'Association', value: 'Standalone campus destination' });
  }

  // Floor (strictly recorded only)
  if (typeof location.floor === 'number' && location.floor >= 1) {
    rows.push({ label: 'Floor', value: `Floor ${location.floor}` });
  } else if (isBuildingHub && owningBuilding) {
    const stats = _getBuildingStats(owningBuilding);
    rows.push({
      label: 'Recorded Floors',
      value: stats.recordedFloors.length > 0
        ? stats.recordedFloors.map(f => `Floor ${f}`).join(', ')
        : 'Not yet recorded'
    });
  } else {
    rows.push({ label: 'Floor', value: 'Not yet recorded' });
  }

  // Accessibility (strictly recorded only)
  if (typeof location.accessible === 'boolean') {
    rows.push({
      label: 'Accessibility',
      value: location.accessible ? 'Wheelchair accessible' : 'Not confirmed accessible'
    });
  } else {
    rows.push({ label: 'Accessibility', value: 'Not yet surveyed' });
  }

  return `<dl class="info-card-details">${rows.map(r => `
    <div class="info-card-detail-row">
      <dt>${_escapeHtml(r.label)}</dt>
      <dd>${_escapeHtml(r.value)}</dd>
    </div>`).join('')}</dl>`;
}

function _buildBuildingDetailsGridHtml(building, hubLoc) {
  const stats = _getBuildingStats(building);
  const assocSummary = stats.members.length > 0
    ? `${stats.totalCount} total (${stats.members.length} internal, ${stats.entrances.length} entrance${stats.entrances.length === 1 ? '' : 's'})`
    : `${stats.totalCount} primary destination${stats.totalCount === 1 ? '' : 's'}`;

  const floorsText = stats.recordedFloors.length > 0
    ? stats.recordedFloors.map(f => `Floor ${f}`).join(', ')
    : 'Not yet recorded';

  const accessibleVal = typeof building.accessible === 'boolean'
    ? building.accessible
    : (typeof hubLoc?.accessible === 'boolean' ? hubLoc.accessible : null);

  const accessText = accessibleVal === true
    ? 'Wheelchair accessible'
    : (accessibleVal === false ? 'Not confirmed accessible' : 'Not yet surveyed');

  const rows = [
    { label: 'Associated Destinations', value: assocSummary },
    { label: 'Recorded Floors', value: floorsText },
    { label: 'Accessibility', value: accessText }
  ];

  return `<dl class="info-card-details">${rows.map(r => `
    <div class="info-card-detail-row">
      <dt>${_escapeHtml(r.label)}</dt>
      <dd>${_escapeHtml(r.value)}</dd>
    </div>`).join('')}</dl>`;
}

function _buildLocationEntranceSectionHtml(location, owningBuilding, isSelfEntrance) {
  if (!owningBuilding) {
    return `
      <div class="building-card-section">
        <h3 class="building-section-heading">Entrances</h3>
        <p class="building-empty-note">Entrance information has not yet been surveyed for this location.</p>
      </div>`;
  }

  const entrances = (owningBuilding.entranceIds ?? [])
    .map(id => (_getLocationById ? _getLocationById(id) : null))
    .filter(Boolean);

  if (isSelfEntrance) {
    const otherEntrances = entrances.filter(e => e.id !== location.id);
    const otherHtml = otherEntrances.length > 0
      ? `<ul class="building-facility-list">${otherEntrances.map(ent => `
          <li class="building-facility-item">
            <div class="building-facility-info">
              <span class="building-facility-name">${_escapeHtml(ent.name)}</span>
              <span class="building-facility-meta">Other recorded entrance</span>
            </div>
            <button type="button" class="btn btn-secondary btn-compact" data-nav-id="${_escapeHtml(ent.id)}"
                    aria-label="Navigate to ${_escapeHtml(ent.name)}">Navigate Here</button>
          </li>`).join('')}</ul>`
      : '';
    return `
      <div class="building-card-section">
        <h3 class="building-section-heading">Entrance Access</h3>
        <p class="building-empty-note">This destination is a recorded campus/building entrance.</p>
        ${otherHtml}
      </div>`;
  }

  if (entrances.length > 0) {
    return `
      <div class="building-card-section">
        <h3 class="building-section-heading">Recorded Entrances (${entrances.length})</h3>
        <ul class="building-facility-list">${entrances.map(ent => `
          <li class="building-facility-item">
            <div class="building-facility-info">
              <span class="building-facility-name">${_escapeHtml(ent.name)}</span>
              <span class="building-facility-meta">Access to ${_escapeHtml(owningBuilding.name)}</span>
            </div>
            <button type="button" class="btn btn-secondary btn-compact" data-nav-id="${_escapeHtml(ent.id)}"
                    aria-label="Navigate to ${_escapeHtml(ent.name)}">Navigate Here</button>
          </li>`).join('')}</ul>
      </div>`;
  }

  return `
    <div class="building-card-section">
      <h3 class="building-section-heading">Entrances</h3>
      <p class="building-empty-note">Entrance information has not yet been surveyed for ${_escapeHtml(owningBuilding.name)}.</p>
    </div>`;
}

function _buildBuildingSectionsHtml(building) {
  // 1. Footprint status notice
  const footprintNotice = building.isApproximate
    ? `<div class="building-approx-notice" role="note">ℹ️ Approximate building zone — exact footprint not surveyed.</div>`
    : `<div class="building-verified-notice" role="note">✓ Verified building footprint</div>`;

  const stats = _getBuildingStats(building);

  // 2. Recorded entrances
  let entrancesHtml = '';
  if (stats.entrances.length > 0) {
    const entItems = stats.entrances.map(ent => `
      <li class="building-facility-item">
        <div class="building-facility-info">
          <span class="building-facility-name">${_escapeHtml(ent.name)}</span>
          <span class="building-facility-meta">Recorded entrance</span>
        </div>
        <button type="button" class="btn btn-secondary btn-compact" data-nav-id="${_escapeHtml(ent.id)}"
                aria-label="Navigate to ${_escapeHtml(ent.name)}">Navigate Here</button>
      </li>`).join('');
    entrancesHtml = `
      <div class="building-card-section">
        <h3 class="building-section-heading">Entrances (${stats.entrances.length})</h3>
        <ul class="building-facility-list">${entItems}</ul>
      </div>`;
  } else {
    entrancesHtml = `
      <div class="building-card-section">
        <h3 class="building-section-heading">Entrances</h3>
        <p class="building-empty-note">Entrance information has not yet been surveyed for this building.</p>
      </div>`;
  }

  // 3. Departments, labs, offices & facilities inside this building (excluding hub & entrances)
  let contentsHtml = '';
  if (stats.members.length > 0) {
    const memberItems = stats.members.map(loc => {
      const catLabel = CATEGORY_LABELS[loc.category] ?? loc.category;
      const catIcon  = CATEGORY_ICONS[loc.category] ?? '📍';
      const metaParts = [`${catIcon} ${catLabel}`];
      if (typeof loc.floor === 'number' && loc.floor >= 1) {
        metaParts.push(`Floor ${loc.floor}`);
      }
      return `
        <li class="building-facility-item">
          <div class="building-facility-info">
            <span class="building-facility-name">${_escapeHtml(loc.name)}</span>
            <span class="building-facility-meta">${_escapeHtml(metaParts.join(' · '))}</span>
          </div>
          <button type="button" class="btn btn-primary btn-compact" data-nav-id="${_escapeHtml(loc.id)}"
                  aria-label="Navigate to ${_escapeHtml(loc.name)}">Navigate Here</button>
        </li>`;
    }).join('');

    contentsHtml = `
      <div class="building-card-section">
        <h3 class="building-section-heading">Departments, Labs &amp; Facilities (${stats.members.length})</h3>
        <ul class="building-facility-list">${memberItems}</ul>
      </div>`;
  } else {
    contentsHtml = `
      <div class="building-card-section">
        <h3 class="building-section-heading">Departments, Labs &amp; Facilities</h3>
        <p class="building-empty-note">No separate internal departments or sub-facilities are recorded for this building.</p>
      </div>`;
  }

  return `
    ${footprintNotice}
    ${entrancesHtml}
    ${contentsHtml}`;
}

function _wireCardActions() {
  if (!_bodyEl) return;

  _bodyEl.querySelectorAll('[data-nav-id]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetId = btn.getAttribute('data-nav-id');
      if (targetId) _setNavigationDestination(targetId);
    });
  });

  _bodyEl.querySelectorAll('[data-open-building]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const bldgId = btn.getAttribute('data-open-building');
      if (bldgId) openBuildingCard(bldgId);
    });
  });
}

/**
 * _showCardError(message)
 * Renders an error state inside the card body and opens the panel.
 */
function _showCardError(message) {
  if (_titleEl) _titleEl.textContent = 'Location Not Found';
  if (_bodyEl) {
    _bodyEl.innerHTML = `
      <p class="empty-state-message">⚠️ ${_escapeHtml(message)}</p>
      <div class="info-card-divider"></div>
      <button type="button" class="btn btn-secondary info-card-nav-btn" id="btn-dismiss-card-error">
        Explore Campus Map
      </button>`;
    document.getElementById('btn-dismiss-card-error')?.addEventListener('click', () => {
      closeInfoCard();
    });
  }
  _openPanel();
}

/**
 * _setNavigationDestination(locationId)
 *
 * Pre-fills the destination <select> in the navigation panel with the
 * given location id and scrolls the sidebar to the navigation section.
 * The user still has to choose an origin and press "Find Route".
 *
 * @param {string} locationId
 */
function _setNavigationDestination(locationId) {
  const selectDest = document.getElementById('nav-destination');
  if (!selectDest) return;

  // Set the destination dropdown value
  selectDest.value = locationId;

  // If the value wasn't found in the options (data not loaded), warn and exit
  if (selectDest.value !== locationId) {
    console.warn(`[CampusNav:ui] Could not set navigation destination — "${locationId}" not found in the select options.`);
    return;
  }

  // Close the info card so the navigation panel is visible
  closeInfoCard();

  // On mobile (≤768px), open the bottom-sheet sidebar so the directions form is visible
  const sidebar = document.getElementById('app-sidebar');
  if (sidebar && !sidebar.classList.contains('mobile-open')) {
    sidebar.classList.add('mobile-open');
    document.getElementById('fab-open-sidebar')?.classList.add('hidden');
    document.getElementById('btn-mobile-menu')?.setAttribute('aria-expanded', 'true');
  }

  // Scroll the sidebar to the navigation section
  const navSection = document.getElementById('nav-heading');
  if (navSection) {
    navSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // If live GPS origin is already selected, immediately calculate route to the chosen destination
  const selectOrigin = document.getElementById('nav-origin');
  if (selectOrigin?.value === '__current_location__') {
    document.getElementById('btn-find-route')?.click();
    return;
  }

  // Focus the origin select so the user knows where to click next
  if (selectOrigin) {
    requestAnimationFrame(() => selectOrigin.focus());
  }
}

/**
 * _escapeHtml(str)
 * Minimal HTML-escape to prevent XSS when injecting location data
 * into innerHTML.
 *
 * @param {string} str
 * @returns {string}
 */
function _escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/'/g,  '&#39;');
}
