/**
 * data.js — Campus data loader, schema validator, graph builder
 * Campus Navigation System
 * GSSS Institute of Engineering and Technology for Women, Mysuru
 *
 * Responsibility:
 *   Fetches campus-data.json via the Fetch API (requires a local HTTP server
 *   such as VS Code Live Server — file:// URLs will not work).
 *   Validates the shape of every location and edge against the documented
 *   schema rules (campus-data.schema.json).
 *   Builds a weighted adjacency graph from the verified edges array for use
 *   by navigation.js (Dijkstra engine).
 *   Exposes a clean, read-only API consumed by all other modules.
 *
 * Exported functions:
 *   loadCampusData()                    — fetches, validates, builds the graph
 *   loadCampusBuildings()               — fetches, validates campus-buildings.json
 *   getLocations()                      — returns all locations (including junctions)
 *   getDestinationLocations()           — returns non-junction locations for UI lists/QR
 *   getEdges()                          — returns the full edges array
 *   getLocationById(id)                 — returns a single location by id
 *   getLocationsByCategory(category)    — returns locations for one category
 *   getGraph()                          — returns the adjacency graph object
 *   getCampusBuildings()                — returns validated building overlay entries
 *   getBuildingById(id)                 — returns a single building by building id
 *   getBuildingByLocationId(id)         — returns the building owning a location id
 *   isIndoorEdge(fromId, toId)          — true if edge connects points inside same complex
 *   validateGraphConnectivity()         — checks graph reachability and data integrity
 *
 * Exported constants:
 *   DATA_READY                          — boolean; true once data loaded
 *   VALID_CATEGORIES                    — frozen array of accepted category strings
 *
 * Usage (from app.js or any module):
 *   import { loadCampusData, getLocations, DATA_READY } from './data.js';
 *   await loadCampusData();
 *   if (DATA_READY) { ... }
 */

/* ============================================================
   CONSTANTS
   ============================================================ */

/**
 * Canonical path to the campus data file, relative to index.html.
 * Update this if the file is ever moved.
 */
const DATA_FILE_PATH      = 'data/campus-data.json';
const BUILDINGS_FILE_PATH = 'data/campus-buildings.json';

/**
 * The nine accepted category slug values.
 * Any location whose category is not in this list will fail validation.
 * Frozen so no module can accidentally modify it.
 */
export const VALID_CATEGORIES = Object.freeze([
  'academic',
  'administrative',
  'library',
  'laboratories',
  'food-refreshments',
  'sports-recreation',
  'hostel',
  'amenities',
  'entrance-parking'
]);

/** Prefix for all console messages from this module. */
const LOG_PREFIX = '[CampusNav]';

/* ============================================================
   PRIVATE STATE
   These variables are module-scoped — only the exported
   getter functions can read them from outside this file.
   ============================================================ */

/** All valid, parsed locations from campus-data.json. */
let _locations = [];

/** All valid, parsed edges from campus-data.json. */
let _edges = [];

/**
 * Weighted adjacency graph built from _edges.
 * Shape: { [locationId]: { [neighbourId]: distanceMetres, ... }, ... }
 * Used directly by navigation.js's Dijkstra implementation.
 */
let _graph = {};

/** Validated building/zone definitions from campus-buildings.json. */
let _buildings = [];

/** Lookup map from any location id → owning building definition. */
let _locationToBuilding = new Map();

/**
 * True once loadCampusData() has completed successfully (even if the
 * data arrays are empty — empty-but-valid is a normal startup state).
 */
export let DATA_READY = false;

/* ============================================================
   PUBLIC API — LOADER
   ============================================================ */

/**
 * loadCampusData()
 *
 * Fetches campus-data.json, validates every location and edge,
 * builds the adjacency graph, and sets DATA_READY to true.
 *
 * Must be awaited before calling any getter function.
 * Safe to call multiple times — subsequent calls re-fetch and re-validate.
 *
 * @returns {Promise<void>}
 * @throws  Never throws to callers — all errors are caught and logged.
 */
export async function loadCampusData() {
  // Reset state before each load so stale data is never served
  _locations = [];
  _edges = [];
  _graph = {};
  DATA_READY = false;

  let raw;

  // --- Fetch the JSON file ---
  try {
    const response = await fetch(DATA_FILE_PATH);

    if (!response.ok) {
      console.error(
        `${LOG_PREFIX} Failed to fetch campus-data.json — ` +
        `HTTP ${response.status} ${response.statusText}. ` +
        `Make sure the application is served via VS Code Live Server, ` +
        `not opened as a file:// URL.`
      );
      DATA_READY = true; // Mark ready so the app renders its empty state
      return;
    }

    raw = await response.json();
  } catch (err) {
    console.error(
      `${LOG_PREFIX} Could not load or parse campus-data.json — ${err.message}. ` +
      `Check that data/campus-data.json exists and contains valid JSON.`
    );
    DATA_READY = true;
    return;
  }

  // --- Validate top-level structure ---
  if (!_isValidTopLevel(raw)) {
    // _isValidTopLevel logs its own detailed error
    DATA_READY = true;
    return;
  }

  // --- Validate and collect locations (rejecting duplicate ids) ---
  const validatedLocations = [];
  const seenIds = new Set();
  for (const loc of raw.locations) {
    if (!_validateLocation(loc)) {
      // Invalid locations are skipped and already logged by _validateLocation
      continue;
    }
    if (seenIds.has(loc.id)) {
      console.warn(
        `${LOG_PREFIX} Duplicate location id "${loc.id}" found in campus-data.json — skipping duplicate.`
      );
      continue;
    }
    seenIds.add(loc.id);
    validatedLocations.push(loc);
  }
  _locations = validatedLocations;

  // --- Validate and collect edges ---
  const locationIds = new Set(_locations.map(l => l.id));
  const validatedEdges = [];
  for (const edge of raw.edges) {
    if (_validateEdge(edge, locationIds)) {
      validatedEdges.push(edge);
    }
    // Invalid edges are skipped and already logged by _validateEdge
  }
  _edges = validatedEdges;

  // --- Build the adjacency graph ---
  _graph = _buildGraph(_edges);

  // --- Emit state summary to the console ---
  if (_locations.length === 0 && _edges.length === 0) {
    console.warn(
      `${LOG_PREFIX} No campus data configured. ` +
      `The map and navigation features are ready but will not display any ` +
      `locations until real, verified building data is added to ` +
      `data/campus-data.json. See README.md and ` +
      `data/campus-data.schema.json for instructions.`
    );
  } else {
    console.info(
      `${LOG_PREFIX} Campus data loaded — ` +
      `${_locations.length} location(s), ${_edges.length} edge(s).`
    );
    if (_edges.length > 0) {
      const connectivity = validateGraphConnectivity();
      if (connectivity.unreachableDestinations.length > 0) {
        console.warn(
          `${LOG_PREFIX} Graph connectivity warning — ` +
          `${connectivity.unreachableDestinations.length} unreachable destination(s): ` +
          `${connectivity.unreachableDestinations.join(', ')}.`
        );
      }
    }
  }

  DATA_READY = true;
}

/**
 * loadCampusBuildings()
 *
 * Fetches and validates campus-buildings.json (building groupings, entrances,
 * and optional surveyed polygons). Non-fatal if missing or empty.
 *
 * @returns {Promise<Array<Object>>}
 */
export async function loadCampusBuildings() {
  _buildings = [];
  _locationToBuilding = new Map();

  let raw;
  try {
    const response = await fetch(BUILDINGS_FILE_PATH);
    if (!response.ok) {
      console.warn(
        `${LOG_PREFIX} Optional campus-buildings.json not loaded (HTTP ${response.status}).`
      );
      return [];
    }
    raw = await response.json();
  } catch (err) {
    console.warn(`${LOG_PREFIX} Could not load campus-buildings.json — ${err.message}.`);
    return [];
  }

  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.buildings)) {
    console.warn(`${LOG_PREFIX} campus-buildings.json is missing a valid "buildings" array.`);
    return [];
  }

  const knownLocationIds = new Set(_locations.map(l => l.id));
  const seenBuildingIds  = new Set();
  const validated        = [];

  for (const bldg of raw.buildings) {
    const clean = _validateBuilding(bldg, knownLocationIds);
    if (!clean) continue;

    if (seenBuildingIds.has(clean.id)) {
      console.warn(`${LOG_PREFIX} Duplicate building id "${clean.id}" in campus-buildings.json — skipping.`);
      continue;
    }
    seenBuildingIds.add(clean.id);
    validated.push(clean);
  }

  _buildings = validated;

  // Index hubId and memberIds first (primary ownership), then entranceIds if unassigned
  for (const bldg of _buildings) {
    if (bldg.hubId && !_locationToBuilding.has(bldg.hubId)) {
      _locationToBuilding.set(bldg.hubId, bldg);
    }
    for (const memberId of bldg.memberIds) {
      if (!_locationToBuilding.has(memberId)) {
        _locationToBuilding.set(memberId, bldg);
      }
    }
  }
  for (const bldg of _buildings) {
    for (const entId of bldg.entranceIds) {
      if (!_locationToBuilding.has(entId)) {
        _locationToBuilding.set(entId, bldg);
      }
    }
  }

  console.info(`${LOG_PREFIX} Campus buildings loaded — ${_buildings.length} building zone(s).`);
  return getCampusBuildings();
}

/* ============================================================
   PUBLIC API — GETTERS
   Each getter returns a copy (via slice/spread) so callers
   cannot accidentally mutate the module's internal state.
   ============================================================ */

/**
 * getLocations()
 * Returns all validated campus locations.
 * @returns {Array<Object>}
 */
export function getLocations() {
  return _locations.slice();
}

/**
 * getDestinationLocations()
 * Returns all validated campus destinations, excluding internal walkway
 * junctions (isJunction === true). Used by search, dropdowns, markers and QR cards.
 * @returns {Array<Object>}
 */
export function getDestinationLocations() {
  return _locations.filter(loc => !loc.isJunction);
}

/**
 * validateGraphConnectivity()
 * Checks reachability across all non-junction destinations from the main
 * campus graph component (anchored at 'college-entrance' if present).
 *
 * @returns {{ totalNodes: number, totalDestinations: number, reachableCount: number, unreachableDestinations: string[] }}
 */
export function validateGraphConnectivity() {
  const destinations = getDestinationLocations();
  if (destinations.length === 0 || Object.keys(_graph).length === 0) {
    return {
      totalNodes: _locations.length,
      totalDestinations: destinations.length,
      reachableCount: 0,
      unreachableDestinations: destinations.map(d => d.id)
    };
  }

  const startId = _graph['college-entrance']
    ? 'college-entrance'
    : Object.keys(_graph)[0];

  const visited = new Set([startId]);
  const queue = [startId];

  while (queue.length > 0) {
    const current = queue.shift();
    const neighbours = _graph[current] ?? {};
    for (const nextId of Object.keys(neighbours)) {
      if (!visited.has(nextId)) {
        visited.add(nextId);
        queue.push(nextId);
      }
    }
  }

  const unreachableDestinations = destinations
    .filter(d => !visited.has(d.id))
    .map(d => d.id);

  return {
    totalNodes: _locations.length,
    totalDestinations: destinations.length,
    reachableCount: destinations.length - unreachableDestinations.length,
    unreachableDestinations
  };
}

/**
 * getEdges()
 * Returns all validated walking-path edges.
 * @returns {Array<Object>}
 */
export function getEdges() {
  return _edges.slice();
}

/**
 * getLocationById(id)
 * Finds and returns a single location by its unique id string.
 * Returns null if no location with that id exists.
 *
 * @param {string} id
 * @returns {Object|null}
 */
export function getLocationById(id) {
  if (typeof id !== 'string' || id.trim() === '') {
    return null;
  }
  return _locations.find(loc => loc.id === id) ?? null;
}

/**
 * getLocationsByCategory(category)
 * Returns all locations that belong to the given category slug.
 * Returns an empty array if the category has no locations or is invalid.
 *
 * @param {string} category — must be one of VALID_CATEGORIES
 * @returns {Array<Object>}
 */
export function getLocationsByCategory(category) {
  if (!VALID_CATEGORIES.includes(category)) {
    console.warn(
      `${LOG_PREFIX} getLocationsByCategory() called with unknown category ` +
      `"${category}". Valid values: ${VALID_CATEGORIES.join(', ')}.`
    );
    return [];
  }
  return _locations.filter(loc => loc.category === category);
}

/**
 * getGraph()
 * Returns the weighted adjacency graph derived from verified edges.
 * Shape: { [locationId]: { [neighbourId]: distanceMetres } }
 * Used by navigation.js as the input to Dijkstra's algorithm.
 *
 * @returns {Object}
 */
export function getGraph() {
  // Return a shallow copy of the outer object; inner objects share references
  // but Dijkstra only reads them, so this is safe.
  return Object.assign({}, _graph);
}

/**
 * getCampusBuildings()
 * Returns a shallow copy of the validated building overlay definitions.
 * @returns {Array<Object>}
 */
export function getCampusBuildings() {
  return _buildings.map(b => ({
    ...b,
    entranceIds: b.entranceIds.slice(),
    memberIds:   b.memberIds.slice(),
    polygon:     Array.isArray(b.polygon) ? b.polygon.map(pt => pt.slice()) : null
  }));
}

/**
 * getBuildingById(id)
 * Finds and returns a single building entry by its unique building id, or null.
 *
 * @param {string} id
 * @returns {Object|null}
 */
export function getBuildingById(id) {
  if (typeof id !== 'string' || id.trim() === '') return null;
  const b = _buildings.find(item => item.id === id);
  if (!b) return null;
  return {
    ...b,
    entranceIds: b.entranceIds.slice(),
    memberIds:   b.memberIds.slice(),
    polygon:     Array.isArray(b.polygon) ? b.polygon.map(pt => pt.slice()) : null
  };
}

/**
 * getBuildingByLocationId(id)
 * Returns the building object that owns the given location id, or null.
 *
 * @param {string} id
 * @returns {Object|null}
 */
export function getBuildingByLocationId(id) {
  if (typeof id !== 'string' || id.trim() === '') return null;
  return _locationToBuilding.get(id) ?? null;
}

/**
 * isIndoorEdge(fromId, toId)
 * Returns true when an edge connects two non-junction locations within the
 * same building or shared indoor complex (e.g. A Block & Library).
 *
 * @param {string} fromId
 * @param {string} toId
 * @returns {boolean}
 */
export function isIndoorEdge(fromId, toId) {
  const fromLoc = getLocationById(fromId);
  const toLoc   = getLocationById(toId);
  if (fromLoc?.isJunction || toLoc?.isJunction) return false;

  const fromBldg = getBuildingByLocationId(fromId);
  const toBldg   = getBuildingByLocationId(toId);
  if (!fromBldg || !toBldg) return false;

  if (fromBldg.id === toBldg.id) return true;
  return Boolean(fromBldg.indoorZone && fromBldg.indoorZone === toBldg.indoorZone);
}

/* ============================================================
   PRIVATE HELPERS — VALIDATION
   ============================================================ */

/**
 * _isValidTopLevel(data)
 * Checks that the parsed JSON has the two required top-level arrays.
 *
 * @param {any} data
 * @returns {boolean}
 */
function _isValidTopLevel(data) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    console.error(
      `${LOG_PREFIX} campus-data.json must be a JSON object at the top level, ` +
      `not an array or primitive value.`
    );
    return false;
  }

  if (!Array.isArray(data.locations)) {
    console.error(
      `${LOG_PREFIX} campus-data.json is missing the "locations" array. ` +
      `Add "locations": [] if you have no buildings yet.`
    );
    return false;
  }

  if (!Array.isArray(data.edges)) {
    console.error(
      `${LOG_PREFIX} campus-data.json is missing the "edges" array. ` +
      `Add "edges": [] if you have no walking paths yet.`
    );
    return false;
  }

  return true;
}

/**
 * _validateLocation(loc)
 * Validates a single location object against the schema rules.
 * Logs a descriptive warning for each broken rule and returns false
 * so the caller can skip the invalid entry.
 *
 * Required fields: id, name, category, coordinates.lat, coordinates.lng
 *
 * @param {any} loc
 * @returns {boolean}
 */
function _validateLocation(loc) {
  // Must be a plain object
  if (loc === null || typeof loc !== 'object' || Array.isArray(loc)) {
    console.warn(`${LOG_PREFIX} Skipping a location entry — it is not an object:`, loc);
    return false;
  }

  let valid = true;

  // --- id ---
  if (typeof loc.id !== 'string' || loc.id.trim() === '') {
    console.warn(
      `${LOG_PREFIX} Location is missing a valid "id" string. ` +
      `Every location must have a unique, lowercase hyphenated id (e.g. "main-block").`,
      loc
    );
    valid = false;
  } else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(loc.id)) {
    console.warn(
      `${LOG_PREFIX} Location id "${loc.id}" is not in the correct format. ` +
      `Use lowercase letters, numbers and hyphens only (e.g. "main-block", "lab-1").`
    );
    valid = false;
  }

  // --- name ---
  if (typeof loc.name !== 'string' || loc.name.trim() === '') {
    console.warn(
      `${LOG_PREFIX} Location "${loc.id ?? '(unknown)'}" is missing a valid "name" string.`
    );
    valid = false;
  }

  // --- category ---
  if (!VALID_CATEGORIES.includes(loc.category)) {
    console.warn(
      `${LOG_PREFIX} Location "${loc.id ?? '(unknown)'}" has an invalid category ` +
      `"${loc.category}". ` +
      `Valid categories: ${VALID_CATEGORIES.join(', ')}.`
    );
    valid = false;
  }

  // --- coordinates ---
  if (loc.coordinates === null || typeof loc.coordinates !== 'object' || Array.isArray(loc.coordinates)) {
    console.warn(
      `${LOG_PREFIX} Location "${loc.id ?? '(unknown)'}" is missing the "coordinates" object ` +
      `with "lat" and "lng" fields.`
    );
    valid = false;
  } else {
    if (typeof loc.coordinates.lat !== 'number' || !Number.isFinite(loc.coordinates.lat) ||
        loc.coordinates.lat < -90 || loc.coordinates.lat > 90) {
      console.warn(
        `${LOG_PREFIX} Location "${loc.id ?? '(unknown)'}" has an invalid "coordinates.lat" ` +
        `(${loc.coordinates.lat}). Must be a finite number between -90 and 90.`
      );
      valid = false;
    }
    if (typeof loc.coordinates.lng !== 'number' || !Number.isFinite(loc.coordinates.lng) ||
        loc.coordinates.lng < -180 || loc.coordinates.lng > 180) {
      console.warn(
        `${LOG_PREFIX} Location "${loc.id ?? '(unknown)'}" has an invalid "coordinates.lng" ` +
        `(${loc.coordinates.lng}). Must be a finite number between -180 and 180.`
      );
      valid = false;
    }
  }

  // --- Optional fields — warn if present but wrong type ---

  if ('shortName' in loc && typeof loc.shortName !== 'string') {
    console.warn(
      `${LOG_PREFIX} Location "${loc.id}" — "shortName" must be a string if provided.`
    );
  }

  if ('description' in loc && typeof loc.description !== 'string') {
    console.warn(
      `${LOG_PREFIX} Location "${loc.id}" — "description" must be a string if provided.`
    );
  }

  if ('imagePath' in loc && typeof loc.imagePath !== 'string') {
    console.warn(
      `${LOG_PREFIX} Location "${loc.id}" — "imagePath" must be a string if provided.`
    );
  }

  if ('floor' in loc && (!Number.isInteger(loc.floor) || loc.floor < 1)) {
    console.warn(
      `${LOG_PREFIX} Location "${loc.id}" — "floor" must be a positive integer if provided.`
    );
  }

  if ('accessible' in loc && typeof loc.accessible !== 'boolean') {
    console.warn(
      `${LOG_PREFIX} Location "${loc.id}" — "accessible" must be true or false if provided.`
    );
  }

  if ('isJunction' in loc && typeof loc.isJunction !== 'boolean') {
    console.warn(
      `${LOG_PREFIX} Location "${loc.id}" — "isJunction" must be true or false if provided.`
    );
  }

  return valid;
}

/**
 * _validateEdge(edge, locationIds)
 * Validates a single edge object against the schema rules.
 * Also cross-checks that both endpoint ids exist in the locations set.
 *
 * Required fields: from, to, distanceMetres
 *
 * @param {any}       edge
 * @param {Set<string>} locationIds — set of valid location ids for cross-check
 * @returns {boolean}
 */
function _validateEdge(edge, locationIds) {
  if (edge === null || typeof edge !== 'object' || Array.isArray(edge)) {
    console.warn(`${LOG_PREFIX} Skipping an edge entry — it is not an object:`, edge);
    return false;
  }

  let valid = true;

  // --- from ---
  if (typeof edge.from !== 'string' || edge.from.trim() === '') {
    console.warn(
      `${LOG_PREFIX} An edge is missing a valid "from" location id.`,
      edge
    );
    valid = false;
  } else if (!locationIds.has(edge.from)) {
    console.warn(
      `${LOG_PREFIX} Edge "from" id "${edge.from}" does not match any location id. ` +
      `Add the location to the locations array first, or correct the id.`
    );
    valid = false;
  }

  // --- to ---
  if (typeof edge.to !== 'string' || edge.to.trim() === '') {
    console.warn(
      `${LOG_PREFIX} An edge is missing a valid "to" location id.`,
      edge
    );
    valid = false;
  } else if (!locationIds.has(edge.to)) {
    console.warn(
      `${LOG_PREFIX} Edge "to" id "${edge.to}" does not match any location id. ` +
      `Add the location to the locations array first, or correct the id.`
    );
    valid = false;
  }

  // --- Self-loop guard ---
  if (typeof edge.from === 'string' && typeof edge.to === 'string' &&
      edge.from === edge.to) {
    console.warn(
      `${LOG_PREFIX} Edge has the same "from" and "to" id ("${edge.from}"). ` +
      `A walking path cannot connect a location to itself.`
    );
    valid = false;
  }

  // --- distanceMetres ---
  if (typeof edge.distanceMetres !== 'number' || edge.distanceMetres <= 0 ||
      !isFinite(edge.distanceMetres)) {
    console.warn(
      `${LOG_PREFIX} Edge from "${edge.from ?? '?'}" to "${edge.to ?? '?'}" ` +
      `has an invalid "distanceMetres" value (${edge.distanceMetres}). ` +
      `Must be a positive finite number representing a physically verified distance.`
    );
    valid = false;
  }

  if ('estimated' in edge && typeof edge.estimated !== 'boolean') {
    console.warn(
      `${LOG_PREFIX} Edge from "${edge.from ?? '?'}" to "${edge.to ?? '?'}" — "estimated" must be boolean if provided.`
    );
  }

  return valid;
}

/**
 * _validateBuilding(bldg, knownLocationIds)
 * Validates one building entry from campus-buildings.json and strips unknown
 * location IDs while preserving backward-compatible empty-data loading.
 *
 * @param {any}         bldg
 * @param {Set<string>} knownLocationIds
 * @returns {Object|null}
 */
function _validateBuilding(bldg, knownLocationIds) {
  if (!bldg || typeof bldg !== 'object' || Array.isArray(bldg)) {
    console.warn(`${LOG_PREFIX} Skipping non-object building entry:`, bldg);
    return null;
  }

  if (typeof bldg.id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(bldg.id)) {
    console.warn(`${LOG_PREFIX} Skipping building with invalid id "${bldg.id}".`);
    return null;
  }

  if (typeof bldg.name !== 'string' || bldg.name.trim() === '') {
    console.warn(`${LOG_PREFIX} Skipping building "${bldg.id}" — missing name.`);
    return null;
  }

  const category = VALID_CATEGORIES.includes(bldg.category) ? bldg.category : 'academic';
  const checkIds = knownLocationIds.size > 0;

  const filterIds = (arr, fieldName) => {
    if (!Array.isArray(arr)) return [];
    return arr.filter(id => {
      if (typeof id !== 'string' || id.trim() === '') return false;
      if (checkIds && !knownLocationIds.has(id)) {
        console.warn(`${LOG_PREFIX} Building "${bldg.id}" ${fieldName} references unknown location "${id}".`);
        return false;
      }
      return true;
    });
  };

  let hubId = typeof bldg.hubId === 'string' && bldg.hubId.trim() ? bldg.hubId : null;
  if (hubId && checkIds && !knownLocationIds.has(hubId)) {
    console.warn(`${LOG_PREFIX} Building "${bldg.id}" hubId "${hubId}" not found in locations.`);
    hubId = null;
  }

  let polygon = null;
  if (Array.isArray(bldg.polygon)) {
    const validPts = bldg.polygon.filter(pt =>
      Array.isArray(pt) && pt.length >= 2 &&
      typeof pt[0] === 'number' && Number.isFinite(pt[0]) && pt[0] >= -90 && pt[0] <= 90 &&
      typeof pt[1] === 'number' && Number.isFinite(pt[1]) && pt[1] >= -180 && pt[1] <= 180
    );
    if (validPts.length >= 3) {
      polygon = validPts.map(pt => [pt[0], pt[1]]);
    } else {
      console.warn(`${LOG_PREFIX} Building "${bldg.id}" polygon needs at least 3 valid [lat, lng] points.`);
    }
  }

  return {
    id:            bldg.id,
    name:          bldg.name.trim(),
    shortName:     typeof bldg.shortName === 'string' && bldg.shortName.trim() ? bldg.shortName.trim() : bldg.name.trim(),
    category,
    description:   typeof bldg.description === 'string' ? bldg.description.trim() : '',
    accessible:    typeof bldg.accessible === 'boolean' ? bldg.accessible : null,
    imagePath:     typeof bldg.imagePath === 'string' ? bldg.imagePath.trim() : '',
    hubId,
    entranceIds:   filterIds(bldg.entranceIds, 'entranceIds'),
    memberIds:     filterIds(bldg.memberIds, 'memberIds'),
    indoorZone:    typeof bldg.indoorZone === 'string' ? bldg.indoorZone : null,
    polygon,
    isApproximate: polygon ? Boolean(bldg.isApproximate) : true,
    zoneType:      bldg.zoneType === 'cluster' ? 'cluster' : 'point',
    labelPriority: bldg.labelPriority === 'secondary' ? 'secondary' : 'primary',
    note:          typeof bldg.note === 'string' ? bldg.note : ''
  };
}

/* ============================================================
   PRIVATE HELPERS — GRAPH BUILDER
   ============================================================ */

/**
 * _buildGraph(edges)
 * Converts the validated edges array into a weighted adjacency graph.
 * All edges are treated as bidirectional unless edge.directed === true.
 *
 * Graph shape:
 *   {
 *     "main-block": { "library": 120, "admin-office": 85 },
 *     "library":    { "main-block": 120 },
 *     ...
 *   }
 *
 * @param {Array<Object>} edges
 * @returns {Object} adjacency graph
 */
function _buildGraph(edges) {
  const graph = {};

  for (const edge of edges) {
    const { from, to, distanceMetres, directed } = edge;

    // Ensure both nodes have an entry in the graph
    if (!graph[from]) graph[from] = {};
    if (!graph[to])   graph[to]   = {};

    // from → to connection
    // If a duplicate edge exists, keep the shorter distance (defensive)
    if (graph[from][to] === undefined || distanceMetres < graph[from][to]) {
      graph[from][to] = distanceMetres;
    }

    // to → from (bidirectional) unless directed flag is true
    if (!directed) {
      if (graph[to][from] === undefined || distanceMetres < graph[to][from]) {
        graph[to][from] = distanceMetres;
      }
    }
  }

  return graph;
}
