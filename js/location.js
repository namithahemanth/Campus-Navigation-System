/**
 * location.js — Browser Geolocation tracking & campus-node matching
 * Campus Navigation System
 * GSSS Institute of Engineering and Technology for Women, Mysuru
 *
 * Responsibility:
 *   - Requests browser Geolocation ONLY when explicitly triggered by a user click.
 *   - Streams live GPS updates via watchPosition() with explicit stopTracking().
 *   - Maps Geolocation API error codes (denied, unavailable, timeout, unsupported)
 *     into clear, actionable user messages.
 *   - Computes geodesic distance (Haversine) to connect GPS coordinates to the
 *     nearest valid graph node when within campus range, without modifying or
 *     inventing surveyed footpath geometry.
 *   - Throttles live route recalculation so GPS jitter does not flicker the UI.
 *
 * Privacy guarantee:
 *   All GPS coordinates remain strictly in browser memory and are NEVER sent to
 *   or stored on any server.
 */

export const MAX_CAMPUS_SNAP_DISTANCE_METRES = 1000;
export const POOR_ACCURACY_THRESHOLD_METRES  = 35;
export const RECALC_MIN_DISTANCE_METRES      = 8;
export const RECALC_MIN_INTERVAL_MS          = 4000;

const GEOLOCATION_OPTIONS = Object.freeze({
  enableHighAccuracy: true,
  timeout:            12000,
  maximumAge:         5000
});

let _watchId        = null;
let _isTracking     = false;
let _latestPosition = null; // { lat, lng, accuracy, timestamp }

/* ============================================================
   PUBLIC API
   ============================================================ */

/**
 * isGeolocationSupported()
 * Returns true if the browser exposes navigator.geolocation.
 *
 * @returns {boolean}
 */
export function isGeolocationSupported() {
  return typeof navigator !== 'undefined' &&
         navigator !== null &&
         typeof navigator.geolocation === 'object' &&
         navigator.geolocation !== null &&
         typeof navigator.geolocation.getCurrentPosition === 'function';
}

/**
 * getTrackingState()
 * Returns a snapshot of current live-location tracking state.
 */
export function getTrackingState() {
  return {
    supported: isGeolocationSupported(),
    isTracking: _isTracking,
    latestPosition: _latestPosition ? { ..._latestPosition } : null
  };
}

/**
 * startLiveTracking({ onPosition, onError, onStateChange })
 *
 * Explicit user-triggered geolocation flow:
 *   1. Requests an immediate GPS fix via getCurrentPosition().
 *   2. Starts watchPosition() once the fix succeeds so live updates follow the user.
 *   3. Never called automatically on page load.
 *
 * @param {Object} handlers
 * @returns {boolean} false if unsupported; true if request was dispatched
 */
export function startLiveTracking(handlers = {}) {
  const { onPosition, onError, onStateChange } = handlers;

  if (!isGeolocationSupported()) {
    onError?.({
      code: 'UNSUPPORTED',
      message: 'Geolocation is not supported by this browser or device. Choose a starting point manually.',
      canRetry: false
    });
    onStateChange?.('error');
    return false;
  }

  // Clear any prior watch before starting a fresh session
  if (_watchId !== null) {
    _clearWatch();
  }

  _isTracking = true;
  onStateChange?.('requesting');

  const handleSuccess = (pos) => {
    if (!_isTracking) return;
    const coords = _normalizePosition(pos);
    if (!coords) {
      onError?.({
        code: 'INVALID_COORDS',
        message: 'Received invalid GPS coordinates from your device.',
        canRetry: true
      });
      return;
    }

    _latestPosition = coords;
    onStateChange?.('tracking');
    onPosition?.(coords);
  };

  const handleError = (err) => {
    const mapped = mapGeolocationError(err);
    // Stop tracking cleanly if user denied permission or device cannot watch
    if (mapped.code === 'PERMISSION_DENIED' || mapped.code === 'UNSUPPORTED') {
      stopLiveTracking();
    }
    onStateChange?.('error');
    onError?.(mapped);
  };

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      if (!_isTracking) return;
      handleSuccess(pos);

      if (_isTracking && typeof navigator.geolocation.watchPosition === 'function' && _watchId === null) {
        _watchId = navigator.geolocation.watchPosition(
          handleSuccess,
          handleError,
          GEOLOCATION_OPTIONS
        );
      }
    },
    handleError,
    GEOLOCATION_OPTIONS
  );

  return true;
}

/**
 * stopLiveTracking()
 * Stops watchPosition() and clears tracking state cleanly.
 */
export function stopLiveTracking() {
  _clearWatch();
  _isTracking     = false;
  _latestPosition = null;
}

/**
 * mapGeolocationError(err)
 * Translates GeolocationPositionError codes into user-friendly guidance.
 *
 * @param {GeolocationPositionError|Object} err
 * @returns {{ code: string, message: string, canRetry: boolean }}
 */
export function mapGeolocationError(err) {
  const numericCode = err?.code;

  if (numericCode === 1) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'Location permission was denied. Allow location access in your browser settings or pick a campus starting point manually.',
      canRetry: true
    };
  }

  if (numericCode === 2) {
    return {
      code: 'POSITION_UNAVAILABLE',
      message: 'Your current location is unavailable right now (GPS signal weak or disabled). Try moving outdoors or pick a campus starting point.',
      canRetry: true
    };
  }

  if (numericCode === 3) {
    return {
      code: 'TIMEOUT',
      message: 'Location request timed out before a GPS fix was obtained. You can retry or select a starting point manually.',
      canRetry: true
    };
  }

  return {
    code: 'UNKNOWN',
    message: err?.message
      ? `Unable to determine location (${err.message}).`
      : 'Unable to determine your current location right now.',
    canRetry: true
  };
}

/**
 * haversineDistanceMetres(coordA, coordB)
 * Calculates geodesic surface distance in metres between two { lat, lng } points.
 *
 * @param {{ lat: number, lng: number }} coordA
 * @param {{ lat: number, lng: number }} coordB
 * @returns {number}
 */
export function haversineDistanceMetres(coordA, coordB) {
  if (
    !coordA || !coordB ||
    typeof coordA.lat !== 'number' || typeof coordA.lng !== 'number' ||
    typeof coordB.lat !== 'number' || typeof coordB.lng !== 'number'
  ) {
    return Infinity;
  }

  const R    = 6371000; // Earth mean radius in metres
  const toRad = deg => (deg * Math.PI) / 180;
  const dLat = toRad(coordB.lat - coordA.lat);
  const dLng = toRad(coordB.lng - coordA.lng);
  const lat1 = toRad(coordA.lat);
  const lat2 = toRad(coordB.lat);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);

  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * findNearestGraphNode(userCoords, locations, graph, maxDistanceMetres)
 *
 * Finds the nearest connected node in the verified/recorded graph to connect
 * the user's approximate GPS position cleanly without fabricating new paths.
 *
 * If the user is farther than `maxDistanceMetres` from the campus network,
 * returns `{ ok: false, reason: 'out-of-range', ... }` so the UI can warn cleanly.
 *
 * @param {{ lat: number, lng: number }} userCoords
 * @param {Array<Object>} locations
 * @param {Object}        graph
 * @param {number}        [maxDistanceMetres]
 */
export function findNearestGraphNode(
  userCoords,
  locations,
  graph,
  maxDistanceMetres = MAX_CAMPUS_SNAP_DISTANCE_METRES
) {
  if (!userCoords || typeof userCoords.lat !== 'number' || typeof userCoords.lng !== 'number') {
    return { ok: false, reason: 'invalid-coords', nearestNode: null, distanceMetres: Infinity };
  }

  if (!graph || Object.keys(graph).length === 0 || !Array.isArray(locations) || locations.length === 0) {
    return { ok: false, reason: 'no-graph', nearestNode: null, distanceMetres: Infinity };
  }

  let bestNode = null;
  let bestDist = Infinity;

  for (const loc of locations) {
    if (!loc?.id || !loc?.coordinates) continue;
    const neighbors = graph[loc.id];
    if (!neighbors || Object.keys(neighbors).length === 0) continue;

    const dist = haversineDistanceMetres(userCoords, loc.coordinates);
    if (!Number.isFinite(dist)) continue;

    // Tiny outdoor/junction tie-breaker within 1.5 m so outdoor entry points are preferred
    const isNearTie = Math.abs(dist - bestDist) <= 1.5;
    if (dist < bestDist - 1.5 || (isNearTie && _nodePriority(loc) > _nodePriority(bestNode))) {
      bestDist = dist;
      bestNode = loc;
    }
  }

  if (!bestNode) {
    return { ok: false, reason: 'no-graph', nearestNode: null, distanceMetres: Infinity };
  }

  if (bestDist > maxDistanceMetres) {
    return {
      ok: false,
      reason: 'out-of-range',
      nearestNode: bestNode,
      distanceMetres: bestDist
    };
  }

  return {
    ok: true,
    reason: 'matched',
    node: bestNode,
    distanceMetres: bestDist
  };
}

/**
 * shouldRecalculateRoute(lastRoutedCoords, nextCoords, lastRecalcAtMs, options)
 *
 * Prevents excessive route re-renders from small GPS jitter during watchPosition().
 */
export function shouldRecalculateRoute(
  lastRoutedCoords,
  nextCoords,
  lastRecalcAtMs,
  options = {}
) {
  if (!nextCoords) return false;
  if (!lastRoutedCoords || !lastRecalcAtMs) return true;

  const minDistance = options.minDistanceM ?? RECALC_MIN_DISTANCE_METRES;
  const minInterval = options.minIntervalMs ?? RECALC_MIN_INTERVAL_MS;
  const now         = options.nowMs ?? Date.now();

  if (now - lastRecalcAtMs < minInterval) {
    return false;
  }

  const movedMetres = haversineDistanceMetres(lastRoutedCoords, nextCoords);
  return movedMetres >= minDistance;
}

/**
 * isAccuracyPoor(accuracyMetres)
 * Returns true when GPS accuracy is coarser than the indoor/campus reliability threshold.
 */
export function isAccuracyPoor(accuracyMetres) {
  return typeof accuracyMetres === 'number' &&
         Number.isFinite(accuracyMetres) &&
         accuracyMetres > POOR_ACCURACY_THRESHOLD_METRES;
}

/* ============================================================
   PRIVATE HELPERS
   ============================================================ */

function _clearWatch() {
  if (_watchId !== null && isGeolocationSupported() && typeof navigator.geolocation.clearWatch === 'function') {
    try {
      navigator.geolocation.clearWatch(_watchId);
    } catch {
      // Ignore clearWatch errors if browser invalidated watch id
    }
  }
  _watchId = null;
}

function _normalizePosition(pos) {
  const c = pos?.coords;
  if (!c || typeof c.latitude !== 'number' || typeof c.longitude !== 'number') {
    return null;
  }
  if (!Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) {
    return null;
  }
  return {
    lat:       c.latitude,
    lng:       c.longitude,
    accuracy:  typeof c.accuracy === 'number' && Number.isFinite(c.accuracy) ? Math.max(0, c.accuracy) : null,
    timestamp: typeof pos.timestamp === 'number' ? pos.timestamp : Date.now()
  };
}

function _nodePriority(loc) {
  if (!loc) return 0;
  if (loc.isJunction) return 3;
  if (loc.id === 'college-entrance' || String(loc.id).includes('entrance')) return 2;
  if (loc.floor == null) return 1;
  return 0;
}
