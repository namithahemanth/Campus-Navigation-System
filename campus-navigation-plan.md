# Campus Navigation System — Development Plan
**Project:** GSSS Institute of Engineering and Technology for Women, Mysuru, Karnataka
**Purpose:** Community project to help students, parents, visitors and newly admitted students navigate the college campus.
**Status:** Plan — approved. Ready for implementation in Agent mode.

---

## Top-Level Overview

A fully client-side, mobile-responsive web application built with HTML, CSS, JavaScript, Leaflet.js and OpenStreetMap. It provides an interactive campus map, categorised location search, shortest-path navigation using Dijkstra's algorithm, walking distance and time estimates, building information cards, and per-building QR codes generated client-side.

**Key design decisions confirmed:**
- Campus locations array starts empty. The app loads and shows a professional placeholder message until real GPS coordinates are entered.
- A documented JSON schema defines exactly how buildings, coordinates, categories and graph edges must be structured.
- QR codes are generated per-building using a deep-link URL (e.g. `index.html?location=library`) via `qrcode.js`. An admin QR panel allows preview and download for printing.
- Colour scheme: deep navy blue and gold — formal, academic, professional.
- Code is organised into separate files; no build tools, no backend required.
- **Development server required:** the app must be served via VS Code Live Server (or any local HTTP server) because `fetch()` cannot load JSON from `file://` URLs due to browser security restrictions. Opening `index.html` directly in a browser will not work.
- **Dijkstra constraint:** edges in `campus-data.json` must only represent verified, real walking-path connections with real distance weights. The algorithm must never invent connections or display unverified routes.
- **QR deployment URL:** QR codes use `window.location.origin + window.location.pathname` as the base URL. QR codes generated on `localhost` are suitable for local testing only. Before printing for campus use, the app must be deployed to a stable URL and QR codes regenerated.
- **QR admin panel scope:** the QR administration panel is clearly labelled as a demonstration feature. It has no authentication — it is intended for authorised staff use in a controlled setting.

---

## Project Architecture

```
Request flow (all client-side):
  User opens index.html
       |
       v
  app.js — bootstraps the application
       |
       +---> map.js         — Leaflet map initialisation and marker rendering
       |
       +---> data.js        — loads campus-data.json; validates schema
       |
       +---> search.js      — filters locations by name and category
       |
       +---> navigation.js  — Dijkstra shortest-path engine
       |
       +---> ui.js          — building info cards, sidebar panels, URL params
       |
       +---> qr.js          — per-building QR code generation and admin panel
```

Data flows one way: `data.js` holds the single source of truth. All other modules read from it; none write back.

---

## Folder Structure

```
Campus-Navigation-System/
│
├── index.html                  # Single-page application shell
│
├── css/
│   ├── main.css                # Layout, dashboard, sidebar, header
│   ├── map.css                 # Map container and overlay styles
│   ├── components.css          # Cards, badges, search bar, buttons
│   └── responsive.css          # Mobile breakpoints
│
├── js/
│   ├── app.js                  # Entry point — wires all modules together
│   ├── map.js                  # Leaflet initialisation, marker layer, placeholders
│   ├── data.js                 # JSON loader, schema validator, graph builder
│   ├── search.js               # Search index and filter logic
│   ├── navigation.js           # Dijkstra engine, path rendering, distance/time
│   ├── ui.js                   # Info cards, sidebar, URL deep-link handler
│   └── qr.js                   # QR code generation, admin panel, download
│
├── data/
│   ├── campus-data.json        # Campus locations (empty array — awaiting real data)
│   └── campus-data.schema.json # JSON Schema documenting every field
│
├── assets/
│   ├── icons/                  # Category SVG icons (academic, sports, admin, etc.)
│   └── images/                 # Logo, placeholder building image
│
└── README.md                   # Setup guide and data-entry instructions
```

---

## Technology Explanation

| Technology | Role in this project |
|---|---|
| **HTML5** | Single-page shell; semantic landmarks for accessibility |
| **CSS3** | Navy/gold dashboard layout; CSS Grid and Flexbox; CSS custom properties for theming |
| **JavaScript (ES6 modules)** | All application logic; module imports keep concerns separated |
| **Leaflet.js v1.9** | Interactive tile map; custom markers; polyline path drawing |
| **OpenStreetMap** | Free tile server; no API key required; centred on Mysuru |
| **campus-data.json** | Static data file for all buildings, coordinates, categories, graph edges |
| **campus-data.schema.json** | JSON Schema (draft-07) documents required fields for future data entry |
| **Dijkstra's algorithm** | Shortest walking path computed on a weighted adjacency graph derived from JSON edges |
| **qrcode.js** | Lightweight client-side QR generation; no server call; CDN delivery |
| **VS Code Live Server** | Required local development server; enables `fetch()` to load `campus-data.json` correctly |

---

## Feature Implementation Stages

### Stage 1 — Project Scaffold and Static Shell
Establish folder structure, HTML skeleton, CSS design system, and module wiring. No logic yet.

### Stage 2 — Data Layer and JSON Schema
Define the campus-data.json schema, create the empty-but-valid data file, write data.js loader and schema validator.

### Stage 3 — Interactive Map with Placeholder State
Initialise Leaflet centred on Mysuru, handle the empty-data state gracefully, render markers when data exists.

### Stage 4 — Search and Location Categories
Sidebar search bar, category filter chips, filtered marker highlighting — all wired to the data layer.

### Stage 5 — Navigation and Dijkstra Engine
Build the weighted graph from JSON edges, implement Dijkstra, draw the shortest path on the map, display distance and estimated walking time.

### Stage 6 — Building Information Cards
Slide-in info panel showing building name, category, description, photo placeholder and "Navigate here" button.

### Stage 7 — QR Code Generation and Admin Panel
Per-building QR codes using deep-link URLs, admin panel for preview and PNG download for printing, URL parameter handler for deep linking.

### Stage 8 — Responsive Design and Polish
Mobile layout, touch-friendly controls, accessibility pass, README documentation.

---

## Sub-Tasks

---

### Sub-Task 1 — Project Scaffold and CSS Design System
**Status:** `[x] complete`

**Intent:**  
Create the folder structure, `index.html` shell, and the full CSS design system (navy/gold theme, layout grid, component styles, responsive breakpoints). This establishes the visual foundation every later module builds on.

**Expected Outcomes:**
- All folders and empty placeholder files exist.
- Opening `index.html` in a browser shows a styled, responsive dashboard shell with header, sidebar and map container — no JavaScript logic yet.
- CSS custom properties define the colour palette (navy `#1a2744`, gold `#c9a84c`, white `#ffffff`).
- The layout is two-column on desktop (sidebar left, map right) and single-column stacked on mobile.

**Todo List:**
1. Create folder structure: `css/`, `js/`, `data/`, `assets/icons/`, `assets/images/`.
2. Write `index.html` with semantic landmarks: `<header>`, `<aside>` (sidebar), `<main>` (map area), `<section>` (info panel).
3. Write `css/main.css` — CSS custom properties, header, two-column grid layout, sidebar shell.
4. Write `css/map.css` — map container sizing, Leaflet override resets, loading overlay.
5. Write `css/components.css` — search bar, category chips, info cards, buttons, badges.
6. Write `css/responsive.css` — mobile breakpoints (≤768 px stacks sidebar above map).
7. Create empty placeholder files for all JS modules (`app.js`, `map.js`, `data.js`, `search.js`, `navigation.js`, `ui.js`, `qr.js`).

**Relevant Context:**
- No external CSS frameworks — vanilla CSS only.
- Leaflet.js and qrcode.js loaded via CDN `<script>` tags in `index.html`.
- Google Fonts: "Inter" for body, "Poppins" for headings.

---

### Sub-Task 2 — Data Layer: JSON Schema and Loader
**Status:** `[x] complete`

**Intent:**  
Define the documented JSON schema for campus data and write the `data.js` module that loads it, validates its shape, and exposes a clean API to other modules. This is the single source of truth for the entire application.

**Expected Outcomes:**
- `campus-data.schema.json` documents every field with type, description and example values.
- `campus-data.json` contains an empty `locations` array and an empty `edges` array — valid against the schema.
- `data.js` exports: `loadCampusData()`, `getLocations()`, `getEdges()`, `getLocationById()`, `getLocationsByCategory()`.
- Console shows a clear `[CampusNav] No campus data configured` warning when arrays are empty; no crash.
- The graph adjacency structure is built from the edges array and exposed for Dijkstra consumption.

**Todo List:**
1. Write `campus-data.schema.json` defining: `locations[]` (id, name, shortName, category, description, coordinates {lat, lng}, imagePath, floor, accessible) and `edges[]` (from, to, distanceMetres).
2. Write `campus-data.json` with empty arrays and inline comments explaining each field.
3. Write `data.js` — `fetch()` loader, basic structural validation, graph adjacency builder.
4. Export a `DATA_READY` boolean flag that all other modules check before accessing data.
5. Document the data-entry workflow in `README.md` (how to add a real building).

**Relevant Context:**
- JSON Schema draft-07 for the schema file.
- `edges` use building `id` strings as `from`/`to` — Dijkstra works on these IDs.
- `distanceMetres` is the edge weight; estimated walking time = `Math.ceil(distanceMetres / 60)` minutes (default 60 m/min ≈ 3.6 km/h, displayed as an approximate estimate).
- **Data integrity rule:** `edges` entries must only be added when real walking-path connections and distances have been physically verified on campus. No estimated or invented edge weights.

---

### Sub-Task 3 — Interactive Map with Empty-State Placeholder
**Status:** `[x] complete`

**Intent:**  
Initialise the Leaflet map centred on Mysuru (the city, not invented campus coordinates), handle the empty data state with a professional overlay, and wire up the marker rendering pipeline so it activates automatically when data is added later.

**Expected Outcomes:**
- Map loads and displays Mysuru on OpenStreetMap tiles.
- When `locations` is empty, a styled overlay panel appears on the map: "Campus data not yet configured — please refer to README.md to add building coordinates."
- When locations exist, custom category-coloured markers are placed at each `{lat, lng}`.
- Clicking a marker triggers the building info panel (stubbed for Sub-Task 6).
- Map has zoom controls and a scale bar.

**Todo List:**
1. Write `map.js` — initialise `L.map()` centred on Mysuru (`lat: 12.3052, lng: 76.6554`, zoom 16).
2. Add OpenStreetMap tile layer with attribution.
3. Implement `renderMarkers(locations)` — creates custom `L.divIcon` markers coloured by category.
4. Implement `showEmptyStatePlaceholder()` — adds a `L.Control` overlay with the placeholder message.
5. Implement `drawPath(nodeIds, edgesData)` — draws a `L.polyline` in gold for the navigation route (stubbed for Sub-Task 5).
6. Export `initMap()`, `renderMarkers()`, `drawPath()`, `clearPath()`.
7. Call `initMap()` from `app.js`; check `DATA_READY` before calling `renderMarkers()`.

**Relevant Context:**
- Leaflet v1.9 CDN: `https://unpkg.com/leaflet@1.9.4/dist/leaflet.js`
- Mysuru coordinates are publicly known city-centre coordinates — no campus data invented.
- Category icon colours defined in CSS custom properties so they can be changed without touching JS.

---

### Sub-Task 4 — Search Bar and Location Category Filters
**Status:** `[x] complete`

**Intent:**  
Implement the sidebar search bar and category chip filters so users can find buildings by name or type. Results highlight the corresponding map markers and scroll the sidebar list.

**Expected Outcomes:**
- Search bar filters the sidebar location list in real time as the user types.
- Category chips (Academic, Administrative, Library, Laboratories, Food & Refreshments, Sports & Recreation, Hostel, Amenities, Entrance & Parking) toggle to filter by type.
- When data is empty, search and filters show "No locations available — campus data not yet configured."
- Selecting a search result pans the map to that marker and opens its info card (stubbed).
- Search is case-insensitive and matches on `name`, `shortName` and `category`.

**Todo List:**
1. Write `search.js` — `buildSearchIndex(locations)`, `filterLocations(query, activeCategories)`.
2. In `index.html` sidebar: add search `<input>`, category chip `<button>` elements, results `<ul>`.
3. Wire `input` event on search box to `filterLocations()` and re-render the sidebar list.
4. Wire `click` events on category chips to toggle active state and re-filter.
5. Implement `highlightMarkers(filteredIds)` in `map.js` — dims unmatched markers, brightens matched.
6. Write empty-state message in sidebar when no data or no results.

**Relevant Context:**
- Category list is fixed at nine types: Academic, Administrative, Library, Laboratories, Food & Refreshments, Sports & Recreation, Hostel, Amenities, Entrance & Parking. Icons from `assets/icons/`.
- `search.js` has no DOM dependencies — it takes locations and returns filtered arrays only; `ui.js` handles rendering.

---

### Sub-Task 5 — Navigation Engine: Dijkstra's Algorithm
**Status:** `[x] complete`

**Intent:**  
Implement the shortest walking path finder using Dijkstra's algorithm operating on the weighted adjacency graph built in Sub-Task 2. Display the route on the map, the total walking distance, and an estimated walking time.

**Expected Outcomes:**
- User selects an origin and a destination from two dropdowns in the navigation panel.
- Clicking "Find Route" runs Dijkstra and draws the golden polyline on the map.
- Sidebar shows: list of waypoints, total distance in metres, estimated time in minutes.
- If origin equals destination, shows a friendly validation message.
- If the graph is empty (no data), shows "Navigation requires campus data to be configured."
- If no path exists between two nodes, shows "No connected path found between these locations."

**Todo List:**
1. Write `navigation.js` — `buildGraph(edges)`, `dijkstra(graph, startId, endId)`.
2. `dijkstra()` returns `{ path: [id, ...], totalDistance: number }` or `null` if unreachable.
3. Add navigation panel HTML to sidebar: origin `<select>`, destination `<select>`, "Find Route" button, results area.
4. Populate selects from `getLocations()` on data load; show placeholder option when empty.
5. Wire "Find Route" button to run `dijkstra()`, call `map.drawPath()`, render results in sidebar.
6. Add "Clear Route" button to call `map.clearPath()` and reset the results area.
7. Display walking time using formula: `Math.ceil(distanceMetres / 60)` minutes at default 60 m/min (≈ 3.6 km/h). Label the result clearly as an approximate estimate (e.g. "approx. 4 min walk").

**Relevant Context:**
- Dijkstra operates purely on IDs and edge weights — independent of GPS coordinates.
- The algorithm works even before map markers are placed; this ensures readiness for real data.
- Edge weights are in metres; bidirectional traversal (each edge works both ways) unless `directed: true` in schema.
- **Constraint:** the navigation engine must only compute paths over edges present in `campus-data.json`. It must not fabricate connections or offer routes across unverified segments.

---

### Sub-Task 6 — Building Information Cards
**Status:** `[x] complete`

**Intent:**  
Implement the slide-in building information panel that appears when a user clicks a map marker or a sidebar search result. It shows rich detail about the building and provides a "Navigate Here" shortcut.

**Expected Outcomes:**
- Clicking a marker or search result opens a right-side slide-in panel.
- Panel displays: building name, category badge, short description, floor count, accessibility indicator, photo (placeholder image if no real image).
- "Navigate Here" button pre-fills the destination dropdown in the navigation panel with this building's id.
- "Close" button or clicking outside the panel dismisses it with a smooth CSS transition.
- Deep-link URL parameter `?location=<id>` auto-opens the info card for that building on page load.

**Todo List:**
1. Write info card HTML structure in `index.html` (hidden by default, shown via CSS class toggle).
2. Write `ui.js` — `openInfoCard(locationId)`, `closeInfoCard()`, `populateInfoCard(location)`.
3. Apply slide-in CSS transition (transform translateX) in `css/components.css`.
4. Implement placeholder image logic: use `assets/images/building-placeholder.jpg` if `imagePath` is empty.
5. Wire marker click events in `map.js` to call `ui.openInfoCard(id)`.
6. Wire sidebar list item clicks to call `ui.openInfoCard(id)`.
7. Implement URL parameter deep-link handler in `ui.js` — parse `?location=` on `DOMContentLoaded`.
8. Wire "Navigate Here" button to populate the destination select and open the navigation panel.

**Relevant Context:**
- `ui.js` only reads from `data.js`; it does not modify data.
- Accessibility: info card must be reachable by keyboard (focus trap while open).

---

### Sub-Task 7 — QR Code Generation and Admin Panel
**Status:** `[x] complete`

**Intent:**
Implement per-building QR code generation using `qrcode.js`. Each QR code encodes a deep-link URL. An admin panel (labelled as a demonstration feature, no authentication) lets staff preview and download QR codes as PNG files for printing and posting around campus. QR generation is fully independent of GPS coordinates.

**Expected Outcomes:**
- A hidden "Admin: QR Codes — Demonstration Feature" section is accessible via a header button.
- When opened and data is loaded, it lists every building with its generated QR code displayed inline.
- Each QR code encodes `{baseURL}?location={id}` using the current page's origin.
- Each entry has a "Download PNG" button that saves the QR image as `{buildingName}-qr.png`.
- When campus data is empty, the panel shows: "Add campus data to generate QR codes."
- QR code size, error correction level and colour match the navy/gold theme.
- A visible notice inside the panel reads: "QR codes generated on localhost are for local testing only. Deploy the application to a stable URL and regenerate QR codes before printing for campus use."
- QR generation is independent of GPS coordinates — it works regardless of whether campus data is configured.

**Todo List:**
1. Add `qrcode.js` CDN link to `index.html` (e.g. `https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js`).
2. Write `qr.js` — `generateQRCode(locationId, locationName, containerEl)`, `downloadQRCode(locationName, canvasEl)`.
3. Build the base URL dynamically: `window.location.origin + window.location.pathname`.
4. Add QR admin panel HTML to `index.html` (hidden `<section>`, toggled by header button).
5. Populate the panel by iterating `getLocations()` and calling `generateQRCode()` for each.
6. Implement download: convert the qrcode.js canvas to a data URL and trigger an `<a download>` click.
7. Wire the header "QR Codes" button to show/hide the admin panel.
8. Show empty-state message when `getLocations()` returns an empty array.

**Relevant Context:**
- `qrcode.js` renders into a provided DOM element as a `<canvas>` or `<img>` — use canvas for download support.
- Base URL detection works correctly on both `localhost` (development) and a deployed domain (production) because it uses `window.location.origin + window.location.pathname`.
- QR admin panel is labelled "Demonstration Feature — No Authentication". It is a secondary feature for authorised staff.
- QR generation does not read coordinates or edges — it only needs the building `id` and `name` from `campus-data.json`.

---

### Sub-Task 8 — Responsive Design, Accessibility and README
**Status:** `[x] complete`

**Intent:**  
Finalise the mobile layout, apply accessibility improvements, perform a full visual polish pass, and write the README so the college can maintain and extend the project.

**Expected Outcomes:**
- On mobile (≤768 px): sidebar collapses to a bottom sheet; map fills the viewport; a floating action button opens the sidebar.
- Touch targets are ≥44 × 44 px throughout.
- All interactive elements have visible focus rings.
- Colour contrast meets WCAG AA (navy on white, gold on navy).
- `README.md` covers: project overview, how to run locally (VS Code Live Server), how to add a building (data entry guide), how to deploy, how to print QR codes, all nine required features listed.
- No console errors on first load with empty data.
- The app title in the browser tab reads "Campus Navigation — GSSS IET for Women, Mysuru".

**Todo List:**
1. Audit and finalise `css/responsive.css` — bottom-sheet sidebar, floating action button, map full-viewport.
2. Add `aria-label` attributes to all icon buttons and map controls.
3. Add `role="dialog"` and focus trap to the building info card panel.
4. Verify colour contrast with a CSS colour-contrast audit pass.
5. Set `<title>` and `<meta name="description">` in `index.html`.
6. Add a `<link rel="manifest">` stub and `<meta name="theme-color" content="#1a2744">` for mobile browser chrome.
7. Write `README.md` with sections: Overview, Running Locally via VS Code Live Server, All Nine Features, Adding Campus Data, Data Integrity Guidelines, Deployment, QR Code Printing and Deployment URL Notes.
8. Confirm all nine required features are listed and cross-referenced in the README: Interactive Map, Search, Navigation, Dijkstra Shortest Path, Walking Distance and Time, Location Categories, Building Info Cards, QR Navigation, Mobile Responsive Design.
9. Final browser test: Chrome, Firefox, mobile viewport simulation — no JS errors, no broken layout, no fetch errors when served via Live Server.

**Relevant Context:**
- Bottom-sheet sidebar pattern uses `transform: translateY` CSS transition — consistent with the info card pattern from Sub-Task 6.
- README data-entry section must reference `campus-data.schema.json` field-by-field.

---

## Testing Strategy

### Manual Testing Checkpoints
Each sub-task includes a visual/functional check in the browser before moving to the next.

| Test | When | Method |
|---|---|---|
| Empty-state renders correctly | After Sub-Task 3 | Open in browser; confirm placeholder overlay and no JS errors |
| Search filters correctly | After Sub-Task 4 | Add one mock location object to JSON, test all nine category chips and name search |
| Dijkstra returns correct path | After Sub-Task 5 | Add two mock locations and one edge; verify shortest path matches expectation |
| Info card opens/closes | After Sub-Task 6 | Click mock marker; verify panel content and "Navigate Here" wiring |
| QR code encodes correct URL | After Sub-Task 7 | Scan generated QR with phone; verify URL and deep-link opens correct card |
| Mobile layout | After Sub-Task 8 | Chrome DevTools device simulation at 375 px; verify bottom sheet and FAB |

### Code Quality Checks
- No `var` — only `const` and `let`.
- No inline styles — all appearance via CSS classes.
- All `fetch()` calls wrapped in `try/catch` with user-visible error messages.
- App must be tested exclusively via VS Code Live Server — never via `file://` URLs.
- Dijkstra test cases must only use explicitly defined edges; no assumed connections.
- Each JS module has a header comment naming its responsibility and its exported functions.

### Data Validation
- Schema validator in `data.js` logs a descriptive error for any malformed location object (missing `id`, missing `coordinates`, invalid category value) — prevents silent map failures when real data is entered.
- Valid category values are strictly: `academic`, `administrative`, `library`, `laboratories`, `food-refreshments`, `sports-recreation`, `hostel`, `amenities`, `entrance-parking`. Any other value triggers a validation warning.

---

## Nine Required Features — Coverage Checklist

| # | Required Feature | Implemented In |
|---|---|---|
| 1 | Interactive campus map | Sub-Task 3 — `map.js`, Leaflet.js |
| 2 | Search for buildings and facilities | Sub-Task 4 — `search.js`, sidebar search bar |
| 3 | Navigation between campus locations | Sub-Task 5 — `navigation.js`, sidebar nav panel |
| 4 | Shortest walking path using Dijkstra's algorithm | Sub-Task 5 — `navigation.js` |
| 5 | Walking distance and estimated travel time | Sub-Task 5 — displayed in nav results at 60 m/min |
| 6 | Location categories | Sub-Task 4 — nine category chips, coloured markers |
| 7 | Building information cards | Sub-Task 6 — `ui.js`, slide-in panel |
| 8 | QR-code-based navigation | Sub-Task 7 — `qr.js`, deep-link URLs |
| 9 | Mobile-friendly responsive design | Sub-Task 1 and 8 — `css/responsive.css` |

---

## Open Decisions for Future Phases
These are out of scope for the current build but noted for the college to consider:

1. **Real campus coordinates** — surveyed GPS points or extracted from a campus map image using a georeferencing tool.
2. **Verified walking-path edges** — physical measurement or GPS trace of actual footpaths, with real distances in metres.
3. **Offline support** — a Service Worker cache would allow the app to work without internet (useful for campus Wi-Fi dead zones).
4. **Turn-by-turn directions** — text instructions ("Turn left at the Admin Block") requiring labelled path segments.
5. **Multi-language support** — Kannada / English toggle for wider accessibility.
6. **Admin login** — protect the QR panel behind a password before production campus deployment.
7. **Stable deployment URL** — required before QR codes can be printed for campus use; a GitHub Pages deployment is a simple free option.
