/**
 * navigation.js — Dijkstra shortest-path engine and walking-time estimator
 * Campus Navigation System
 * GSSS Institute of Engineering and Technology for Women, Mysuru
 *
 * Responsibility:
 *   Implements Dijkstra's algorithm to find the shortest walking path
 *   between two campus locations using the weighted adjacency graph
 *   built by data.js from the verified edges in campus-data.json.
 *
 * IMPORTANT CONSTRAINT:
 *   This module ONLY computes paths over edges that are explicitly
 *   defined in campus-data.json with verified, real distance weights.
 *   It NEVER fabricates connections or displays unverified routes.
 *   If no path exists in the graph, null is returned — not a guess.
 *
 * Walking speed: 60 metres per minute (≈ 3.6 km/h)
 *   Formula: Math.ceil(distanceMetres / 60)
 *   Displayed as: "approx. X min walk"
 *
 * Exported functions:
 *   buildGraph(edges)
 *     — builds an adjacency graph from a validated edges array
 *     — identical in logic to data.js's internal builder, exposed here
 *       so navigation.js can be tested independently
 *
 *   dijkstra(graph, startId, endId)
 *     — returns { path: [id, ...], totalDistance: number }
 *        or null if the destination is unreachable
 *
 *   getWalkingTime(distanceMetres)
 *     — returns the estimated walking time in whole minutes
 */

/* ============================================================
   WALKING SPEED CONSTANT
   ============================================================ */

/** Default walking speed in metres per minute (≈ 3.6 km/h). */
const WALKING_SPEED_MPM = 60;

/* ============================================================
   PUBLIC API
   ============================================================ */

/**
 * buildGraph(edges)
 *
 * Converts a validated edges array into a weighted adjacency graph.
 * All edges are bidirectional unless edge.directed === true.
 *
 * Graph shape:
 *   {
 *     "location-a": { "location-b": 120, "location-c": 85 },
 *     "location-b": { "location-a": 120 },
 *     ...
 *   }
 *
 * This function is exposed so navigation.js can be tested without
 * depending on data.js's internal graph (useful in test scripts).
 * In production, app.js uses getGraph() from data.js directly.
 *
 * @param {Array<Object>} edges — validated edge objects
 * @returns {Object} adjacency graph
 */
export function buildGraph(edges) {
  const graph = {};

  if (!Array.isArray(edges)) return graph;

  for (const edge of edges) {
    const { from, to, distanceMetres, directed } = edge;

    if (typeof from !== 'string' || typeof to !== 'string' ||
        typeof distanceMetres !== 'number' || distanceMetres <= 0) {
      continue;   // Skip malformed edges silently
    }

    if (!graph[from]) graph[from] = {};
    if (!graph[to])   graph[to]   = {};

    // Keep the shorter distance if a duplicate edge exists
    if (graph[from][to] === undefined || distanceMetres < graph[from][to]) {
      graph[from][to] = distanceMetres;
    }

    if (!directed) {
      if (graph[to][from] === undefined || distanceMetres < graph[to][from]) {
        graph[to][from] = distanceMetres;
      }
    }
  }

  return graph;
}

/**
 * dijkstra(graph, startId, endId)
 *
 * Finds the shortest path between startId and endId in the weighted
 * adjacency graph using Dijkstra's algorithm.
 *
 * Implementation uses a simple linear scan of unvisited nodes (suitable
 * for the small campus graphs expected here — tens of nodes at most).
 * For larger graphs a priority queue would be more efficient, but
 * correctness is unaffected.
 *
 * Returns:
 *   { path: [id, ...], totalDistance: number }  — when a path exists
 *   null                                         — when unreachable
 *
 * Edge cases handled:
 *   - startId === endId → returns { path: [startId], totalDistance: 0 }
 *   - startId or endId not in graph → returns null
 *   - Graph is empty → returns null
 *   - No path connecting start to end → returns null
 *
 * @param {Object} graph    — adjacency graph from buildGraph() or getGraph()
 * @param {string} startId  — id of the starting location
 * @param {string} endId    — id of the destination location
 * @returns {{ path: string[], totalDistance: number } | null}
 */
export function dijkstra(graph, startId, endId) {
  // ── Guard: empty or invalid inputs ──────────────────────────────────────────
  if (!graph || typeof graph !== 'object' ||
      typeof startId !== 'string' || typeof endId !== 'string' ||
      startId.trim() === '' || endId.trim() === '') {
    return null;
  }

  const nodeCount = Object.keys(graph).length;
  if (nodeCount === 0) return null;

  // ── Guard: nodes must exist in the graph ────────────────────────────────────
  if (!(startId in graph) || !(endId in graph)) return null;

  // ── Trivial case: same origin and destination ────────────────────────────────
  if (startId === endId) {
    return { path: [startId], totalDistance: 0 };
  }

  // ── Initialise Dijkstra data structures ─────────────────────────────────────

  /**
   * dist: best known distance from startId to each node.
   * Initialised to Infinity for all nodes except the start.
   */
  const dist = {};

  /**
   * prev: for each node, the id of the node that precedes it
   * on the best-known path from startId. Used to reconstruct the route.
   */
  const prev = {};

  /**
   * unvisited: set of node ids not yet finalised.
   */
  const unvisited = new Set(Object.keys(graph));

  // Set initial distances
  for (const node of unvisited) {
    dist[node] = Infinity;
    prev[node] = null;
  }
  dist[startId] = 0;

  // ── Main loop ────────────────────────────────────────────────────────────────
  while (unvisited.size > 0) {
    // Pick the unvisited node with the smallest known distance
    // (linear scan — correct and simple for small graphs)
    let current = null;
    let currentDist = Infinity;
    for (const node of unvisited) {
      if (dist[node] < currentDist) {
        currentDist = dist[node];
        current = node;
      }
    }

    // If the smallest distance is still Infinity, the remaining nodes are
    // unreachable from the start — no path exists.
    if (current === null || dist[current] === Infinity) break;

    // If we just finalised the destination, we're done.
    if (current === endId) break;

    // Remove from unvisited
    unvisited.delete(current);

    // Relax edges from current to its neighbours
    const neighbours = graph[current] ?? {};
    for (const [neighbour, weight] of Object.entries(neighbours)) {
      if (!unvisited.has(neighbour)) continue;   // Already finalised

      const candidate = dist[current] + weight;
      if (candidate < dist[neighbour]) {
        dist[neighbour] = candidate;
        prev[neighbour] = current;
      }
    }
  }

  // ── Check if destination was reached ────────────────────────────────────────
  if (dist[endId] === Infinity) return null;

  // ── Reconstruct path by walking prev[] backwards ────────────────────────────
  const path = [];
  let step = endId;
  while (step !== null) {
    path.unshift(step);
    step = prev[step];
  }

  // Sanity check: path must start at startId
  if (path[0] !== startId) return null;

  return {
    path,
    totalDistance: dist[endId]
  };
}

/**
 * getWalkingTime(distanceMetres)
 *
 * Estimates the walking time in whole minutes using the default speed
 * of 60 m/min (≈ 3.6 km/h). Always rounds up to avoid under-estimating.
 *
 * @param {number} distanceMetres — total path distance in metres
 * @returns {number} estimated minutes (integer, minimum 1)
 */
export function getWalkingTime(distanceMetres) {
  if (typeof distanceMetres !== 'number' || distanceMetres <= 0) return 0;
  return Math.ceil(distanceMetres / WALKING_SPEED_MPM);
}
