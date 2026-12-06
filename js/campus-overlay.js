/**
 * campus-overlay.js — Campus-specific Leaflet overlay layers
 * Campus Navigation System
 * GSSS Institute of Engineering and Technology for Women, Mysuru
 *
 * Responsibility:
 *   Renders campus-specific map overlays onto the single existing Leaflet
 *   map instance created by map.js:
 *     - Building zones (verified polygons when provided; clearly labelled
 *       approximate cluster/point zones otherwise)
 *     - Pedestrian network from existing edges (outdoor walkways vs. indoor
 *       intra-building connections)
 *     - Distinct walkway junction and entrance indicators
 *     - Zoom-dependent building labels and clutter control
 *
 * Exported functions:
 *   initCampusOverlay(map, options) — creates panes, builds overlay layers,
 *                                     attaches zoom handler & layer control
 *   getOverlayLayers()              — returns Leaflet layer groups by label
 *   updateOverlayZoomState()        — syncs visibility with current map zoom
 *   getCampusOverlayBounds()        — returns combined L.LatLngBounds or null
 */

/* ============================================================
   ZOOM THRESHOLDS
   Controls map density across city, campus, and room zoom levels.
   ============================================================ */
const ZOOM_SHOW_SECONDARY_LABELS = 18;
const ZOOM_SHOW_DETAIL_LABELS    = 19;
const ZOOM_SHOW_WALKWAYS         = 17;
const ZOOM_SHOW_NODES            = 17;
const ZOOM_SHOW_INDOOR_PATHS     = 19;

/** Minimum pixel gap enforced between any two visible labels. */
const LABEL_COLLISION_MARGIN_PX = 6;

/** Half-size of marker hitbox avoided when placing labels. */
const MARKER_HITBOX_HALF_PX = 12;

/** Priority overrides so key campus landmarks win label placement at overview zoom. */
const BUILDING_PRIORITY_ORDER = new Map([
  ['a-block',             100],
  ['d-block',              95],
  ['college-entrance',     94],
  ['canteen',              90],
  ['library',              88],
  ['sindhu-hostel',        86],
  ['b-block',              84],
  ['c-block',              82],
  ['architecture-block',   80],
  ['kaveri-hostel',        78],
  ['ganga-hostel',         76],
  ['yamuna-hostel',        74],
  ['parking',              72],
  ['rangamantapa',         70],
  ['basketball-court',     56],
  ['hostel-mess-2',        54],
  ['girls-hostel-office',  52],
  ['temple',               50]
]);

/** Padding (in metres) applied around cluster convex hulls. */
const CLUSTER_BUFFER_METRES = 5;

/** Radius (in metres) for approximate single-point facility zones. */
const POINT_ZONE_RADIUS_METRES = 8;

/* ============================================================
   NATURAL CAMPUS ZONE PALETTE (Google-Maps-inspired tints)
   Uses subtle fills paired with crisp category border strokes.
   ============================================================ */
const ZONE_PALETTE = {
  'academic':          { stroke: '#3b82f6', fill: '#dbeafe' },
  'administrative':    { stroke: '#7c3aed', fill: '#ede9fe' },
  'library':           { stroke: '#16a34a', fill: '#dcfce7' },
  'laboratories':      { stroke: '#ea580c', fill: '#ffedd5' },
  'food-refreshments': { stroke: '#d97706', fill: '#fef3c7' },
  'sports-recreation': { stroke: '#059669', fill: '#d1fae5' },
  'hostel':            { stroke: '#9333ea', fill: '#f3e8ff' },
  'amenities':         { stroke: '#64748b', fill: '#f1f5f9' },
  'entrance-parking':  { stroke: '#475569', fill: '#e2e8f0' }
};

/* ============================================================
   MODULE STATE
   ============================================================ */
let _map                 = null;
let _zonesGroup          = null;
let _routingNetworkGroup = null;
let _outdoorPathsGroup   = null;
let _indoorPathsGroup    = null;
let _nodesGroup          = null;
let _labelsGroup         = null;
let _layerControl        = null;

/** Track label entries with priority & coordinates for zoom/collision resolution. */
const _labelEntries = [];

/** Track primary marker anchors (hubs/facilities) so labels avoid covering icons. */
const _markerObstacles = [];

/** Track entrance ring markers so building entrance halos wait until detail zoom. */
const _entranceRingEntries = [];

/** Track combined bounds of all overlay features. */
let _overlayBounds = null;

/* ============================================================
   PUBLIC API
   ============================================================ */

/**
 * initCampusOverlay(map, options)
 *
 * Attaches custom panes and campus overlay layers to the existing Leaflet map.
 * Safe to call once on startup; clears and rebuilds layers if called again.
 *
 * @param {L.Map}  map
 * @param {Object} options
 * @param {Array<Object>} options.locations     — all validated locations
 * @param {Array<Object>} options.edges         — all validated edges
 * @param {Array<Object>} options.buildings     — validated campus-buildings.json entries
 * @param {Function}      options.isIndoorEdge  — (fromId, toId) => boolean
 */
export function initCampusOverlay(map, options = {}) {
  if (!map || typeof L === 'undefined') return;

  _map = map;
  const {
    locations    = [],
    edges        = [],
    buildings    = [],
    isIndoorEdge = () => false,
    baseLayers   = null
  } = options;

  _ensurePanes(map);
  _clearExistingLayers();

  _zonesGroup          = L.layerGroup();
  _routingNetworkGroup = L.layerGroup();
  _outdoorPathsGroup   = L.layerGroup();
  _indoorPathsGroup    = L.layerGroup();
  _nodesGroup          = L.layerGroup();
  _labelsGroup         = L.layerGroup();

  const locationMap = new Map(locations.map(loc => [loc.id, loc]));

  // 1. Building zones (verified polygons or clearly marked approximate zones)
  _renderBuildingZones(buildings, locationMap);

  // 2. Pedestrian pathways (grouped inside optional Routing Network — hidden by default)
  _renderWalkways(edges, locationMap, isIndoorEdge);

  // 3. Junctions and entrance indicators (inside optional Routing Network)
  _renderJunctionsAndEntrances(locations, buildings);

  // Assemble Routing Network sub-layers (indoor sub-layer toggled at detail zoom)
  _routingNetworkGroup.addLayer(_outdoorPathsGroup);
  _routingNetworkGroup.addLayer(_nodesGroup);

  // 4. Readable building & progressive detail labels
  _renderBuildingLabels(buildings, locations, locationMap);

  // Default visible campus overlays ONLY: clean building zones and labels.
  // Background routing lines remain hidden by default unless "Routing Network" is toggled on.
  _zonesGroup.addTo(map);
  _labelsGroup.addTo(map);

  // Add Leaflet layer control for toggling base map styles & campus overlays
  _attachLayerControl(map, baseLayers);

  // Sync zoom-dependent visibility now and when layers/zoom change
  map.off('zoomend', updateOverlayZoomState);
  map.on('zoomend', updateOverlayZoomState);
  map.off('overlayadd', updateOverlayZoomState);
  map.on('overlayadd', updateOverlayZoomState);
  map.off('overlayremove', updateOverlayZoomState);
  map.on('overlayremove', updateOverlayZoomState);
  updateOverlayZoomState();

  console.info(
    `[CampusNav:overlay] Initialised — ${buildings.length} building zone(s), ` +
    `${edges.length} pathway edge(s).`
  );
}

/**
 * getOverlayLayers()
 * Returns the map of overlay layer groups exposed to the layer control.
 * @returns {Object}
 */
export function getOverlayLayers() {
  return {
    'Building Zones':  _zonesGroup,
    'Building Labels': _labelsGroup,
    'Routing Network': _routingNetworkGroup,
    'Outdoor Walkways': _outdoorPathsGroup,
    'Indoor Connections': _indoorPathsGroup
  };
}

/**
 * updateOverlayZoomState()
 * Adjusts visibility of optional routing sub-layers and progressive labels
 * according to the current map zoom level to prevent clutter.
 */
export function updateOverlayZoomState() {
  if (!_map) return;
  const zoom = _map.getZoom();

  // Only reveal indoor connections inside Routing Network when the user explicitly
  // enables Routing Network AND is zoomed into detail level (>= 19).
  const routingActive = Boolean(_routingNetworkGroup && _map.hasLayer(_routingNetworkGroup));
  if (routingActive && _routingNetworkGroup) {
    if (!_routingNetworkGroup.hasLayer(_outdoorPathsGroup)) {
      _routingNetworkGroup.addLayer(_outdoorPathsGroup);
    }
    if (!_routingNetworkGroup.hasLayer(_nodesGroup)) {
      _routingNetworkGroup.addLayer(_nodesGroup);
    }
    if (zoom >= ZOOM_SHOW_INDOOR_PATHS && !_routingNetworkGroup.hasLayer(_indoorPathsGroup)) {
      _routingNetworkGroup.addLayer(_indoorPathsGroup);
    } else if (zoom < ZOOM_SHOW_INDOOR_PATHS && _routingNetworkGroup.hasLayer(_indoorPathsGroup)) {
      _routingNetworkGroup.removeLayer(_indoorPathsGroup);
    }
  }

  // Toggle overview vs detailed zoom class on the map container for label scaling
  const container = typeof _map.getContainer === 'function' ? _map.getContainer() : null;
  if (container?.classList) {
    container.classList.toggle('map-zoom-overview', zoom < ZOOM_SHOW_SECONDARY_LABELS);
    container.classList.toggle('map-zoom-detail',   zoom >= ZOOM_SHOW_INDOOR_PATHS);
  }

  // Resolve non-overlapping labels and detail entrance rings for the current zoom
  _resolveVisibleLabels(zoom);
  for (const entry of _entranceRingEntries) {
    if (!entry.marker || !_nodesGroup) continue;
    const shouldShow = zoom >= entry.minZoom;
    if (shouldShow && !_nodesGroup.hasLayer(entry.marker)) {
      _nodesGroup.addLayer(entry.marker);
    } else if (!shouldShow && _nodesGroup.hasLayer(entry.marker)) {
      _nodesGroup.removeLayer(entry.marker);
    }
  }
}

/**
 * getCampusOverlayBounds()
 * Returns the combined geographic bounds of campus zones, or null if empty.
 * @returns {L.LatLngBounds|null}
 */
export function getCampusOverlayBounds() {
  return _overlayBounds;
}

/* ============================================================
   PRIVATE HELPERS — PANES & SETUP
   ============================================================ */

function _ensurePanes(map) {
  const createPane = (name, zIndex) => {
    if (!map.getPane(name)) {
      const pane = map.createPane(name);
      pane.style.zIndex = String(zIndex);
    }
  };
  createPane('campusZonesPane',  350);
  createPane('campusPathsPane',  410);
  createPane('campusNodesPane',  520);
  createPane('campusLabelsPane', 620);
}

function _clearExistingLayers() {
  if (_layerControl && _map) {
    _map.removeControl(_layerControl);
    _layerControl = null;
  }
  const groups = [_zonesGroup, _routingNetworkGroup, _outdoorPathsGroup, _indoorPathsGroup, _nodesGroup, _labelsGroup];
  for (const g of groups) {
    if (g && _map && _map.hasLayer(g)) {
      _map.removeLayer(g);
    }
  }
  _labelEntries.length = 0;
  _markerObstacles.length = 0;
  _entranceRingEntries.length = 0;
  _overlayBounds = null;
}

function _attachLayerControl(map, baseLayers = null) {
  const overlays = {};
  if (_zonesGroup)          overlays['Campus Buildings (Approx.)'] = _zonesGroup;
  if (_labelsGroup)         overlays['Building Labels']            = _labelsGroup;
  if (_routingNetworkGroup) overlays['Routing Network']            = _routingNetworkGroup;

  _layerControl = L.control.layers(baseLayers, overlays, {
    position:  'topleft',
    collapsed: true
  }).addTo(map);
}

/* ============================================================
   PRIVATE HELPERS — BUILDING ZONES
   ============================================================ */

function _renderBuildingZones(buildings, locationMap) {
  const bounds = L.latLngBounds([]);

  for (const bldg of buildings) {
    const palette = ZONE_PALETTE[bldg.category] ?? { stroke: '#3b82f6', fill: '#dbeafe' };

    // Case 1: Verified surveyed polygon supplied
    if (Array.isArray(bldg.polygon) && bldg.polygon.length >= 3 && !bldg.isApproximate) {
      const poly = L.polygon(bldg.polygon, {
        pane:        'campusZonesPane',
        color:       palette.stroke,
        weight:      2,
        opacity:     0.9,
        fillColor:   palette.fill,
        fillOpacity: 0.45,
        className:   'campus-zone campus-zone-verified'
      });
      poly.bindTooltip(
        `<strong>${_escapeHtml(bldg.name)}</strong><br><span class="zone-status verified">Verified footprint</span>`,
        { sticky: true, direction: 'top' }
      );
      _bindZoneInteractions(poly, bldg.id, { weight: 2, fillOpacity: 0.45 });
      _zonesGroup.addLayer(poly);
      bounds.extend(poly.getBounds());
      continue;
    }

    // Case 2: Multi-point cluster — compute convex hull from existing coordinates
    if (bldg.zoneType === 'cluster') {
      const clusterPts = _collectUniquePoints(bldg.memberIds, locationMap);
      const hull = _computeBufferedHull(clusterPts, CLUSTER_BUFFER_METRES);

      if (hull && hull.length >= 3) {
        const poly = L.polygon(hull, {
          pane:        'campusZonesPane',
          color:       palette.stroke,
          weight:      1.6,
          opacity:     0.78,
          dashArray:   '5, 5',
          fillColor:   palette.fill,
          fillOpacity: 0.34,
          className:   'campus-zone campus-zone-approx'
        });
        poly.bindTooltip(
          `<strong>${_escapeHtml(bldg.name)}</strong><br>` +
          `<span class="zone-status approx">Approximate zone (footprint not surveyed)</span>`,
          { sticky: true, direction: 'top' }
        );
        _bindZoneInteractions(poly, bldg.id, { weight: 1.6, fillOpacity: 0.34 });
        _zonesGroup.addLayer(poly);
        bounds.extend(poly.getBounds());
        continue;
      }
    }

    // Case 3: Single-point facility — clearly marked approximate circle zone (no invented rectangle)
    const hubLoc = bldg.hubId ? locationMap.get(bldg.hubId) : null;
    if (hubLoc?.coordinates) {
      const circle = L.circle([hubLoc.coordinates.lat, hubLoc.coordinates.lng], {
        pane:        'campusZonesPane',
        radius:      POINT_ZONE_RADIUS_METRES,
        color:       palette.stroke,
        weight:      1.4,
        opacity:     0.72,
        dashArray:   '4, 4',
        fillColor:   palette.fill,
        fillOpacity: 0.3,
        className:   'campus-zone campus-zone-point-approx'
      });
      circle.bindTooltip(
        `<strong>${_escapeHtml(bldg.name)}</strong><br>` +
        `<span class="zone-status approx">Approximate point zone (footprint not surveyed)</span>`,
        { sticky: true, direction: 'top' }
      );
      _bindZoneInteractions(circle, bldg.id, { weight: 1.4, fillOpacity: 0.3 });
      _zonesGroup.addLayer(circle);
      bounds.extend(circle.getLatLng());
    }
  }

  _overlayBounds = bounds.isValid() ? bounds : null;
}

function _bindZoneInteractions(layer, buildingId, baseStyle) {
  layer.on('click', (e) => {
    if (e?.originalEvent?.stopPropagation) e.originalEvent.stopPropagation();
    if (typeof L !== 'undefined' && L.DomEvent?.stopPropagation) {
      L.DomEvent.stopPropagation(e);
    }
    document.dispatchEvent(
      new CustomEvent('campusnav:buildingclick', { detail: { buildingId } })
    );
  });

  if (typeof layer.setStyle === 'function') {
    layer.on('mouseover', () => {
      layer.setStyle({ weight: baseStyle.weight + 0.8, fillOpacity: Math.min(baseStyle.fillOpacity + 0.16, 0.65) });
    });
    layer.on('mouseout', () => {
      layer.setStyle(baseStyle);
    });
  }
}

/* ============================================================
   PRIVATE HELPERS — PEDESTRIAN WALKWAYS
   ============================================================ */

function _renderWalkways(edges, locationMap, isIndoorEdge) {
  for (const edge of edges) {
    const fromLoc = locationMap.get(edge.from);
    const toLoc   = locationMap.get(edge.to);
    if (!fromLoc?.coordinates || !toLoc?.coordinates) continue;

    const coords = [
      [fromLoc.coordinates.lat, fromLoc.coordinates.lng],
      [toLoc.coordinates.lat,   toLoc.coordinates.lng]
    ];

    const indoor    = isIndoorEdge(edge.from, edge.to);
    const distLabel = edge.estimated ? `~${edge.distanceMetres} m (est.)` : `${edge.distanceMetres} m`;
    const typeLabel = indoor ? 'Indoor connection' : 'Outdoor walkway';

    if (indoor) {
      const line = L.polyline(coords, {
        pane:        'campusPathsPane',
        color:       '#64748b',
        weight:      1.75,
        opacity:     0.45,
        dashArray:   '2, 6',
        interactive: true,
        className:   'campus-path campus-path-indoor'
      });
      line.bindTooltip(
        `${_escapeHtml(fromLoc.name)} ↔ ${_escapeHtml(toLoc.name)}<br>` +
        `<small>${typeLabel} · ${distLabel}</small>`,
        { sticky: true }
      );
      _indoorPathsGroup.addLayer(line);
    } else {
      // Subtle casing + muted walkway stroke so active Dijkstra routes stand out
      const casing = L.polyline(coords, {
        pane:        'campusPathsPane',
        color:       '#ffffff',
        weight:      3.5,
        opacity:     0.35,
        interactive: false
      });
      const line = L.polyline(coords, {
        pane:      'campusPathsPane',
        color:     '#475569',
        weight:    2,
        opacity:   0.5,
        dashArray: '6, 4',
        className: 'campus-path campus-path-outdoor'
      });
      line.bindTooltip(
        `${_escapeHtml(fromLoc.name)} ↔ ${_escapeHtml(toLoc.name)}<br>` +
        `<small>${typeLabel} · ${distLabel}</small>`,
        { sticky: true }
      );
      _outdoorPathsGroup.addLayer(casing);
      _outdoorPathsGroup.addLayer(line);
    }
  }
}

/* ============================================================
   PRIVATE HELPERS — JUNCTIONS & ENTRANCES
   ============================================================ */

function _renderJunctionsAndEntrances(locations, buildings) {
  const entranceIds = new Set();
  for (const bldg of buildings) {
    for (const id of bldg.entranceIds) entranceIds.add(id);
  }

  for (const loc of locations) {
    if (!loc.coordinates) continue;
    const latLng = [loc.coordinates.lat, loc.coordinates.lng];

    // Walkway junctions (excluded from destination search/QR)
    if (loc.isJunction) {
      const icon = L.divIcon({
        html:       `<div class="campus-junction-marker" title="${_escapeHtml(loc.name)}" aria-label="${_escapeHtml(loc.name)}"></div>`,
        className:  '',
        iconSize:   [14, 14],
        iconAnchor: [7, 7]
      });
      const marker = L.marker(latLng, {
        pane:        'campusNodesPane',
        icon,
        interactive: true,
        alt:         loc.name
      });
      marker.bindTooltip(
        `<strong>${_escapeHtml(loc.name)}</strong><br><small>Walkway Junction</small>`,
        { direction: 'top', offset: [0, -8] }
      );
      _nodesGroup.addLayer(marker);
      continue;
    }

    // Distinct visual entrance halo around verified entrance nodes
    const isEntrance =
      entranceIds.has(loc.id) ||
      loc.id === 'college-entrance' ||
      loc.id.includes('entrance');

    if (isEntrance) {
      const ringIcon = L.divIcon({
        html:       `<div class="campus-entrance-ring" aria-hidden="true"></div>`,
        className:  '',
        iconSize:   [42, 42],
        iconAnchor: [21, 21]
      });
      const ringMarker = L.marker(latLng, {
        pane:        'campusNodesPane',
        icon:        ringIcon,
        interactive: false
      });
      const minZoom = loc.id === 'college-entrance' ? ZOOM_SHOW_NODES : ZOOM_SHOW_DETAIL_LABELS;
      _entranceRingEntries.push({ marker: ringMarker, minZoom });
    }
  }
}

/* ============================================================
   PRIVATE HELPERS — BUILDING & DETAIL LABELS (COLLISION-AWARE)
   ============================================================ */

function _buildLabelIcon(text, isApprox, isDetail, pos) {
  const approxHtml = isApprox ? '<span class="approx-tag" title="Approximate zone"> ≈</span>' : '';
  const tierClass  = isDetail ? 'is-detail' : (isApprox ? 'is-approx' : 'is-verified');
  return L.divIcon({
    html:       `<div class="campus-building-label ${tierClass} label-pos-${pos}">${_escapeHtml(text)}${approxHtml}</div>`,
    className:  '',
    iconSize:   [0, 0],
    iconAnchor: [0, 0]
  });
}

function _renderBuildingLabels(buildings, locations, locationMap) {
  const buildingAnchorIds = new Set();

  // 1. Register building-level labels (Tier 1 & Tier 2)
  for (const bldg of buildings) {
    const center = _getBuildingLabelAnchor(bldg, locationMap);
    if (!center) continue;

    if (bldg.hubId) buildingAnchorIds.add(bldg.hubId);
    const labelText = bldg.shortName || bldg.name;
    const priority  = BUILDING_PRIORITY_ORDER.get(bldg.id) ?? (bldg.labelPriority === 'primary' ? 70 : 50);
    const minZoom   = bldg.labelPriority === 'secondary' ? ZOOM_SHOW_SECONDARY_LABELS : 0;

    const hubLoc = bldg.hubId ? locationMap.get(bldg.hubId) : null;
    if (hubLoc?.coordinates) {
      _markerObstacles.push({
        ownerId:  bldg.id,
        lat:      hubLoc.coordinates.lat,
        lng:      hubLoc.coordinates.lng,
        minZoom,
        isDetail: false
      });
    }

    const marker = L.marker(center, {
      pane:        'campusLabelsPane',
      icon:        _buildLabelIcon(labelText, bldg.isApproximate, false, 'top'),
      interactive: false
    });

    _labelEntries.push({
      id:         bldg.id,
      memberIds:  new Set(bldg.memberIds ?? []),
      text:       labelText,
      isApprox:   Boolean(bldg.isApproximate),
      isDetail:   false,
      lat:        center[0],
      lng:        center[1],
      priority,
      minZoom,
      marker,
      currentPos: 'top'
    });
  }

  // 2. Register progressive detail labels (Tier 3: entrances, departments, labs, amenities)
  for (const loc of locations) {
    if (loc.isJunction || !loc.coordinates) continue;

    // Register marker obstacle for entrances & interior destinations
    if (!buildingAnchorIds.has(loc.id)) {
      const isEntrance = loc.id === 'college-entrance' || loc.id.includes('entrance') || loc.id === 'reception';
      _markerObstacles.push({
        ownerId:  loc.id,
        lat:      loc.coordinates.lat,
        lng:      loc.coordinates.lng,
        minZoom:  isEntrance ? 0 : ZOOM_SHOW_DETAIL_LABELS,
        isDetail: !isEntrance
      });
    }

    // Skip hubs already represented by a building label
    if (buildingAnchorIds.has(loc.id)) continue;

    const labelText  = loc.shortName || loc.name;
    const isEntrance = loc.id === 'college-entrance' || loc.id.includes('entrance') || loc.id === 'reception';
    const priority   = isEntrance ? 36 : (loc.id.includes('washroom') ? 20 : 30);

    const marker = L.marker([loc.coordinates.lat, loc.coordinates.lng], {
      pane:        'campusLabelsPane',
      icon:        _buildLabelIcon(labelText, false, true, 'top'),
      interactive: false
    });

    _labelEntries.push({
      id:         loc.id,
      memberIds:  null,
      text:       labelText,
      isApprox:   false,
      isDetail:   true,
      lat:        loc.coordinates.lat,
      lng:        loc.coordinates.lng,
      priority,
      minZoom:    ZOOM_SHOW_DETAIL_LABELS,
      marker,
      currentPos: 'top'
    });
  }
}

/**
 * _resolveVisibleLabels(zoom)
 * Places labels in descending priority order across 4 candidate positions
 * (top, bottom, right, left), hiding any label whose bounding box collides
 * with higher-priority labels or nearby marker icons at the current zoom.
 */
function _resolveVisibleLabels(zoom) {
  if (!_labelsGroup) return;

  const eligible = _labelEntries
    .filter(e => zoom >= e.minZoom)
    .sort((a, b) => b.priority - a.priority);

  const ineligible = _labelEntries.filter(e => zoom < e.minZoom);
  for (const entry of ineligible) {
    if (_labelsGroup.hasLayer(entry.marker)) {
      _labelsGroup.removeLayer(entry.marker);
    }
  }

  // Project marker obstacles at current zoom
  const activeObstacles = _markerObstacles
    .filter(o => zoom >= o.minZoom)
    .map(o => {
      const pt = _latLngToPixel(o.lat, o.lng, zoom);
      return {
        ownerId:  o.ownerId,
        isDetail: o.isDetail,
        left:     pt.x - MARKER_HITBOX_HALF_PX,
        right:    pt.x + MARKER_HITBOX_HALF_PX,
        top:      pt.y - MARKER_HITBOX_HALF_PX,
        bottom:   pt.y + MARKER_HITBOX_HALF_PX
      };
    });

  const placedBoxes = [];
  const placements  = ['top', 'bottom', 'right', 'left'];

  for (const entry of eligible) {
    const pt   = _latLngToPixel(entry.lat, entry.lng, zoom);
    const dims = _estimateLabelDimensions(entry.text, entry.isApprox, entry.isDetail, zoom);

    let chosenPos = null;
    let chosenBox = null;

    for (const pos of placements) {
      const box = _candidatePlacementBox(pt.x, pt.y, dims.width, dims.height, pos);

      const collidesLabel = placedBoxes.some(b => _rectsOverlap(box, b, LABEL_COLLISION_MARGIN_PX));
      if (collidesLabel) continue;

      const collidesMarker = activeObstacles.some(obs => {
        if (obs.ownerId === entry.id) return false;
        if (!entry.isDetail && obs.isDetail) return false;
        if (entry.memberIds && entry.memberIds.has(obs.ownerId)) return false;
        return _rectsOverlap(box, obs, 2);
      });
      if (collidesMarker) continue;

      chosenPos = pos;
      chosenBox = box;
      break;
    }

    if (chosenPos) {
      placedBoxes.push(chosenBox);
      if (entry.currentPos !== chosenPos && typeof entry.marker.setIcon === 'function') {
        entry.marker.setIcon(_buildLabelIcon(entry.text, entry.isApprox, entry.isDetail, chosenPos));
        entry.currentPos = chosenPos;
      }
      if (!_labelsGroup.hasLayer(entry.marker)) {
        _labelsGroup.addLayer(entry.marker);
      }
    } else if (_labelsGroup.hasLayer(entry.marker)) {
      _labelsGroup.removeLayer(entry.marker);
    }
  }
}

function _latLngToPixel(lat, lng, zoom) {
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

function _estimateLabelDimensions(text, isApprox, isDetail, zoom) {
  const charPx = zoom < ZOOM_SHOW_SECONDARY_LABELS ? 5.8 : (isDetail ? 6.0 : 6.4);
  const extra  = isApprox ? 12 : 0;
  const width  = Math.max(46, Math.round(text.length * charPx + 18 + extra));
  const height = zoom < ZOOM_SHOW_SECONDARY_LABELS ? 20 : 22;
  return { width, height };
}

function _candidatePlacementBox(px, py, width, height, pos) {
  const gap = 22;
  switch (pos) {
    case 'bottom':
      return { left: px - width / 2, right: px + width / 2, top: py + gap, bottom: py + gap + height };
    case 'right':
      return { left: px + gap, right: px + gap + width, top: py - height / 2, bottom: py + height / 2 };
    case 'left':
      return { left: px - gap - width, right: px - gap, top: py - height / 2, bottom: py + height / 2 };
    case 'top':
    default:
      return { left: px - width / 2, right: px + width / 2, top: py - gap - height, bottom: py - gap };
  }
}

function _rectsOverlap(a, b, pad = 0) {
  return !(
    a.right  + pad <= b.left  ||
    a.left   - pad >= b.right ||
    a.bottom + pad <= b.top   ||
    a.top    - pad >= b.bottom
  );
}

function _getBuildingLabelAnchor(bldg, locationMap) {
  if (Array.isArray(bldg.polygon) && bldg.polygon.length >= 3) {
    return _centroid(bldg.polygon);
  }
  if (bldg.zoneType === 'cluster') {
    const pts = _collectUniquePoints(bldg.memberIds, locationMap);
    if (pts.length > 0) return _centroid(pts);
  }
  const hub = bldg.hubId ? locationMap.get(bldg.hubId) : null;
  return hub?.coordinates ? [hub.coordinates.lat, hub.coordinates.lng] : null;
}

/* ============================================================
   PRIVATE HELPERS — GEOMETRY (CONVEX HULL & CENTROID)
   ============================================================ */

function _collectUniquePoints(memberIds, locationMap) {
  const seen = new Set();
  const pts  = [];
  for (const id of memberIds) {
    const loc = locationMap.get(id);
    if (!loc?.coordinates) continue;
    const key = `${loc.coordinates.lat.toFixed(6)},${loc.coordinates.lng.toFixed(6)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pts.push([loc.coordinates.lat, loc.coordinates.lng]);
  }
  return pts;
}

function _centroid(pts) {
  let sumLat = 0;
  let sumLng = 0;
  for (const [lat, lng] of pts) {
    sumLat += lat;
    sumLng += lng;
  }
  return [sumLat / pts.length, sumLng / pts.length];
}

/**
 * _computeBufferedHull(pts, bufferMetres)
 * Computes a 2D convex hull using Andrew's monotone chain on lat/lng points
 * and pushes each vertex slightly outward from the centroid so cluster points
 * do not sit directly on the dashed border. Returns null if < 3 non-collinear pts.
 */
function _computeBufferedHull(pts, bufferMetres) {
  if (!Array.isArray(pts) || pts.length < 3) return null;

  // Andrew's monotone chain (treat x = lng, y = lat)
  const sorted = pts
    .slice()
    .sort((a, b) => (a[1] !== b[1] ? a[1] - b[1] : a[0] - b[0]));

  const cross = (o, a, b) =>
    (a[1] - o[1]) * (b[0] - o[0]) - (a[0] - o[0]) * (b[1] - o[1]);

  const lower = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);
  if (hull.length < 3) return null;

  // Buffer outward from centroid in approximate metres-to-degrees
  const center = _centroid(hull);
  const cosLat = Math.cos((center[0] * Math.PI) / 180) || 1;
  const degPerMetreLat = 1 / 111320;
  const degPerMetreLng = 1 / (111320 * cosLat);

  return hull.map(([lat, lng]) => {
    const dLatM = (lat - center[0]) / degPerMetreLat;
    const dLngM = (lng - center[1]) / degPerMetreLng;
    const distM = Math.hypot(dLatM, dLngM) || 1;
    const scale = (distM + bufferMetres) / distM;
    return [
      center[0] + (lat - center[0]) * scale,
      center[1] + (lng - center[1]) * scale
    ];
  });
}

function _escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/'/g,  '&#39;');
}
