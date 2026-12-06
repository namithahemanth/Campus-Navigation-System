/**
 * map.js — Leaflet map initialisation, marker rendering, path drawing
 * Campus Navigation System
 * GSSS Institute of Engineering and Technology for Women, Mysuru
 *
 * Responsibility:
 *   Initialises the Leaflet interactive map centred on Mysuru city centre.
 *   Renders custom category-coloured markers from verified campus location data.
 *   Shows the empty-state placeholder overlay when no campus data is loaded.
 *   Draws the Dijkstra shortest-path route as a gold polyline (Sub-Task 5).
 *
 * Exported functions:
 *   initMap()                       — creates the Leaflet map instance
 *   getMapInstance()                — returns the single Leaflet map instance
 *   getBaseLayers()                 — returns switchable Leaflet base tile layers
 *   renderMarkers(locations, opts)  — places markers for all verified locations
 *   focusCampusView(boundsOverride) — fits map view to campus bounds with padding
 *   highlightMarkers(filteredIds)   — dims / brightens markers for search results
 *   showEmptyStatePlaceholder()     — shows the "no data" overlay on the map
 *   hideEmptyStatePlaceholder()     — hides the overlay once data is loaded
 *   drawPath(nodeIds, locations)    — draws the navigation route polyline
 *   clearPath()                     — removes the route polyline from the map
 *   panToLocation(id, locations)    — focuses map and opens marker popup
 *
 * Important:
 *   This module does NOT invent campus coordinates.
 *   renderMarkers() only places markers for coordinates supplied by data.js.
 *   drawPath() only draws paths for node IDs supplied by navigation.js.
 */

/* ============================================================
   MYSURU CITY-CENTRE COORDINATES
   Source: publicly known city-centre position for Mysuru, Karnataka.
   These are used only to centre the map view — no campus building
   coordinates are assumed or invented here.
   ============================================================ */
const MYSURU_LAT          = 12.3052;
const MYSURU_LNG          = 76.6554;
const DEFAULT_ZOOM        = 15;  // City-level zoom; campus will fit at ~17–18
const TILE_NATIVE_ZOOM    = 19;  // OpenStreetMap & Esri Imagery native zoom
const ESRI_NATIVE_ZOOM    = 18;  // Esri World Street Map native max zoom (upscales cleanly above)
const MAP_MAX_ZOOM        = 21;  // Allow upscaled zoom beyond native tiles

/** Free, API-key-free tile endpoints following provider attribution & usage terms. */
const OSM_TILE_URL          = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ESRI_STREET_TILE_URL  = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
const ESRI_IMAGERY_TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ESRI_LABELS_TILE_URL  = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
const SIDEBAR_SELECT_ZOOM = 20;  // Building-level zoom when selecting from sidebar
const MID_MARKER_ZOOM     = 18;  // Reveal non-overlapping secondary facilities/entrances
const DETAIL_MARKER_ZOOM  = 19;  // Reveal all 51 destinations (departments, labs, rooms)

/** Minimum pixel separation from Tier 1 hubs before showing a Tier 2 marker at mid zoom. */
const MID_ZOOM_HUB_CLEARANCE_PX = 24;

/**
 * Tier 1 Overview Landmarks — always shown at overview zoom (<= 17) and above:
 * major academic blocks, Main Gate, Library, Parking, hostels, canteen, and
 * primary campus facilities.
 */
const OVERVIEW_LANDMARK_IDS = new Set([
  'a-block',
  'b-block',
  'c-block',
  'd-block',
  'architecture-block',
  'library',
  'college-entrance',
  'parking',
  'canteen',
  'rangamantapa',
  'kaveri-hostel',
  'ganga-hostel',
  'yamuna-hostel',
  'sindhu-hostel'
]);

/**
 * Tier 2 Secondary Facilities & Entrances — shown at mid zoom (18) when clear
 * of Tier 1 hub icons, and always shown at detail zoom (>= 19).
 */
const SECONDARY_LANDMARK_IDS = new Set([
  'a-block-entrance-1',
  'a-block-entrance-2',
  'reception',
  'temple',
  'basketball-court',
  'hostel-mess-2',
  'girls-hostel-office'
]);

/* ============================================================
   ROUTE STYLE
   Gold polyline matching the design system's --color-gold value.
   ============================================================ */
const ROUTE_CASING_STYLE = {
  color:       '#1a2744', /* --color-navy */
  weight:      9,
  opacity:     0.85,
  lineJoin:    'round',
  lineCap:     'round',
  interactive: false
};

const ROUTE_OUTDOOR_STYLE = {
  color:     '#c9a84c',   /* --color-gold */
  weight:    5,
  opacity:   1,
  lineJoin:  'round',
  lineCap:   'round',
  className: 'route-segment-outdoor'
};

const ROUTE_INDOOR_STYLE = {
  color:     '#0d9488',   /* Teal to distinguish indoor connections */
  weight:    4.5,
  opacity:   0.95,
  dashArray: '6, 6',
  lineJoin:  'round',
  lineCap:   'round',
  className: 'route-segment-indoor'
};

const ROUTE_GPS_APPROACH_STYLE = {
  color:     '#2563eb',   /* Blue dashed approximate GPS-to-node connector */
  weight:    4,
  opacity:   0.9,
  dashArray: '4, 8',
  lineJoin:  'round',
  lineCap:   'round',
  className: 'route-segment-gps-approach'
};

/** Minimum coordinate delta (~4 m) before drawing a directional midpoint arrow. */
const MIN_ARROW_SEGMENT_DEG = 0.000035;

/** Maximum zoom when auto-fitting a route so campus context remains visible. */
const ROUTE_FIT_MAX_ZOOM = 19;

/** Maximum zoom when fitting the overview to the campus bounds. */
const CAMPUS_FIT_MAX_ZOOM = 18;

/* ============================================================
   CATEGORY EMOJI ICONS
   One emoji per category — rendered inside the circular marker div.
   These match the nine category chips in the sidebar.
   ============================================================ */
const CATEGORY_ICONS = {
  'academic':          '🏛️',
  'administrative':    '🏢',
  'library':           '📚',
  'laboratories':      '🔬',
  'food-refreshments': '🍽️',
  'sports-recreation': '⚽',
  'hostel':            '🏠',
  'amenities':         '🚿',
  'entrance-parking':  '🚗'
};

/** Fallback icon for any unexpected category value. */
const FALLBACK_ICON = '📍';

/* ============================================================
   PRIVATE STATE
   Module-scoped variables — not exported.
   ============================================================ */

/** The Leaflet map instance. Null until initMap() is called. */
let _map = null;

/**
 * Map from location id → Leaflet marker layer.
 * Populated by renderMarkers(); used by highlightMarkers() and clearMarkers().
 */
const _markerLayers = new Map();

/** The current route layer group (segments, arrows, start/junction/end pins). Null when cleared. */
let _routeLayerGroup = null;

/** Live user GPS marker + accuracy circle layer group. Null when not tracking. */
let _liveLocationGroup = null;

/** The placeholder overlay DOM element. Cached on first access. */
let _placeholderEl = null;

/** Pending one-shot moveend handler for opening a marker popup after panning. */
let _pendingPopupHandler = null;

/** Marker visibility tier & coordinate metadata by location id ('tier1' | 'tier2' | 'tier3'). */
const _markerMetaById = new Map();

/** Active filter IDs from highlightMarkers() (null = no active filter). */
let _activeFilterIds = null;

/** Cached bounds covering all rendered campus markers. */
let _campusMarkerBounds = null;

/** Switchable base tile layers (clean street map default + OpenStreetMap). */
let _baseLayers = null;

/* ============================================================
   PUBLIC API
   ============================================================ */

/**
 * initMap()
 *
 * Creates the Leaflet map instance inside the #campus-map div,
 * adds the OpenStreetMap tile layer, zoom controls and a scale bar.
 * Must be called once before any other function in this module.
 *
 * @returns {void}
 */
export function initMap() {
  if (_map !== null) {
    // Guard against double-initialisation if app.js ever calls this twice
    console.warn('[CampusNav:map] initMap() was called but the map is already initialised.');
    return;
  }

  const mapEl = document.getElementById('campus-map');
  if (!mapEl) {
    console.error('[CampusNav:map] #campus-map element not found in the DOM. Cannot initialise map.');
    return;
  }

  // Create the Leaflet map centred on Mysuru city centre
  _map = L.map('campus-map', {
    center:         [MYSURU_LAT, MYSURU_LNG],
    zoom:           DEFAULT_ZOOM,
    maxZoom:        MAP_MAX_ZOOM,
    zoomControl:    false,   // We add our own positioned control below
    attributionControl: true
  });

  // Base tile layers (all free, no API key required):
  // 1. Campus Road Map (OpenStreetMap, default) — sharp native zoom 19 with building footprints,
  //    campus roads, road casing, green spaces, and crisp labels.
  // 2. Clean Street (Esri World Street Map) — alternative neutral road style.
  // 3. Satellite Imagery (Esri World Imagery + Reference Labels) — aerial campus view.
  const osmRoadLayer = L.tileLayer(OSM_TILE_URL, {
    attribution:   '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    maxNativeZoom: TILE_NATIVE_ZOOM,
    maxZoom:       MAP_MAX_ZOOM
  });

  const esriStreetLayer = L.tileLayer(ESRI_STREET_TILE_URL, {
    attribution:   'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a> &mdash; Source: Esri, DeLorme, NAVTEQ, USGS, Intermap, iPC, NRCAN, Esri Japan, METI, Esri China (Hong Kong), Esri (Thailand), TomTom',
    maxNativeZoom: ESRI_NATIVE_ZOOM,
    maxZoom:       MAP_MAX_ZOOM
  });

  const esriImagery = L.tileLayer(ESRI_IMAGERY_TILE_URL, {
    attribution:   'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a> &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    maxNativeZoom: TILE_NATIVE_ZOOM,
    maxZoom:       MAP_MAX_ZOOM
  });

  const esriLabels = L.tileLayer(ESRI_LABELS_TILE_URL, {
    attribution:   'Labels &copy; Esri',
    maxNativeZoom: TILE_NATIVE_ZOOM,
    maxZoom:       MAP_MAX_ZOOM
  });

  const satelliteLayer = L.layerGroup([esriImagery, esriLabels]);

  _baseLayers = {
    'Campus Road Map':     osmRoadLayer,
    'Clean Street (Esri)': esriStreetLayer,
    'Satellite Imagery':   satelliteLayer
  };

  osmRoadLayer.addTo(_map);

  // Sync map container style class when switching between road and satellite styles
  _map.on('baselayerchange', (e) => {
    const container = typeof _map.getContainer === 'function' ? _map.getContainer() : null;
    if (!container?.classList) return;
    const isSat = e?.name === 'Satellite Imagery';
    container.classList.toggle('map-has-satellite', isSat);
  });

  // Zoom control — positioned top-right to keep top-left clean
  L.control.zoom({ position: 'topright' }).addTo(_map);

  // Scale bar — metric units, bottom-left
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(_map);

  // Sync interior-marker decluttering on zoom changes
  _map.on('zoomend', _syncMarkerVisibility);

  // Dedicated panes so selected routes render above building zones & background paths
  _ensureRoutePanes();

  console.info('[CampusNav:map] Map initialised — centred on Mysuru city centre.');
}

/**
 * getMapInstance()
 * Returns the single Leaflet map instance (or null before initMap()).
 * Used by campus-overlay.js to attach overlay layers without duplicating L.map().
 *
 * @returns {L.Map|null}
 */
export function getMapInstance() {
  return _map;
}

/**
 * getBaseLayers()
 * Returns the dictionary of switchable base tile layers for L.control.layers().
 * @returns {Object|null}
 */
export function getBaseLayers() {
  return _baseLayers ? { ..._baseLayers } : null;
}

/**
 * renderMarkers(locations)
 *
 * Places one custom marker on the map for each location in the array.
 * Each marker uses a coloured circle div styled by map.css (.map-marker.cat-*).
 * Clicking a marker fires a custom DOM event 'campusnav:markerclick' with
 * the location id — Sub-Task 6 (ui.js) listens for this event to open
 * the building info card.
 *
 * Clears any existing markers before rendering the new set.
 *
 * @param {Array<Object>} locations — validated location objects from data.js
 * @returns {void}
 */
export function renderMarkers(locations, options = {}) {
  if (!_map) {
    console.error('[CampusNav:map] renderMarkers() called before initMap().');
    return;
  }

  // Remove all existing markers from the map and clear the registry
  _clearMarkers();
  _markerMetaById.clear();
  _campusMarkerBounds = null;

  if (!Array.isArray(locations) || locations.length === 0) {
    // No locations to render — keep the placeholder visible
    showEmptyStatePlaceholder();
    return;
  }

  const hubIds      = new Set();
  const entranceIds = new Set();
  for (const bldg of (options.buildings ?? [])) {
    if (bldg.hubId) hubIds.add(bldg.hubId);
    for (const entId of (bldg.entranceIds ?? [])) entranceIds.add(entId);
  }
  const hasBuildingConfig = Array.isArray(options.buildings) && options.buildings.length > 0;

  // Track identical coordinates to apply tiny visual pixel offsets (never mutates JSON coords)
  const coordGroups = new Map();
  for (const loc of locations) {
    if (!loc.coordinates || typeof loc.coordinates.lat !== 'number' || typeof loc.coordinates.lng !== 'number') continue;
    const key = `${loc.coordinates.lat.toFixed(6)},${loc.coordinates.lng.toFixed(6)}`;
    if (!coordGroups.has(key)) coordGroups.set(key, []);
    coordGroups.get(key).push(loc.id);
  }

  for (const location of locations) {
    // Safety: skip any location without valid coordinates (should already be
    // rejected by data.js, but guard here too)
    if (
      !location.coordinates ||
      typeof location.coordinates.lat !== 'number' ||
      typeof location.coordinates.lng !== 'number'
    ) {
      console.warn(`[CampusNav:map] Skipping marker for "${location.id}" — missing coordinates.`);
      continue;
    }

    const key   = `${location.coordinates.lat.toFixed(6)},${location.coordinates.lng.toFixed(6)}`;
    const group = coordGroups.get(key) ?? [location.id];
    const slot  = group.length > 1 ? group.indexOf(location.id) : -1;
    const tier  = _classifyMarkerTier(location.id, hasBuildingConfig);

    const marker = _createMarker(location, {
      tier,
      isHub:        hubIds.has(location.id),
      isEntrance:   entranceIds.has(location.id) || location.id === 'college-entrance' || location.id.includes('entrance'),
      overlapSlot:  slot,
      overlapTotal: group.length
    });
    _markerLayers.set(location.id, marker);
    _markerMetaById.set(location.id, {
      tier,
      lat: location.coordinates.lat,
      lng: location.coordinates.lng
    });
  }

  // Data is present — hide the placeholder overlay
  hideEmptyStatePlaceholder();

  // Fit the map view to show all markers with comfortable padding
  if (_markerLayers.size > 0) {
    const group = L.featureGroup([..._markerLayers.values()]);
    _campusMarkerBounds = group.getBounds();
    focusCampusView(_campusMarkerBounds, { animate: false });
  }

  // Apply zoom-tiered visibility after fitBounds sets the campus zoom
  _syncMarkerVisibility();

  console.info(`[CampusNav:map] Rendered ${_markerLayers.size} marker(s).`);
}

/**
 * focusCampusView(boundsOverride, options)
 *
 * Fits the existing Leaflet map to the campus overlay bounds (or cached
 * marker bounds fallback) with comfortable padding and a sensible max zoom.
 *
 * @param {L.LatLngBounds|null} [boundsOverride]
 * @param {Object}              [options]
 * @returns {boolean} true if bounds were applied
 */
export function focusCampusView(boundsOverride = null, options = {}) {
  if (!_map) return false;

  const targetBounds =
    boundsOverride && typeof boundsOverride.isValid === 'function' && boundsOverride.isValid()
      ? boundsOverride
      : _campusMarkerBounds;

  if (!targetBounds || (typeof targetBounds.isValid === 'function' && !targetBounds.isValid())) {
    return false;
  }

  _map.fitBounds(targetBounds.pad(0.18), {
    maxZoom: CAMPUS_FIT_MAX_ZOOM,
    animate: options.animate ?? true
  });
  return true;
}

/**
 * highlightMarkers(filteredIds)
 *
 * Dims all markers except those whose ids are in filteredIds.
 * Pass null (or undefined) to clear all dimming (reset to normal).
 * Pass an empty array [] when active filters match zero locations so all markers dim.
 * Called by app.js when the user filters results.
 *
 * @param {Array<string>|null} filteredIds — ids of markers to highlight
 * @returns {void}
 */
export function highlightMarkers(filteredIds) {
  if (!_map) return;

  const resetAll = !Array.isArray(filteredIds);
  _activeFilterIds = resetAll ? null : new Set(filteredIds);

  // Ensure matching interior markers become visible while a search/filter is active
  _syncMarkerVisibility();

  _markerLayers.forEach((marker, id) => {
    const el = marker.getElement();
    if (!el) return;

    if (resetAll) {
      el.classList.remove('dimmed');
    } else if (_activeFilterIds.has(id)) {
      el.classList.remove('dimmed');
    } else {
      el.classList.add('dimmed');
    }
  });
}

/**
 * showEmptyStatePlaceholder()
 *
 * Makes the #map-placeholder overlay visible.
 * Called when no campus locations are configured.
 *
 * @returns {void}
 */
export function showEmptyStatePlaceholder() {
  _placeholderEl = _placeholderEl ?? document.getElementById('map-placeholder');
  if (_placeholderEl) {
    _placeholderEl.classList.remove('hidden');
    _placeholderEl.removeAttribute('aria-hidden');
  }
}

/**
 * hideEmptyStatePlaceholder()
 *
 * Hides the #map-placeholder overlay with a CSS fade transition.
 * Called once real campus locations have been loaded and rendered.
 *
 * @returns {void}
 */
export function hideEmptyStatePlaceholder() {
  _placeholderEl = _placeholderEl ?? document.getElementById('map-placeholder');
  if (_placeholderEl) {
    _placeholderEl.classList.add('hidden');
    _placeholderEl.setAttribute('aria-hidden', 'true');
  }
}

/**
 * drawPath(nodeIds, locations, options)
 *
 * Draws the Dijkstra shortest-path route on the map using a layered group:
 *   - Navy outer casing for contrast against OSM tiles and building zones
 *   - Solid gold segments for outdoor walkways
 *   - Dashed teal segments for indoor intra-building connections
 *   - Directional chevron arrows along segments
 *   - Highlighted start, intermediate junction/waypoint, and destination pins
 *
 * IMPORTANT: draws straight segments strictly between existing verified/recorded
 * node coordinates. Never fabricates intermediate bend points or corridors.
 *
 * @param {Array<string>}  nodeIds            — ordered location IDs on the route
 * @param {Array<Object>}  locations          — full array of validated locations
 * @param {Object}         [options]          — optional { isIndoorEdge: fn }
 * @returns {void}
 */
export function drawPath(nodeIds, locations, options = {}) {
  if (!_map) {
    console.error('[CampusNav:map] drawPath() called before initMap().');
    return;
  }

  // Always clear the previous route first
  clearPath();

  const liveOrigin = options?.liveOrigin &&
    typeof options.liveOrigin.lat === 'number' &&
    typeof options.liveOrigin.lng === 'number'
    ? options.liveOrigin
    : null;
  const shouldFitBounds = options?.fitBounds !== false;

  const minNodeCount = liveOrigin ? 1 : 2;
  if (!Array.isArray(nodeIds) || nodeIds.length < minNodeCount) {
    console.warn('[CampusNav:map] drawPath() requires at least two node IDs.');
    return;
  }

  _ensureRoutePanes();

  const isIndoorEdge = typeof options.isIndoorEdge === 'function'
    ? options.isIndoorEdge
    : () => false;

  const locationMap = new Map(
    (locations ?? []).map(loc => [loc.id, loc])
  );

  // Collect valid route nodes in order
  const routeNodes = [];
  for (const id of nodeIds) {
    const loc = locationMap.get(id);
    if (!loc || !loc.coordinates) {
      console.warn(`[CampusNav:map] drawPath() — location "${id}" not found or missing coordinates. Path may be incomplete.`);
      continue;
    }
    routeNodes.push(loc);
  }

  if (routeNodes.length < minNodeCount) {
    console.warn('[CampusNav:map] drawPath() — not enough valid coordinate points to draw a route.');
    return;
  }

  _routeLayerGroup = L.layerGroup();
  const bounds     = L.latLngBounds([]);

  // Optional approximate GPS-to-nearest-node approach connector (never modifies surveyed edges)
  if (liveOrigin) {
    const firstNode = routeNodes[0];
    const gpsLatLng = [liveOrigin.lat, liveOrigin.lng];
    const nodeLatLng = [firstNode.coordinates.lat, firstNode.coordinates.lng];
    const approxM = Math.round(liveOrigin.distanceMetres ?? 0);

    const approachCasing = L.polyline([gpsLatLng, nodeLatLng], {
      ...ROUTE_CASING_STYLE,
      weight: 7,
      opacity: 0.45,
      pane: 'campusRoutePane'
    });
    const approachLine = L.polyline([gpsLatLng, nodeLatLng], {
      ...ROUTE_GPS_APPROACH_STYLE,
      pane: 'campusRoutePane'
    });

    approachLine.bindTooltip(
      `Your GPS location → ${_escapeHtml(firstNode.name)}<br>` +
      `<small>Approx. ${approxM} m (straight-line approach, not surveyed)</small>`,
      { sticky: true }
    );

    _routeLayerGroup.addLayer(approachCasing);
    _routeLayerGroup.addLayer(approachLine);
    bounds.extend(gpsLatLng);
    bounds.extend(nodeLatLng);
  }

  // Draw each route segment with outdoor/indoor styling + directional arrow
  for (let i = 0; i < routeNodes.length - 1; i++) {
    const fromLoc = routeNodes[i];
    const toLoc   = routeNodes[i + 1];
    const p1      = [fromLoc.coordinates.lat, fromLoc.coordinates.lng];
    const p2      = [toLoc.coordinates.lat,   toLoc.coordinates.lng];
    const indoor  = isIndoorEdge(fromLoc.id, toLoc.id);

    const casing = L.polyline([p1, p2], { ...ROUTE_CASING_STYLE, pane: 'campusRoutePane' });
    const line   = L.polyline([p1, p2], {
      ...(indoor ? ROUTE_INDOOR_STYLE : ROUTE_OUTDOOR_STYLE),
      pane: 'campusRoutePane'
    });

    line.bindTooltip(
      `${_escapeHtml(fromLoc.name)} → ${_escapeHtml(toLoc.name)}<br>` +
      `<small>${indoor ? 'Indoor connection' : 'Outdoor walkway'}</small>`,
      { sticky: true }
    );

    _routeLayerGroup.addLayer(casing);
    _routeLayerGroup.addLayer(line);
    bounds.extend(p1);
    bounds.extend(p2);

    // Add directional midpoint arrow when coordinates are visibly separated
    const dLat = p2[0] - p1[0];
    const dLng = p2[1] - p1[1];
    if (Math.hypot(dLat, dLng) >= MIN_ARROW_SEGMENT_DEG) {
      const midLat  = (p1[0] + p2[0]) / 2;
      const midLng  = (p1[1] + p2[1]) / 2;
      const bearing = _computeBearingDeg(fromLoc.coordinates, toLoc.coordinates);
      const arrow   = _createRouteArrowMarker([midLat, midLng], bearing, indoor);
      _routeLayerGroup.addLayer(arrow);
    }
  }

  // Highlight intermediate junctions / waypoints
  const intermediateStartIdx = (liveOrigin && routeNodes.length >= 2) ? 0 : 1;
  for (let i = intermediateStartIdx; i < routeNodes.length - 1; i++) {
    const midLoc = routeNodes[i];
    const pin    = _createRouteIntermediateMarker(midLoc, i + (liveOrigin ? 1 : 0));
    _routeLayerGroup.addLayer(pin);
  }

  // Highlight start and destination markers clearly on top
  if (liveOrigin) {
    const gpsStart = _createRouteEndpointMarker({
      name: 'Your Current Location (GPS)',
      coordinates: { lat: liveOrigin.lat, lng: liveOrigin.lng }
    }, 'start');
    _routeLayerGroup.addLayer(gpsStart);
  } else {
    const startMarker = _createRouteEndpointMarker(routeNodes[0], 'start');
    _routeLayerGroup.addLayer(startMarker);
  }

  const endMarker = _createRouteEndpointMarker(routeNodes[routeNodes.length - 1], 'end');
  _routeLayerGroup.addLayer(endMarker);

  _routeLayerGroup.addTo(_map);

  // Fit the map view to show the full route comfortably without over-zooming
  if (shouldFitBounds && bounds.isValid()) {
    _map.fitBounds(bounds.pad(0.25), { maxZoom: ROUTE_FIT_MAX_ZOOM });
  }

  console.info(`[CampusNav:map] Route drawn — ${routeNodes.length} waypoint(s).`);
}

/**
 * clearPath()
 *
 * Removes the current route overlay (polylines, arrows, start/end pins).
 * Safe to call even if no route is currently drawn.
 *
 * @returns {void}
 */
export function clearPath() {
  if (_routeLayerGroup && _map) {
    _map.removeLayer(_routeLayerGroup);
    _routeLayerGroup = null;
  }
}

/**
 * setUserLocation(coords, accuracyMetres, options)
 *
 * Displays or updates the user's live GPS marker and accuracy halo on the
 * existing Leaflet map. Never called automatically — only after explicit tracking.
 *
 * @param {{ lat: number, lng: number }} coords
 * @param {number|null}                  [accuracyMetres]
 * @param {Object}                       [options] — { panTo?: boolean }
 */
export function setUserLocation(coords, accuracyMetres = null, options = {}) {
  if (!_map || !coords || typeof coords.lat !== 'number' || typeof coords.lng !== 'number') {
    return;
  }

  clearUserLocation();
  _ensureRoutePanes();

  const latLng = [coords.lat, coords.lng];
  const radius = typeof accuracyMetres === 'number' && Number.isFinite(accuracyMetres)
    ? Math.max(accuracyMetres, 4)
    : 12;

  _liveLocationGroup = L.layerGroup();

  const accuracyCircle = L.circle(latLng, {
    radius,
    pane:        'campusLiveLocationPane',
    color:       '#2563eb',
    weight:      1.5,
    opacity:     0.65,
    fillColor:   '#3b82f6',
    fillOpacity: 0.16,
    interactive: false
  });

  const userDot = L.marker(latLng, {
    pane:        'campusLiveLocationPane',
    interactive: true,
    alt:         'Your current GPS location',
    icon:        L.divIcon({
      html: `<div class="live-location-marker" aria-label="Your current location"><span class="live-location-pulse"></span><span class="live-location-core"></span></div>`,
      className:  '',
      iconSize:   [22, 22],
      iconAnchor: [11, 11]
    })
  });

  const accText = typeof accuracyMetres === 'number' && Number.isFinite(accuracyMetres)
    ? `Accuracy: approx. ±${Math.round(accuracyMetres)} m`
    : 'Live GPS position';

  userDot.bindTooltip(
    `<strong>You are here</strong><br><small>${_escapeHtml(accText)}</small>`,
    { direction: 'top', offset: [0, -12], className: 'campus-marker-tooltip' }
  );

  _liveLocationGroup.addLayer(accuracyCircle);
  _liveLocationGroup.addLayer(userDot);
  _liveLocationGroup.addTo(_map);

  if (options?.panTo) {
    const targetZoom = Math.min(Math.max(_map.getZoom(), SIDEBAR_SELECT_ZOOM), MAP_MAX_ZOOM);
    _map.setView(latLng, targetZoom, { animate: true });
  }
}

/**
 * clearUserLocation()
 * Removes the live GPS marker and accuracy circle from the map.
 */
export function clearUserLocation() {
  if (_liveLocationGroup && _map) {
    _map.removeLayer(_liveLocationGroup);
    _liveLocationGroup = null;
  }
}

/**
 * panToLocation(locationId, locations)
 *
 * Pans and zooms the existing map to focus on a specific location's marker
 * and opens its popup without opening the building information card.
 * Called when the user selects a location from the sidebar search results.
 *
 * @param {string}        locationId — id of the location to pan to
 * @param {Array<Object>} locations  — full array of validated locations
 * @returns {void}
 */
export function panToLocation(locationId, locations) {
  if (!_map) return;

  const marker = _markerLayers.get(locationId);
  const loc = (locations ?? []).find(l => l.id === locationId);
  const targetLatLng = marker
    ? marker.getLatLng()
    : (loc && loc.coordinates ? [loc.coordinates.lat, loc.coordinates.lng] : null);

  if (!targetLatLng) return;

  if (_pendingPopupHandler) {
    _map.off('moveend', _pendingPopupHandler);
    _pendingPopupHandler = null;
  }

  const targetPoint = L.latLng(targetLatLng);
  const targetZoom  = Math.min(Math.max(_map.getZoom(), SIDEBAR_SELECT_ZOOM), MAP_MAX_ZOOM);

  const openCenteredPopup = () => {
    if (!marker) return;
    if (!_map.hasLayer(marker)) marker.addTo(_map);
    const popup = marker.getPopup();
    const prevAutoPan = popup ? popup.options.autoPan : undefined;
    // Prevent popup autoPan from shifting the map off the centred coordinate
    if (popup) popup.options.autoPan = false;
    marker.openPopup();
    if (popup) popup.options.autoPan = prevAutoPan ?? true;
  };

  const alreadyCentered =
    _map.getZoom() === targetZoom &&
    _map.getCenter().distanceTo(targetPoint) < 0.5;

  if (alreadyCentered) {
    _map.setView(targetPoint, targetZoom, { animate: false });
    openCenteredPopup();
  } else {
    _pendingPopupHandler = () => {
      _pendingPopupHandler = null;
      openCenteredPopup();
    };
    _map.once('moveend', _pendingPopupHandler);
    _map.setView(targetPoint, targetZoom, { animate: true });
  }
}

/* ============================================================
   PRIVATE HELPERS
   ============================================================ */

/**
 * _createMarker(location)
 * Builds a Leaflet marker using L.divIcon for a single location.
 * The marker is a styled circle div that uses the CSS classes
 * defined in map.css (.map-marker.cat-{category}).
 *
 * @param {Object} location — a validated location object from data.js
 * @returns {L.Marker}
 */
function _createMarker(location, meta = {}) {
  const categorySlug = location.category ?? 'academic';
  const visual       = _resolveMarkerVisual(location, meta);
  const shortLabel   = location.shortName ?? location.name ?? '';

  const size   = visual.isHub ? 36 : 32;
  const half   = size / 2;
  let anchorX  = half;
  if (meta.overlapSlot >= 0 && meta.overlapTotal > 1) {
    const offset = (meta.overlapSlot - (meta.overlapTotal - 1) / 2) * 18;
    anchorX = half - offset;
  }

  const modClasses = [
    `cat-${categorySlug}`,
    visual.isHub ? 'map-marker-hub' : '',
    visual.isEntrance ? 'map-marker-entrance' : '',
    visual.isBlockLetter ? 'map-marker-block-letter' : '',
    meta.tier === 'tier3' ? 'map-marker-detail' : ''
  ].filter(Boolean).join(' ');

  const iconHtml = `<div class="map-marker ${modClasses}" title="${_escapeHtml(shortLabel)}" role="img" aria-label="${_escapeHtml(location.name)}">${visual.glyph}</div>`;

  const divIcon = L.divIcon({
    html:        iconHtml,
    className:   '',            // Clear Leaflet's default white box class
    iconSize:    [size, size],
    iconAnchor:  [anchorX, half],
    popupAnchor: [half - anchorX, -(half + 4)]
  });

  const marker = L.marker(
    [location.coordinates.lat, location.coordinates.lng],
    { icon: divIcon, alt: location.name }
  );

  // Bind a hover tooltip showing full location name, category, and optional floor
  const floorNote = typeof location.floor === 'number' && location.floor >= 1
    ? ` · Floor ${location.floor}`
    : '';
  marker.bindTooltip(
    `<strong>${_escapeHtml(location.name)}</strong><br>` +
    `<small>${_escapeHtml(_formatCategory(categorySlug))}${_escapeHtml(floorNote)}</small>`,
    { direction: 'top', offset: [0, -(half + 2)], opacity: 0.96, className: 'campus-marker-tooltip' }
  );

  // Bind a simple popup showing the name and category
  marker.bindPopup(
    `<strong>${_escapeHtml(location.name)}</strong><br>` +
    `<span style="font-size:0.8em;color:#5a6a8a;">${_formatCategory(categorySlug)}</span>`,
    { maxWidth: 220 }
  );

  // Fire a custom event when this marker is clicked so ui.js can open the
  // building info card without map.js needing to know about ui.js
  marker.on('click', () => {
    document.dispatchEvent(
      new CustomEvent('campusnav:markerclick', { detail: { locationId: location.id } })
    );
  });

  return marker;
}

function _resolveMarkerVisual(location, meta) {
  const id           = location.id ?? '';
  const categorySlug = location.category ?? 'academic';
  const isEntrance   = Boolean(meta.isEntrance);
  const isHub        = Boolean(meta.isHub);

  // Distinct block letters for A, B, C, D Academic Blocks
  const blockLetters = { 'a-block': 'A', 'b-block': 'B', 'c-block': 'C', 'd-block': 'D' };
  if (blockLetters[id]) {
    return { glyph: blockLetters[id], isHub: true, isEntrance: false, isBlockLetter: true };
  }

  if (id === 'college-entrance') {
    return { glyph: '⛩️', isHub: true, isEntrance: true, isBlockLetter: false };
  }
  if (isEntrance) {
    return { glyph: '🚪', isHub: false, isEntrance: true, isBlockLetter: false };
  }
  if (id === 'parking') {
    return { glyph: '🅿️', isHub: true, isEntrance: false, isBlockLetter: false };
  }
  if (id === 'library') {
    return { glyph: '📚', isHub: true, isEntrance: false, isBlockLetter: false };
  }
  if (id === 'basketball-court') {
    return { glyph: '🏀', isHub, isEntrance: false, isBlockLetter: false };
  }
  if (id === 'rangamantapa') {
    return { glyph: '🎭', isHub, isEntrance: false, isBlockLetter: false };
  }
  if (id === 'temple') {
    return { glyph: '🛕', isHub, isEntrance: false, isBlockLetter: false };
  }
  if (id === 'meditation-hall') {
    return { glyph: '🧘', isHub: false, isEntrance: false, isBlockLetter: false };
  }
  if (id.includes('washroom')) {
    return { glyph: '🚻', isHub: false, isEntrance: false, isBlockLetter: false };
  }
  if (categorySlug === 'laboratories' && (id.includes('computer') || id.includes('cloud') || id.includes('robotics') || id.includes('samsung') || id.includes('caed'))) {
    return { glyph: '💻', isHub: false, isEntrance: false, isBlockLetter: false };
  }
  if (categorySlug === 'academic' && !isHub) {
    return { glyph: '🎓', isHub: false, isEntrance: false, isBlockLetter: false };
  }

  return {
    glyph: CATEGORY_ICONS[categorySlug] ?? FALLBACK_ICON,
    isHub,
    isEntrance: false,
    isBlockLetter: false
  };
}

/**
 * _clearMarkers()
 * Removes all current markers from the map and clears the registry.
 */
function _clearMarkers() {
  _markerLayers.forEach(marker => {
    if (_map && _map.hasLayer(marker)) _map.removeLayer(marker);
  });
  _markerLayers.clear();
}

/**
 * _classifyMarkerTier(locationId, hasBuildingConfig)
 * Assigns each destination a zoom visibility tier without changing coordinates:
 *   'tier1' — overview landmarks (academic blocks, main gate, library, parking, hostels, canteen)
 *   'tier2' — secondary facilities & building entrances (mid zoom when clear of Tier 1)
 *   'tier3' — individual departments, labs, washrooms, offices (detail zoom >= 19)
 */
function _classifyMarkerTier(locationId, hasBuildingConfig) {
  if (!hasBuildingConfig) return 'tier1';
  if (OVERVIEW_LANDMARK_IDS.has(locationId)) return 'tier1';
  if (SECONDARY_LANDMARK_IDS.has(locationId)) return 'tier2';
  return 'tier3';
}

/**
 * _projectLatLngToPx(lat, lng, zoom)
 * Projects a geographic coordinate to screen/world pixel coordinates at zoom.
 */
function _projectLatLngToPx(lat, lng, zoom) {
  if (_map && typeof _map.latLngToContainerPoint === 'function') {
    const pt = _map.latLngToContainerPoint([lat, lng]);
    if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) return pt;
  }
  const scale  = 256 * Math.pow(2, zoom);
  const x      = ((lng + 180) / 360) * scale;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const y      = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/**
 * _syncMarkerVisibility()
 * Enforces progressive 3-tier marker visibility by zoom level:
 *   - Zoom < 18:  Tier 1 overview landmarks only
 *   - Zoom 18:    Tier 1 + non-overlapping Tier 2 facilities/entrances
 *   - Zoom >= 19: All 51 destinations (Tier 1 + Tier 2 + Tier 3)
 * Active search/category matches are always shown regardless of zoom.
 */
function _syncMarkerVisibility() {
  if (!_map) return;
  const zoom       = _map.getZoom();
  const showDetail = zoom >= DETAIL_MARKER_ZOOM;
  const showMid    = zoom >= MID_MARKER_ZOOM;

  // At mid zoom (18), project Tier 1 hubs so nearby Tier 2 icons do not pile onto A/B/C/D/Library
  const tier1Px = [];
  if (showMid && !showDetail) {
    _markerMetaById.forEach((meta) => {
      if (meta.tier === 'tier1') {
        tier1Px.push(_projectLatLngToPx(meta.lat, meta.lng, zoom));
      }
    });
  }

  _markerLayers.forEach((marker, id) => {
    const meta       = _markerMetaById.get(id);
    const tier       = meta?.tier ?? 'tier1';
    const isFiltered = _activeFilterIds !== null && _activeFilterIds.has(id);

    let shouldShow = false;
    if (isFiltered || showDetail || tier === 'tier1') {
      shouldShow = true;
    } else if (tier === 'tier2' && showMid) {
      const pt = _projectLatLngToPx(meta.lat, meta.lng, zoom);
      const overlapsHub = tier1Px.some(
        hubPt => Math.hypot(pt.x - hubPt.x, pt.y - hubPt.y) < MID_ZOOM_HUB_CLEARANCE_PX
      );
      shouldShow = !overlapsHub;
    }

    if (shouldShow && !_map.hasLayer(marker)) {
      marker.addTo(_map);
    } else if (!shouldShow && _map.hasLayer(marker)) {
      _map.removeLayer(marker);
    }
  });
}

/**
 * _ensureRoutePanes()
 * Creates dedicated Leaflet panes so the selected route and its pins sit cleanly
 * above building zones and background pathways.
 */
function _ensureRoutePanes() {
  if (!_map) return;
  const createPane = (name, zIndex) => {
    if (!_map.getPane(name)) {
      const pane = _map.createPane(name);
      pane.style.zIndex = String(zIndex);
    }
  };
  createPane('campusRoutePane',        610);
  createPane('campusRouteMarkersPane', 660);
  createPane('campusLiveLocationPane', 670);
}

/**
 * _computeBearingDeg(fromCoords, toCoords)
 * Computes clockwise bearing in degrees from North (0–360).
 */
function _computeBearingDeg(fromCoords, toCoords) {
  const dLat = toCoords.lat - fromCoords.lat;
  const dLng = (toCoords.lng - fromCoords.lng) * Math.cos((fromCoords.lat * Math.PI) / 180);
  const rad  = Math.atan2(dLng, dLat);
  return ((rad * 180) / Math.PI + 360) % 360;
}

/**
 * _createRouteArrowMarker(latLng, bearingDeg, isIndoor)
 * Creates a directional arrowhead rotated along the route segment bearing.
 */
function _createRouteArrowMarker(latLng, bearingDeg, isIndoor) {
  const modeClass = isIndoor ? 'is-indoor' : 'is-outdoor';
  const html = `
    <div class="route-arrow-marker ${modeClass}" style="transform: rotate(${Math.round(bearingDeg)}deg);" aria-hidden="true">
      <svg viewBox="0 0 16 16" width="14" height="14">
        <path d="M8 2 L14 13 L8 10 L2 13 Z" />
      </svg>
    </div>`;

  return L.marker(latLng, {
    pane:        'campusRouteMarkersPane',
    interactive: false,
    icon:        L.divIcon({
      html,
      className:  '',
      iconSize:   [16, 16],
      iconAnchor: [8, 8]
    })
  });
}

/**
 * _createRouteIntermediateMarker(loc, stepIndex)
 * Highlights intermediate junctions (and hub waypoints) along the selected route.
 */
function _createRouteIntermediateMarker(loc, stepIndex) {
  const isJunction = Boolean(loc.isJunction);
  const cls        = isJunction ? 'route-pin-junction' : 'route-pin-waypoint';
  const size       = isJunction ? 16 : 12;
  const anchor     = size / 2;

  const marker = L.marker([loc.coordinates.lat, loc.coordinates.lng], {
    pane:        'campusRouteMarkersPane',
    interactive: true,
    alt:         loc.name,
    icon:        L.divIcon({
      html:       `<div class="${cls}" title="${_escapeHtml(loc.name)}" aria-hidden="true"></div>`,
      className:  '',
      iconSize:   [size, size],
      iconAnchor: [anchor, anchor]
    })
  });

  const roleLabel = isJunction ? 'Intermediate Junction' : 'Route Waypoint';
  marker.bindTooltip(
    `<strong>${stepIndex}. ${_escapeHtml(loc.name)}</strong><br><small>${roleLabel}</small>`,
    { direction: 'top', offset: [0, -8] }
  );
  return marker;
}

/**
 * _createRouteEndpointMarker(loc, kind)
 * Creates a prominent Start or Destination marker along the active route.
 * @param {'start'|'end'} kind
 */
function _createRouteEndpointMarker(loc, kind) {
  const isStart = kind === 'start';
  const cls     = isStart ? 'route-pin-start' : 'route-pin-end';
  const badge   = isStart ? 'S' : 'D';
  const label   = isStart ? 'Start' : 'Destination';

  const marker = L.marker([loc.coordinates.lat, loc.coordinates.lng], {
    pane:        'campusRouteMarkersPane',
    interactive: true,
    alt:         `${label}: ${loc.name}`,
    icon:        L.divIcon({
      html:       `<div class="route-pin ${cls}" aria-label="${_escapeHtml(label)}: ${_escapeHtml(loc.name)}">${badge}</div>`,
      className:  '',
      iconSize:   [26, 26],
      iconAnchor: [13, 13]
    })
  });

  marker.bindTooltip(
    `<strong>${label}: ${_escapeHtml(loc.name)}</strong>`,
    { direction: 'top', offset: [0, -14] }
  );
  return marker;
}

/**
 * _escapeHtml(str)
 * Minimal HTML-escape to prevent XSS when injecting location names into
 * marker title attributes and popup HTML.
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

/**
 * _formatCategory(slug)
 * Converts a category slug to a display label.
 * e.g. 'food-refreshments' → 'Food & Refreshments'
 *
 * @param {string} slug
 * @returns {string}
 */
function _formatCategory(slug) {
  const labels = {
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
  return labels[slug] ?? slug;
}
