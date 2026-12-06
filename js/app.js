/**
 * app.js — Application entry point
 * Campus Navigation System
 * GSSS Institute of Engineering and Technology for Women, Mysuru
 *
 * Responsibility:
 *   Bootstraps the application by wiring all JS modules together.
 *   Called as a module from index.html via <script type="module">.
 *
 * Status: All sub-tasks complete (Sub-Tasks 1–8).
 *
 * Startup sequence:
 *   1. initMap()              — Leaflet map on Mysuru city centre
 *   2. showEmptyStatePlaceholder() — overlay while data loads
 *   3. loadCampusData()       — fetch + validate campus-data.json
 *   4. buildSearchIndex()     — prepare search index
 *   5. renderMarkers()        — place markers or keep placeholder
 *   6. _initSearchControls()  — wire search input + category chips
 *   7. _renderResults()       — populate sidebar list
 *   8. _initNavPanel()        — Dijkstra navigation panel
 *   9. initUI()               — building info card + deep link
 *  10. handleDeepLink()       — ?location= URL parameter
 *  11. initQRPanel()          — QR code generator panel
 *  12. _initMobileMenu()      — FAB + hamburger sidebar toggle
 */

import {
  loadCampusData,
  loadCampusBuildings,
  getLocations,
  getDestinationLocations,
  getEdges,
  getLocationById,
  getGraph,
  getCampusBuildings,
  getBuildingById,
  getBuildingByLocationId,
  isIndoorEdge,
  DATA_READY
} from './data.js';

import {
  initMap,
  getMapInstance,
  getBaseLayers,
  renderMarkers,
  focusCampusView,
  showEmptyStatePlaceholder,
  highlightMarkers,
  panToLocation,
  drawPath,
  clearPath,
  setUserLocation,
  clearUserLocation
} from './map.js';

import {
  startLiveTracking,
  stopLiveTracking,
  findNearestGraphNode,
  shouldRecalculateRoute,
  isAccuracyPoor,
  getTrackingState,
  MAX_CAMPUS_SNAP_DISTANCE_METRES
} from './location.js';

import {
  initCampusOverlay,
  getCampusOverlayBounds
} from './campus-overlay.js';

import {
  buildSearchIndex,
  filterLocations,
  getIndexSize
} from './search.js';

import {
  dijkstra,
  getWalkingTime
} from './navigation.js';

import {
  initUI,
  handleDeepLink,
  openBuildingCard,
  closeInfoCard
} from './ui.js';

import {
  initQRPanel
} from './qr.js';

import {
  initDemoMode
} from './demo.js';

/* ============================================================
   CATEGORY DISPLAY LABELS
   Maps each category slug to the human-readable label shown in
   the sidebar result items.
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

/* ============================================================
   CATEGORY DOT COLOURS
   These match the CSS custom properties defined in main.css
   (--cat-*) so result items get the same colour as map markers.
   ============================================================ */
const CATEGORY_COLOURS = {
  'academic':          '#1565c0',
  'administrative':    '#4a148c',
  'library':           '#2e7d32',
  'laboratories':      '#e65100',
  'food-refreshments': '#c62828',
  'sports-recreation': '#00695c',
  'hostel':            '#6a1b9a',
  'amenities':         '#37474f',
  'entrance-parking':  '#795548'
};

/* ============================================================
   MODULE-LEVEL STATE
   Tracks the current search query and active category filters
   so both can be applied together on every change.
   ============================================================ */

/** Current text in the search input. */
let _currentQuery = '';

/** Set of category slugs whose chips are currently pressed/active. */
const _activeCategories = new Set();

const CURRENT_LOCATION_VALUE = '__current_location__';

const _liveNavState = {
  isOriginMode:       false,
  latestCoords:       null,
  lastRoutedCoords:   null,
  lastRoutedAtMs:     0,
  lastDestinationId:  '',
  hasInitialPan:      false,
  allLocations:       []
};

/* ============================================================
   ENTRY POINT
   ============================================================ */

/**
 * init()
 * Main async entry point.
 * Runs once the DOM is fully parsed (DOMContentLoaded).
 */
async function init() {
  // Step 1: Initialise the Leaflet map so tiles render immediately.
  initMap();

  // Step 2: Show placeholder overlay while data loads.
  showEmptyStatePlaceholder();

  // Step 3: Fetch and validate campus-data.json and campus-buildings.json.
  await loadCampusData();
  await loadCampusBuildings();

  // Step 4: Separate all nodes (including junctions) from user-facing destinations.
  const allLocations         = DATA_READY ? getLocations() : [];
  const destinationLocations = DATA_READY ? getDestinationLocations() : [];
  const buildings            = DATA_READY ? getCampusBuildings() : [];
  buildSearchIndex(destinationLocations);

  // Step 5: Render map markers for destinations (excluding internal junctions)
  // and attach the Phase 1 campus overlay layers to the same map instance.
  renderMarkers(destinationLocations, { buildings });
  if (allLocations.length > 0) {
    initCampusOverlay(getMapInstance(), {
      locations:  allLocations,
      edges:      getEdges(),
      buildings,
      isIndoorEdge,
      baseLayers: getBaseLayers()
    });
  }
  _initFocusCampusControl(allLocations.length > 0);

  // Step 6: Activate search and category chip controls.
  _initSearchControls(destinationLocations);

  // Step 7: Render the initial results list (all destinations or empty state).
  _renderResults(destinationLocations);

  // Step 8: Wire up the navigation panel (Dijkstra engine).
  // Dropdowns list destinations only; routing & path drawing use allLocations (including junctions).
  _initNavPanel(destinationLocations, allLocations);

  // Step 9: Initialise the building info card UI.
  // Pass getters so ui.js can render both individual destinations and building zones.
  initUI(getLocationById, {
    getBuildingById,
    getBuildingByLocationId
  });

  // Step 10: Handle ?location= URL parameter deep link.
  // Must run after initUI() so the info card is ready to open.
  document.addEventListener('campusnav:locationfocus', (e) => {
    const id = e.detail?.locationId;
    if (id) panToLocation(id, allLocations);
  });
  handleDeepLink();

  // Step 11: Initialise the QR code panel (destinations only, no junctions).
  initQRPanel(destinationLocations);

  // Step 12: Wire up the mobile sidebar FAB.
  _initMobileMenu();

  // Step 13: Wire up Guided Demo Mode for project presentations.
  initDemoMode({
    focusCampus: () => focusCampusView(getCampusOverlayBounds()),
    openBuildingCard: (buildingId) => openBuildingCard(buildingId),
    closeInfoCard: () => closeInfoCard(),
    applySearch: (query) => {
      const searchInput = document.getElementById('search-input');
      _currentQuery = String(query ?? '');
      if (searchInput) searchInput.value = _currentQuery;
      _applyFilters();
    },
    clearSearch: () => {
      const searchInput = document.getElementById('search-input');
      _currentQuery = '';
      if (searchInput) searchInput.value = '';
      _activeCategories.clear();
      document.querySelectorAll('.category-chip').forEach(c => {
        c.classList.remove('active');
        c.setAttribute('aria-pressed', 'false');
      });
      _applyFilters();
    },
    demonstrateRoute: (originId, destId) => {
      const selectOrigin = document.getElementById('nav-origin');
      const selectDest   = document.getElementById('nav-destination');
      const btnFind      = document.getElementById('btn-find-route');
      if (!selectOrigin || !selectDest || !btnFind) return;
      if (_liveNavState.isOriginMode) {
        document.dispatchEvent(new CustomEvent('campusnav:stoplocation'));
      }
      selectOrigin.value = originId;
      selectDest.value   = destId;
      btnFind.click();
    },
    clearRoute: () => {
      document.getElementById('btn-clear-route')?.click();
    }
  });
}

/* ============================================================
   SEARCH + CATEGORY FILTER WIRING
   ============================================================ */

/**
 * _initSearchControls(locations)
 *
 * Enables the search input and all nine category chips, then attaches
 * event listeners so every change triggers a re-filter and re-render.
 *
 * @param {Array<Object>} locations — validated locations from data.js
 */
function _initSearchControls(locations) {
  const searchInput = document.getElementById('search-input');
  const chips       = document.querySelectorAll('.category-chip');

  const hasData = locations.length > 0;

  // --- Enable or disable controls based on whether data exists ---
  if (searchInput) {
    searchInput.disabled = !hasData;
    if (hasData) {
      searchInput.placeholder = 'Search buildings, labs, canteen…';
    } else {
      searchInput.placeholder = 'No campus data configured';
    }
  }

  chips.forEach(chip => {
    chip.disabled = !hasData;
  });

  // If no data, nothing to wire up — the empty state is shown by _renderResults
  if (!hasData) return;

  // --- Search input: re-filter on every keystroke ---
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      _currentQuery = searchInput.value;
      _applyFilters();
    });

    // Clear button (the browser's native ✕ inside type="search")
    searchInput.addEventListener('search', () => {
      _currentQuery = searchInput.value;
      _applyFilters();
    });
  }

  // --- Category chips: toggle active state on click ---
  chips.forEach(chip => {
    chip.addEventListener('click', () => {
      const category = chip.dataset.category;
      if (!category) return;

      if (_activeCategories.has(category)) {
        // Deactivate
        _activeCategories.delete(category);
        chip.classList.remove('active');
        chip.setAttribute('aria-pressed', 'false');
      } else {
        // Activate
        _activeCategories.add(category);
        chip.classList.add('active');
        chip.setAttribute('aria-pressed', 'true');
      }

      _applyFilters();
    });
  });

  // --- Clear filter link ---
  const clearSearchBtn = document.getElementById('btn-clear-search');
  if (clearSearchBtn) {
    clearSearchBtn.addEventListener('click', () => {
      _currentQuery = '';
      if (searchInput) searchInput.value = '';
      _activeCategories.clear();
      chips.forEach(c => {
        c.classList.remove('active');
        c.setAttribute('aria-pressed', 'false');
      });
      _applyFilters();
    });
  }
}

/**
 * _applyFilters()
 *
 * Runs the current query + active categories through filterLocations(),
 * then re-renders the sidebar list and updates map marker highlighting.
 * Called by both the search input listener and chip click listeners.
 */
function _applyFilters() {
  const results = filterLocations(_currentQuery, [..._activeCategories]);
  _renderResults(results);

  // Highlight matching markers on the map; pass null to reset all dimming
  // when both filters are cleared.
  const hasFilters = _currentQuery.trim().length > 0 || _activeCategories.size > 0;
  if (hasFilters) {
    highlightMarkers(results.map(loc => loc.id));
  } else {
    highlightMarkers(null);   // Reset — un-dim all markers
  }
}

/* ============================================================
   RESULTS RENDERING
   ============================================================ */

/**
 * _renderResults(results)
 *
 * Clears the sidebar results list and re-populates it with the given
 * filtered locations. Shows an appropriate empty-state message when
 * there are no results or no campus data at all.
 *
 * @param {Array<Object>} results — filtered location objects to display
 */
function _renderResults(results) {
  const list        = document.getElementById('search-results');
  const countBadge  = document.getElementById('search-count-badge');
  const clearBtn    = document.getElementById('btn-clear-search');
  const totalCount  = getIndexSize();
  const hasFilters  = _currentQuery.trim().length > 0 || _activeCategories.size > 0;

  if (countBadge) {
    if (totalCount === 0) {
      countBadge.textContent = '0 locations';
    } else if (hasFilters) {
      countBadge.textContent = `${results.length} of ${totalCount} matching`;
    } else {
      countBadge.textContent = `${totalCount} destinations`;
    }
  }

  if (clearBtn) {
    clearBtn.classList.toggle('hidden', !hasFilters);
  }

  if (!list) return;

  // Clear existing content
  list.innerHTML = '';

  // --- Case 1: No campus data at all ---
  if (getIndexSize() === 0) {
    list.innerHTML = `
      <li class="empty-state-message" id="search-empty-state">
        No locations available — campus data not yet configured.<br />
        <small>See <code>README.md</code> and <code>data/campus-data.json</code> to add building information.</small>
      </li>`;
    return;
  }

  // --- Case 2: Filters active but no matches ---
  if (results.length === 0) {
    list.innerHTML = `
      <li class="empty-state-message">
        No matching locations found.<br />
        <small>Try a different search term or clear the category filter.</small>
      </li>`;
    return;
  }

  // --- Case 3: Render result items ---
  const fragment = document.createDocumentFragment();

  for (const location of results) {
    const li = _createResultItem(location);
    fragment.appendChild(li);
  }

  list.appendChild(fragment);
}

/**
 * _createResultItem(location)
 *
 * Builds a single <li> element for a search result.
 * Clicking it pans and zooms the map to the marker for that location.
 *
 * @param {Object} location — a validated location object
 * @returns {HTMLLIElement}
 */
function _createResultItem(location) {
  const li = document.createElement('li');
  li.className = 'search-result-item';
  li.setAttribute('role', 'option');
  li.setAttribute('tabindex', '0');
  li.setAttribute('data-location-id', location.id);
  li.setAttribute('aria-label', `${location.name}, ${CATEGORY_LABELS[location.category] ?? location.category}`);

  const categoryColour = CATEGORY_COLOURS[location.category] ?? '#1a2744';
  const categoryLabel  = CATEGORY_LABELS[location.category]  ?? location.category;

  li.innerHTML = `
    <span class="search-result-dot" style="background-color:${categoryColour};" aria-hidden="true"></span>
    <span class="search-result-name">${_escapeHtml(location.name)}</span>
    <span class="search-result-category">${_escapeHtml(categoryLabel)}</span>`;

  // Click: pan the map to this location's marker
  const handleSelect = () => _selectLocation(location);
  li.addEventListener('click',   handleSelect);
  li.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleSelect();
    }
  });

  return li;
}

/**
 * _selectLocation(location)
 *
 * Called when a sidebar result item is clicked or activated.
 * Pans and zooms the existing map to the location's marker without
 * opening the building information card.
 *
 * @param {Object} location — the selected location object
 */
function _selectLocation(location) {
  document.querySelectorAll?.('.search-result-item.is-selected')?.forEach(el => {
    el.classList.remove('is-selected');
  });
  const matchingItem = document.querySelector?.(`.search-result-item[data-location-id="${location.id}"]`);
  matchingItem?.classList?.add('is-selected');

  // Pan and zoom the map to this marker (uses existing map & marker references)
  if (location.coordinates) {
    panToLocation(location.id, getLocations());
  }

  // On mobile, collapse the bottom-sheet sidebar so the centred marker is visible
  const sidebar = document.getElementById('app-sidebar');
  if (sidebar && sidebar.classList.contains('mobile-open')) {
    sidebar.classList.remove('mobile-open');
    document.getElementById('fab-open-sidebar')?.classList.remove('hidden');
    document.getElementById('btn-mobile-menu')?.setAttribute('aria-expanded', 'false');
  }
}

/* ============================================================
   UTILITY
   ============================================================ */

/**
 * _escapeHtml(str)
 * Minimal HTML-escape to prevent XSS when injecting location names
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

/* ============================================================
   NAVIGATION PANEL (DIJKSTRA)
   ============================================================ */

/**
 * _initNavPanel(locations)
 *
 * Populates the origin and destination <select> dropdowns with the
 * validated campus locations, then wires the "Find Route" and
 * "Clear Route" buttons.
 *
 * When campus data is empty the panel stays disabled and shows a
 * clear message. No invented data or fake routes are ever used.
 *
 * @param {Array<Object>} locations — validated locations from data.js
 */
function _initNavPanel(destinationLocations, allLocations = destinationLocations) {
  const selectOrigin    = document.getElementById('nav-origin');
  const selectDest      = document.getElementById('nav-destination');
  const btnFind         = document.getElementById('btn-find-route');
  const btnClear        = document.getElementById('btn-clear-route');
  const btnSwap         = document.getElementById('btn-swap-route');
  const btnUseLocation  = document.getElementById('btn-use-location');
  const btnStopLocation = document.getElementById('btn-stop-location');
  const locationStatus  = document.getElementById('location-status');
  const resultDiv       = document.getElementById('nav-result');

  if (!selectOrigin || !selectDest || !btnFind || !btnClear || !resultDiv) return;

  _liveNavState.allLocations = allLocations;
  const hasData = destinationLocations.length > 0;

  // ── Empty-data state ─────────────────────────────────────────────────────────
  if (!hasData) {
    resultDiv.innerHTML = `
      <p class="empty-state-message">
        Navigation requires campus data to be configured.<br />
        <small>Add verified campus locations and walking paths to <code>data/campus-data.json</code>.</small>
      </p>`;
    return;
  }

  // ── Populate selects ─────────────────────────────────────────────────────────
  const placeholder = new Option('— Select a location —', '');
  placeholder.disabled = true;
  placeholder.selected = true;

  // Build option elements from non-junction destinations
  const makeOptions = () =>
    destinationLocations.map(loc => new Option(loc.name, loc.id));

  const gpsOption = new Option('📍 My Current Location (Live GPS)', CURRENT_LOCATION_VALUE);

  selectOrigin.innerHTML = '';
  selectOrigin.appendChild(placeholder.cloneNode(true));
  selectOrigin.appendChild(gpsOption);
  makeOptions().forEach(o => selectOrigin.appendChild(o));
  selectOrigin.disabled = false;

  selectDest.innerHTML = '';
  selectDest.appendChild(placeholder.cloneNode(true));
  makeOptions().forEach(o => selectDest.appendChild(o));
  selectDest.disabled = false;

  btnFind.disabled  = false;
  btnClear.disabled = false;
  if (btnSwap) btnSwap.disabled = false;
  if (btnUseLocation) btnUseLocation.disabled = false;

  resultDiv.innerHTML = `<p class="empty-state-message">Select an origin (or use live GPS) and destination, then press <strong>Find Route</strong>.</p>`;

  const syncLocationControlsUI = (active) => {
    if (btnUseLocation) {
      btnUseLocation.classList.toggle('is-active', active);
      btnUseLocation.textContent = active ? '📍 Live GPS Active' : '📍 Use My Current Location';
    }
    if (btnStopLocation) {
      btnStopLocation.classList.toggle('hidden', !active);
    }
    _syncMobileNavPill();
  };

  const renderLocationStatus = (type, htmlMessage, { showRetry = false } = {}) => {
    if (!locationStatus) return;
    locationStatus.className = `nav-location-status is-${type}`;
    const retryHtml = showRetry
      ? `<div class="location-status-actions"><button type="button" class="btn btn-secondary btn-compact" id="btn-retry-location">Retry Location</button></div>`
      : '';
    locationStatus.innerHTML = `<div>${htmlMessage}</div>${retryHtml}`;
    locationStatus.classList.remove('hidden');

    const retryBtn = document.getElementById('btn-retry-location');
    if (retryBtn) {
      retryBtn.addEventListener('click', () => triggerLiveLocation());
    }
  };

  const clearLocationStatus = () => {
    if (!locationStatus) return;
    locationStatus.classList.add('hidden');
    locationStatus.innerHTML = '';
  };

  const computeAndRenderLiveRoute = ({ fitBounds = true } = {}) => {
    const destId = selectDest.value;
    const coords = _liveNavState.latestCoords;
    if (!coords) return false;

    const graph = getGraph();
    if (Object.keys(graph).length === 0) {
      _showNavMessage(resultDiv, 'Navigation requires verified walking paths. No paths have been configured yet.', 'info');
      return false;
    }

    const nearestRes = findNearestGraphNode(coords, allLocations, graph, MAX_CAMPUS_SNAP_DISTANCE_METRES);
    if (!nearestRes.ok) {
      if (nearestRes.reason === 'out-of-range') {
        const kmText = nearestRes.distanceMetres >= 1000
          ? `${(nearestRes.distanceMetres / 1000).toFixed(2)} km`
          : `${Math.round(nearestRes.distanceMetres)} m`;
        _showNavMessage(
          resultDiv,
          `Your current GPS location is ${kmText} from the nearest campus node (${nearestRes.nearestNode?.name ?? 'campus'}), which exceeds the ${MAX_CAMPUS_SNAP_DISTANCE_METRES} m campus boundary. Move closer to campus or choose a campus starting point manually.`,
          'warning'
        );
      } else {
        _showNavMessage(resultDiv, 'Unable to match your current GPS position to the campus walking network.', 'warning');
      }
      clearPath();
      return false;
    }

    if (!destId) {
      renderLocationStatus(
        isAccuracyPoor(coords.accuracy) ? 'warning' : 'tracking',
        `📍 <strong>Live GPS active</strong> (${coords.accuracy != null ? `±${Math.round(coords.accuracy)} m` : 'approx.'}) · Nearest path node: <strong>${_escapeHtml(nearestRes.node.name)}</strong> (~${Math.round(nearestRes.distanceMetres)} m).` +
        `${isAccuracyPoor(coords.accuracy) ? '<br><small>⚠️ Signal accuracy is low or indoors — indoor GPS accuracy is limited.</small>' : '<br><small>Select a destination to start live navigation.</small>'}`,
        { showRetry: isAccuracyPoor(coords.accuracy) }
      );
      return false;
    }

    const startNode = nearestRes.node;
    let routeResult;
    if (startNode.id === destId) {
      routeResult = { path: [destId], totalDistance: 0 };
    } else {
      routeResult = dijkstra(graph, startNode.id, destId);
    }

    if (!routeResult) {
      _showNavMessage(resultDiv, 'No connected path found from your nearest campus node to that destination.', 'warning');
      clearPath();
      return false;
    }

    const liveOriginMeta = {
      lat:            coords.lat,
      lng:            coords.lng,
      accuracy:       coords.accuracy,
      nearestNode:    startNode,
      nearestNodeId:  startNode.id,
      distanceMetres: nearestRes.distanceMetres
    };

    _liveNavState.lastRoutedCoords  = { ...coords };
    _liveNavState.lastRoutedAtMs    = Date.now();
    _liveNavState.lastDestinationId = destId;

    _renderNavResult(resultDiv, routeResult, allLocations, { liveOrigin: liveOriginMeta });
    drawPath(routeResult.path, allLocations, {
      isIndoorEdge,
      liveOrigin: liveOriginMeta,
      fitBounds
    });

    renderLocationStatus(
      isAccuracyPoor(coords.accuracy) ? 'warning' : 'tracking',
      `📍 <strong>Live GPS tracking</strong> (${coords.accuracy != null ? `±${Math.round(coords.accuracy)} m` : 'approx.'}) · Connected via <strong>${_escapeHtml(startNode.name)}</strong> (~${Math.round(nearestRes.distanceMetres)} m approach).` +
      `${isAccuracyPoor(coords.accuracy) ? '<br><small>⚠️ Coarse accuracy detected. Indoor GPS accuracy is limited.</small>' : ''}`,
      { showRetry: isAccuracyPoor(coords.accuracy) }
    );
    _syncMobileNavPill();
    return true;
  };

  const stopGPSFlow = ({ resetOriginSelect = true } = {}) => {
    stopLiveTracking();
    clearUserLocation();
    _liveNavState.isOriginMode      = false;
    _liveNavState.latestCoords      = null;
    _liveNavState.lastRoutedCoords  = null;
    _liveNavState.lastRoutedAtMs    = 0;
    _liveNavState.hasInitialPan     = false;

    if (resetOriginSelect && selectOrigin.value === CURRENT_LOCATION_VALUE) {
      selectOrigin.value = '';
    }
    syncLocationControlsUI(false);
    clearLocationStatus();
  };

  const triggerLiveLocation = () => {
    _liveNavState.isOriginMode  = true;
    _liveNavState.hasInitialPan = false;
    selectOrigin.value          = CURRENT_LOCATION_VALUE;
    syncLocationControlsUI(true);
    renderLocationStatus('tracking', '📡 Requesting your current GPS location… Please respond to the browser permission prompt.');

    startLiveTracking({
      onPosition: (coords) => {
        _liveNavState.latestCoords = coords;
        const firstPan = !_liveNavState.hasInitialPan && !selectDest.value;
        _liveNavState.hasInitialPan = true;

        setUserLocation(coords, coords.accuracy, { panTo: firstPan });

        if (selectDest.value && _liveNavState.isOriginMode) {
          const destChanged = _liveNavState.lastDestinationId !== selectDest.value;
          const isFirstRoute = !_liveNavState.lastRoutedCoords;
          if (
            isFirstRoute ||
            destChanged ||
            shouldRecalculateRoute(_liveNavState.lastRoutedCoords, coords, _liveNavState.lastRoutedAtMs)
          ) {
            computeAndRenderLiveRoute({ fitBounds: isFirstRoute || destChanged });
          } else {
            // Update accuracy readout without jittering route view
            _syncMobileNavPill();
          }
        } else {
          computeAndRenderLiveRoute({ fitBounds: false });
        }
      },
      onError: (err) => {
        const trackedBefore = getTrackingState().isTracking;
        if (!trackedBefore) {
          syncLocationControlsUI(false);
          _liveNavState.isOriginMode = false;
          if (selectOrigin.value === CURRENT_LOCATION_VALUE) {
            selectOrigin.value = '';
          }
        }
        renderLocationStatus('error', `⚠️ ${_escapeHtml(err.message)}`, { showRetry: err.canRetry });
        _syncMobileNavPill();
      }
    });
  };

  if (btnUseLocation) {
    btnUseLocation.addEventListener('click', () => {
      triggerLiveLocation();
    });
  }

  if (btnStopLocation) {
    btnStopLocation.addEventListener('click', () => {
      stopGPSFlow({ resetOriginSelect: true });
      if (!_liveNavState.lastDestinationId) {
        clearPath();
        resultDiv.innerHTML = `<p class="empty-state-message">Location tracking stopped. Select an origin and destination, then press <strong>Find Route</strong>.</p>`;
      }
    });
  }

  // Allow choosing "My Current Location" from dropdown OR switching back to a manual origin
  selectOrigin.addEventListener('change', () => {
    if (selectOrigin.value === CURRENT_LOCATION_VALUE) {
      if (!getTrackingState().isTracking) {
        triggerLiveLocation();
      } else {
        _liveNavState.isOriginMode = true;
        syncLocationControlsUI(true);
      }
    } else if (_liveNavState.isOriginMode) {
      stopGPSFlow({ resetOriginSelect: false });
    }
  });

  // Expose custom event so mobile pill can stop GPS cleanly
  document.addEventListener('campusnav:stoplocation', () => {
    stopGPSFlow({ resetOriginSelect: true });
  });

  // ── Swap Origin / Destination button ─────────────────────────────────────────
  if (btnSwap) {
    btnSwap.addEventListener('click', () => {
      const prevOrigin = selectOrigin.value;
      const prevDest   = selectDest.value;

      if (prevOrigin === CURRENT_LOCATION_VALUE || _liveNavState.isOriginMode) {
        _showNavMessage(resultDiv, 'Cannot swap live GPS origin into a destination. Choose a campus origin to swap endpoints.', 'info');
        return;
      }

      if (!prevOrigin && !prevDest) {
        _showNavMessage(resultDiv, 'Select a starting point or destination first to swap.', 'info');
        return;
      }

      selectOrigin.value = prevDest;
      selectDest.value   = prevOrigin;

      if (selectOrigin.value && selectDest.value && selectOrigin.value !== selectDest.value) {
        btnFind.click();
      }
    });
  }

  // ── Find Route button ─────────────────────────────────────────────────────────
  btnFind.addEventListener('click', () => {
    const originId = selectOrigin.value;
    const destId   = selectDest.value;

    // Live GPS origin routing path
    if (originId === CURRENT_LOCATION_VALUE || _liveNavState.isOriginMode) {
      if (!destId) {
        _showNavMessage(resultDiv, 'Please select a destination to navigate from your current location.', 'info');
        return;
      }
      if (!_liveNavState.latestCoords) {
        if (!getTrackingState().isTracking) {
          triggerLiveLocation();
        } else {
          _showNavMessage(resultDiv, 'Waiting for your device GPS position. Keep location access enabled or choose a campus starting point.', 'info');
        }
        return;
      }
      computeAndRenderLiveRoute({ fitBounds: true });
      return;
    }

    // Validate manual selection
    if (!originId || !destId) {
      _showNavMessage(resultDiv, 'Please select both a starting point and a destination.', 'info');
      return;
    }

    if (originId === destId) {
      _showNavMessage(resultDiv, 'You are already at this location. Please choose a different destination.', 'info');
      return;
    }

    // Run Dijkstra using the graph from data.js (already imported at top of module)
    const graph = getGraph();

    if (Object.keys(graph).length === 0) {
      _showNavMessage(resultDiv, 'Navigation requires verified walking paths. No paths have been configured yet.', 'info');
      return;
    }

    const result = dijkstra(graph, originId, destId);

    if (!result) {
      _showNavMessage(resultDiv, 'No connected path found between these locations. The walking paths between them may not be configured yet.', 'warning');
      return;
    }

    _liveNavState.lastDestinationId = destId;

    // ── Render route result ─────────────────────────────────────────────────
    _renderNavResult(resultDiv, result, allLocations);

    // ── Draw the route overlay on the map ───────────────────────────────────
    drawPath(result.path, allLocations, { isIndoorEdge });
    _syncMobileNavPill();
  });

  // ── Clear Route button ────────────────────────────────────────────────────────
  btnClear.addEventListener('click', () => {
    // Reset destination (and manual origin if not actively tracking GPS)
    if (!getTrackingState().isTracking) {
      selectOrigin.value = '';
    }
    selectDest.value = '';
    _liveNavState.lastRoutedCoords  = null;
    _liveNavState.lastRoutedAtMs    = 0;
    _liveNavState.lastDestinationId = '';

    // Clear map polyline using the already-imported clearPath()
    clearPath();
    _syncMobileNavPill();

    // Reset result panel
    resultDiv.innerHTML = getTrackingState().isTracking
      ? `<p class="empty-state-message">Route cleared. Select a destination to navigate from your live GPS position.</p>`
      : `<p class="empty-state-message">Select an origin (or use live GPS) and destination, then press <strong>Find Route</strong>.</p>`;
  });
}

/**
 * _renderNavResult(container, result, locations)
 *
 * Renders the route summary card inside the navigation result div.
 * Shows the waypoint list, total distance, and approximate walking time.
 *
 * @param {HTMLElement}   container — the #nav-result div
 * @param {{ path: string[], totalDistance: number }} result — Dijkstra output
 * @param {Array<Object>} locations — full validated locations for name lookup
 */
function _renderNavResult(container, result, locations, options = {}) {
  const { path, totalDistance } = result;
  const liveOrigin = options?.liveOrigin ?? null;
  const approachDist = liveOrigin ? Math.round(liveOrigin.distanceMetres ?? 0) : 0;
  const combinedDistance = totalDistance + approachDist;
  const roundedTotal = Math.round(combinedDistance);
  const minutes = Math.max(1, getWalkingTime(combinedDistance));

  // Lookup maps for location metadata and edge estimates
  const locMap = new Map(locations.map(l => [l.id, l]));
  const graph = getGraph();
  const edges = getEdges();
  const hasEstimatedEdge = Boolean(liveOrigin) || _routeUsesEstimatedEdge(path, edges);

  const originLoc = locMap.get(path[0]);
  const destLoc   = locMap.get(path[path.length - 1]);
  const startName = liveOrigin
    ? `My Current Location (via ${originLoc?.name ?? path[0]})`
    : (originLoc?.name ?? path[0]);
  const destName  = destLoc?.name   ?? path[path.length - 1];

  // Track whether outdoor/indoor segments appear for the compact legend
  let hasOutdoor = false;
  let hasIndoor  = false;

  // Build ordered navigation steps
  const directionItems = [];

  if (liveOrigin) {
    const accLabel = typeof liveOrigin.accuracy === 'number'
      ? `±${Math.round(liveOrigin.accuracy)} m`
      : 'approx.';
    const approachDir = _getCompassDirection(
      { lat: liveOrigin.lat, lng: liveOrigin.lng },
      originLoc?.coordinates
    );
    const approachDirText = approachDir ? ` ${approachDir}` : '';

    if (path.length === 1) {
      directionItems.push(
        `<li class="waypoint-item route-step-end">` +
        `<span class="step-badge step-badge-gps">GPS</span>` +
        `<span class="step-text">Walk ~${approachDist} m${approachDirText} from your <strong>current GPS location</strong> (${_escapeHtml(accLabel)}) directly to <strong>${_escapeHtml(destName)}</strong> <span class="step-meta">(approx. unmeasured approach)</span></span>` +
        `</li>`
      );
    } else {
      directionItems.push(
        `<li class="waypoint-item route-step-start">` +
        `<span class="step-badge step-badge-gps">GPS</span>` +
        `<span class="step-text">Start near <strong>${_escapeHtml(originLoc?.name ?? path[0])}</strong> — walk ~${approachDist} m${approachDirText} from GPS (${_escapeHtml(accLabel)}) to join the campus path <span class="step-meta">(approx. approach)</span></span>` +
        `</li>`
      );
    }
  } else {
    const startFloorNote = originLoc?.floor ? ` <span class="step-meta">(Floor ${originLoc.floor})</span>` : '';
    directionItems.push(
      `<li class="waypoint-item route-step-start">` +
      `<span class="step-badge step-badge-start">Start</span>` +
      `<span class="step-text">Begin at <strong>${_escapeHtml(startName)}</strong>${startFloorNote}</span>` +
      `</li>`
    );
  }

  for (let i = 0; i < path.length - 1; i++) {
    const fromId  = path[i];
    const toId    = path[i + 1];
    const fromLoc = locMap.get(fromId);
    const toLoc   = locMap.get(toId);
    const toName  = toLoc?.name ?? toId;
    const legDist = Math.round(graph[fromId]?.[toId] ?? 0);
    const dir     = _getCompassDirection(fromLoc?.coordinates, toLoc?.coordinates);
    const dirText = dir ? ` ${dir}` : '';
    const isLast  = i === path.length - 2;
    const indoor  = isIndoorEdge(fromId, toId);

    if (indoor) hasIndoor = true;
    else hasOutdoor = true;

    const edgeMatch = edges.find(e =>
      (e.from === fromId && e.to === toId) || (!e.directed && e.from === toId && e.to === fromId)
    );
    const prefix = (edgeMatch?.estimated ?? hasEstimatedEdge) ? '~' : '';

    const modeBadge = indoor
      ? `<span class="step-badge step-badge-indoor">Indoor</span>`
      : `<span class="step-badge step-badge-outdoor">Outdoor</span>`;

    const nodeMetaParts = [];
    if (toLoc?.isJunction) nodeMetaParts.push('Junction');
    if (toLoc?.floor)      nodeMetaParts.push(`Floor ${toLoc.floor}`);
    const nodeMeta = nodeMetaParts.length > 0
      ? ` <span class="step-meta">(${_escapeHtml(nodeMetaParts.join(' · '))})</span>`
      : '';

    if (isLast) {
      directionItems.push(
        `<li class="waypoint-item route-step-end">` +
        `${modeBadge}` +
        `<span class="step-text">Walk ${prefix}${legDist} m${dirText} and arrive at <strong>${_escapeHtml(toName)}</strong>${nodeMeta}</span>` +
        `</li>`
      );
    } else {
      directionItems.push(
        `<li class="waypoint-item">` +
        `${modeBadge}` +
        `<span class="step-text">Walk ${prefix}${legDist} m${dirText} via <strong>${_escapeHtml(toName)}</strong>${nodeMeta}</span>` +
        `</li>`
      );
    }
  }

  const distanceValue = hasEstimatedEdge ? `~${roundedTotal} m` : `${roundedTotal} m`;
  const distanceLabel = hasEstimatedEdge ? 'Est. distance' : 'Distance';
  const timeLabel     = hasEstimatedEdge ? 'Est. walking time' : 'Walking time';

  const legendItems = [];
  if (liveOrigin) {
    legendItems.push(`<span class="route-legend-item"><span class="route-legend-swatch gps"></span>Approx. GPS approach</span>`);
  }
  if (hasOutdoor) {
    legendItems.push(`<span class="route-legend-item"><span class="route-legend-swatch outdoor"></span>Outdoor path</span>`);
  }
  if (hasIndoor) {
    legendItems.push(`<span class="route-legend-item"><span class="route-legend-swatch indoor"></span>Indoor connection</span>`);
  }
  const legendHtml = legendItems.length > 0
    ? `<div class="route-legend" aria-label="Route path legend">${legendItems.join('')}</div>`
    : '';

  const gpsNotice = liveOrigin
    ? `<p class="route-estimate-disclaimer">📍 <strong>Live GPS note:</strong> Your starting approach (~${approachDist} m to ${_escapeHtml(originLoc?.name ?? path[0])}) uses straight-line GPS proximity, and indoor GPS accuracy may be limited.</p>`
    : '';

  const estimateNote = (!liveOrigin && hasEstimatedEdge)
    ? `<p class="route-estimate-disclaimer">ℹ️ <strong>Estimated route:</strong> Distances and walking times (~60 m/min) are coordinate-based estimates, not physically measured.</p>`
    : '';

  container.innerHTML = `
    <div class="route-summary">
      <div class="route-endpoints">
        <div class="route-endpoint-row"><span class="endpoint-tag">From</span> <strong>${_escapeHtml(startName)}</strong></div>
        <div class="route-endpoint-row"><span class="endpoint-tag">To</span> <strong>${_escapeHtml(destName)}</strong></div>
      </div>
      <div class="route-stats">
        <div class="route-stat">
          <span class="route-stat-value">${distanceValue}</span>
          <span class="route-stat-label">${distanceLabel}</span>
        </div>
        <div class="route-stat">
          <span class="route-stat-value">approx. ${minutes} min</span>
          <span class="route-stat-label">${timeLabel}</span>
        </div>
      </div>
      ${legendHtml}
      <div class="route-actions-row">
        <button type="button" class="btn btn-secondary btn-view-map-mobile" id="btn-view-map-mobile">🗺️ View Map</button>
      </div>
      <div class="route-waypoints">
        <ol class="route-steps-list">${directionItems.join('')}</ol>
        ${gpsNotice}
        ${estimateNote}
      </div>
    </div>`;

  const viewMapBtn = document.getElementById('btn-view-map-mobile');
  if (viewMapBtn) {
    viewMapBtn.addEventListener('click', () => {
      _setMobileSidebarOpen(false);
    });
  }
}

/**
 * _routeUsesEstimatedEdge(path, edges)
 * Returns true if any segment along the route uses an edge marked estimated: true.
 */
function _routeUsesEstimatedEdge(path, edges) {
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const match = edges.find(e =>
      (e.from === a && e.to === b) || (!e.directed && e.from === b && e.to === a)
    );
    if (match?.estimated) return true;
  }
  return false;
}

/**
 * _getCompassDirection(fromCoords, toCoords)
 * Returns an 8-point compass direction between two coordinates, or '' if identical/missing.
 */
function _getCompassDirection(fromCoords, toCoords) {
  if (!fromCoords || !toCoords) return '';
  const dLat = toCoords.lat - fromCoords.lat;
  const dLng = (toCoords.lng - fromCoords.lng) * Math.cos((fromCoords.lat * Math.PI) / 180);
  if (Math.abs(dLat) < 1e-8 && Math.abs(dLng) < 1e-8) return '';
  const angle = (Math.atan2(dLng, dLat) * 180) / Math.PI;
  const dirs = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  const idx = Math.round(((angle + 360) % 360) / 45) % 8;
  return dirs[idx];
}

/**
 * _showNavMessage(container, message, type)
 * Renders a simple message in the nav result area.
 * type: 'info' | 'warning'
 */
function _showNavMessage(container, message, type) {
  const icon = type === 'warning' ? '⚠️ ' : 'ℹ️ ';
  container.innerHTML = `<p class="empty-state-message">${icon}${_escapeHtml(message)}</p>`;
}


/* ============================================================
   MOBILE SIDEBAR TOGGLE
   ============================================================ */

/**
 * _initMobileMenu()
 * Wires the mobile hamburger button and the floating action button (FAB)
 * to toggle the sidebar bottom-sheet open/closed on small screens.
 */
function _setMobileSidebarOpen(isOpen) {
  const sidebar = document.getElementById('app-sidebar');
  const btnMobileMenu = document.getElementById('btn-mobile-menu');
  const fab = document.getElementById('fab-open-sidebar');
  if (!sidebar) return;

  if (isOpen) {
    sidebar.classList.add('mobile-open');
    fab?.classList.add('hidden');
    btnMobileMenu?.setAttribute('aria-expanded', 'true');
  } else {
    sidebar.classList.remove('mobile-open');
    fab?.classList.remove('hidden');
    btnMobileMenu?.setAttribute('aria-expanded', 'false');
  }
  _syncMobileNavPill();
}

function _syncMobileNavPill() {
  let pill = document.getElementById('mobile-nav-pill');
  const sidebar = document.getElementById('app-sidebar');
  const tracking = getTrackingState().isTracking;
  const destId = _liveNavState.lastDestinationId;
  const shouldShow = (tracking || Boolean(destId)) && !(sidebar?.classList.contains('mobile-open'));

  if (!shouldShow) {
    if (pill) pill.classList.add('hidden');
    return;
  }

  if (!pill) {
    const mapArea = (typeof document.querySelector === 'function' ? document.querySelector('.app-map-area') : null) ?? document.body;
    if (!mapArea || typeof mapArea.appendChild !== 'function') return;
    pill = document.createElement('div');
    pill.id = 'mobile-nav-pill';
    pill.className = 'mobile-nav-pill';
    mapArea.appendChild(pill);
  }

  const destLoc = _liveNavState.allLocations.find(l => l.id === destId);
  const acc = _liveNavState.latestCoords?.accuracy;
  const labelParts = [];
  if (tracking) {
    labelParts.push(acc != null ? `📍 GPS (±${Math.round(acc)} m)` : '📍 GPS active');
  }
  if (destLoc) {
    labelParts.push(`→ ${destLoc.shortName ?? destLoc.name}`);
  }

  const stopBtnHtml = tracking
    ? `<button type="button" class="mobile-nav-pill-btn is-stop" id="mobile-pill-stop-gps" aria-label="Stop GPS tracking">Stop GPS</button>`
    : '';

  pill.innerHTML = `
    <span class="mobile-nav-pill-text">${_escapeHtml(labelParts.join(' · '))}</span>
    <span class="mobile-nav-pill-actions">
      <button type="button" class="mobile-nav-pill-btn" id="mobile-pill-directions">Directions</button>
      ${stopBtnHtml}
    </span>`;
  pill.classList.remove('hidden');

  document.getElementById('mobile-pill-directions')?.addEventListener('click', (e) => {
    e.stopPropagation();
    _setMobileSidebarOpen(true);
  });

  document.getElementById('mobile-pill-stop-gps')?.addEventListener('click', (e) => {
    e.stopPropagation();
    document.dispatchEvent(new CustomEvent('campusnav:stoplocation'));
  });
}

function _initMobileMenu() {
  const sidebar = document.getElementById('app-sidebar');
  const btnMobileMenu = document.getElementById('btn-mobile-menu');

  if (!sidebar || !btnMobileMenu) return;

  let fab = document.getElementById('fab-open-sidebar');

  if (!fab) {
    fab = document.createElement('button');
    fab.className = 'fab-open-sidebar';
    fab.id = 'fab-open-sidebar';
    fab.setAttribute('aria-label', 'Open campus navigation menu');
    fab.innerHTML = '🗺️ Navigate';
    document.body.appendChild(fab);
  }

  function openSidebar() {
    _setMobileSidebarOpen(true);
  }

  function closeSidebar() {
    _setMobileSidebarOpen(false);
  }

  // Hamburger button toggle
  btnMobileMenu.addEventListener('click', (e) => {
    e.stopPropagation();

    if (sidebar.classList.contains('mobile-open')) {
      closeSidebar();
    } else {
      openSidebar();
    }
  });

  // Floating button opens sidebar
  fab.addEventListener('click', (e) => {
    e.stopPropagation();
    openSidebar();
  });

  // Close only when clicking outside the sidebar and buttons
  document.addEventListener('click', (e) => {
    if (
      sidebar.classList.contains('mobile-open') &&
      !sidebar.contains(e.target) &&
      !btnMobileMenu.contains(e.target) &&
      !fab.contains(e.target)
    ) {
      closeSidebar();
    }
  });
}

/**
 * _initFocusCampusControl(hasData)
 * Shows and wires the "Focus Campus" button to fit the map back to the
 * campus overlay bounds using the single existing Leaflet instance.
 */
function _initFocusCampusControl(hasData) {
  const btn = document.getElementById('btn-focus-campus');
  if (!btn) return;

  if (!hasData) {
    btn.classList.add('hidden');
    return;
  }

  btn.classList.remove('hidden');
  btn.addEventListener('click', () => {
    focusCampusView(getCampusOverlayBounds());
  });
}

// Run init once the DOM is fully parsed
document.addEventListener('DOMContentLoaded', init);
