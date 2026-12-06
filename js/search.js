/**
 * search.js — Search index and category filter logic
 * Campus Navigation System
 * GSSS Institute of Engineering and Technology for Women, Mysuru
 *
 * Responsibility:
 *   Builds a lightweight search index from the locations array.
 *   Filters locations by text query and/or active category chips.
 *   Has NO DOM dependencies — it only processes data and returns arrays.
 *   The app.js wiring layer is responsible for calling these functions
 *   and passing results to the sidebar renderer.
 *
 * Exported functions:
 *   buildSearchIndex(locations)               — prepares the search index
 *   filterLocations(query, activeCategories)  — returns a filtered array
 *
 * Valid category slugs (from campus-data.schema.json):
 *   academic | administrative | library | laboratories |
 *   food-refreshments | sports-recreation | hostel |
 *   amenities | entrance-parking
 */

/* ============================================================
   PRIVATE STATE
   Module-scoped — only the exported functions touch these.
   ============================================================ */

/**
 * The search index — an array of pre-normalised index entries.
 * Each entry holds the original location object plus lower-cased
 * strings for fast case-insensitive comparison.
 *
 * Shape of one entry:
 *   {
 *     location:       Object,   // original location from data.js
 *     normName:       string,   // location.name in lower-case
 *     normShortName:  string,   // location.shortName in lower-case ('' if absent)
 *     normCategory:   string,   // location.category in lower-case
 *     normDescription:string,   // location.description in lower-case ('' if absent)
 *   }
 */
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

let _index = [];

/* ============================================================
   PUBLIC API
   ============================================================ */

/**
 * buildSearchIndex(locations)
 *
 * Pre-processes the locations array into a normalised search index.
 * Must be called once after loadCampusData() completes, and again
 * any time the locations data changes.
 *
 * @param {Array<Object>} locations — validated location objects from data.js
 * @returns {void}
 */
export function buildSearchIndex(locations) {
  if (!Array.isArray(locations)) {
    _index = [];
    return;
  }

  _index = locations.map(location => ({
    location,
    normName:          (location.name        ?? '').toLowerCase(),
    normShortName:     (location.shortName   ?? '').toLowerCase(),
    normCategory:      (location.category    ?? '').toLowerCase(),
    normCategoryLabel: (CATEGORY_LABELS[location.category] ?? '').toLowerCase(),
    normDescription:   (location.description ?? '').toLowerCase()
  }));
}

/**
 * filterLocations(query, activeCategories)
 *
 * Returns a filtered subset of locations matching the given query string
 * and/or active category set.
 *
 * Rules:
 *   - If query is non-empty, the location must match on name, shortName,
 *     category display label, or description (all case-insensitive).
 *   - If activeCategories is non-empty, the location's category must be
 *     one of the active ones.
 *   - Both filters are ANDed: a location must satisfy both to appear.
 *   - Empty query + empty categories → all locations returned (show all).
 *
 * @param {string}        query            — text typed by the user (may be empty)
 * @param {Array<string>} activeCategories — array of active category slugs (may be empty)
 * @returns {Array<Object>}                — filtered array of original location objects
 */
export function filterLocations(query, activeCategories) {
  const trimmedQuery  = (query ?? '').trim().toLowerCase();
  const categorySet   = new Set(activeCategories ?? []);
  const hasQuery      = trimmedQuery.length > 0;
  const hasCategories = categorySet.size > 0;

  // No filters at all — return everything
  if (!hasQuery && !hasCategories) {
    return _index.map(entry => entry.location);
  }

  const results = [];

  for (const entry of _index) {
    // --- Category filter ---
    if (hasCategories && !categorySet.has(entry.normCategory)) {
      continue;   // This location's category is not in the active set
    }

    // --- Text filter ---
    if (hasQuery) {
      const matchesName          = entry.normName.includes(trimmedQuery);
      const matchesShortName     = entry.normShortName.includes(trimmedQuery);
      const matchesCategory      = entry.normCategory.includes(trimmedQuery);
      const matchesCategoryLabel = entry.normCategoryLabel.includes(trimmedQuery);
      const matchesDescription   = entry.normDescription.includes(trimmedQuery);

      if (!matchesName && !matchesShortName && !matchesCategory && !matchesCategoryLabel && !matchesDescription) {
        continue;   // No field matched the query text
      }
    }

    results.push(entry.location);
  }

  return results;
}

/**
 * getIndexSize()
 * Returns the number of locations currently in the search index.
 * Useful for empty-state checks.
 *
 * @returns {number}
 */
export function getIndexSize() {
  return _index.length;
}
