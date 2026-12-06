# Campus Navigation System

**GSSS Institute of Engineering and Technology for Women (GSSSIETW), Mysuru, Karnataka**

A fully client-side, static web application for navigating the GSSSIETW Mysuru campus. Students, visitors, parents, and staff can search campus buildings and facilities, view building details, compute shortest walking routes, track their live GPS position on campus, and scan QR codes to open any destination directly.

---

## Key Features

- **Interactive Multi-Layer Campus Map**
  - Switchable API-key-free base maps: **Campus Road Map** (OpenStreetMap), **Clean Street** (Esri World Street Map), and **Satellite Imagery** (Esri World Imagery + Labels).
  - Toggleable overlays: **Campus Buildings (Approx.)** zones, priority/collision-aware **Building Labels**, and an optional **Routing Network** view.
  - **Focus Campus** control to re-center on the campus bounds on desktop and mobile.
  - Zoom-tiered marker visibility (14 key overview landmarks at zoom ≤ 17, revealing all 51 user-facing destinations at detail zoom ≥ 19).
- **Search & Category Filtering**
  - Instant search across 51 campus destinations with 9 category filter chips (`Academic`, `Administrative`, `Library`, `Laboratories`, `Food & Refreshments`, `Sports & Recreation`, `Hostel`, `Amenities`, `Entrance & Parking`).
  - Internal routing junctions (`isJunction: true`) are excluded from search dropdowns and QR cards.
- **Dijkstra Pedestrian Routing**
  - Shortest-path calculation across 55 graph nodes (51 destinations + 4 junctions) and 60 edges (25 outdoor walkways, 35 indoor corridor connections).
  - Color-coded outdoor vs. indoor route segments, directional arrows, intermediate junction pins, compass step instructions, distance, and approximate walking time (`~60 m/min`).
- **Live GPS Tracking & Navigation from Current Location**
  - Explicit user-triggered browser Geolocation (`Use My Current Location` + `Stop Location Tracking` controls) — never prompts on page load and never sends or stores GPS coordinates on any server.
  - Live GPS dot and `L.circle` accuracy halo, nearest-node snapping within `1000 m`, throttled `watchPosition` recalculation (`≥ 8 m` movement and `≥ 4 s` interval), coarse-accuracy warnings (`> 35 m`), and off-campus range protection.
- **Interactive Building & Location Info Cards**
  - Clicking a map marker or building zone opens an info card displaying description, floors, entrances, contained departments/labs/facilities (`data/campus-buildings.json`, 18 building zones), parent-building navigation, and a **Navigate Here** button.
- **QR Code Deep Linking & Printing Panel**
  - Generates downloadable PNG QR codes (`?location={id}`) for all 51 destinations.
  - Includes a configurable **Public Base URL** bar (plus `DEFAULT_PUBLIC_BASE_URL` in `js/qr.js`) with localhost warnings and full support for GitHub Pages root or repository subdirectory URLs.
- **Mobile-Responsive Experience**
  - Bottom-sheet sidebar on mobile (`≤ 768px`), **View Map** toggle in active route cards, and a floating route/GPS quick bar so the map stays visible while walking.
- **Guided Presentation / Demo Mode (`js/demo.js`)**
  - Non-blocking 7-step walkthrough (**▶ Demo Mode**) highlighting search, building cards, indoor/outdoor Dijkstra routing, opt-in live GPS limits, map layers, and QR deep links for live project demonstrations.

---

## Project Structure

```
Campus-Navigation-System/
├── .gitignore                     Standard OS/editor ignore rules
├── .nojekyll                      Disables Jekyll processing on GitHub Pages
├── index.html                     Single-page application shell (relative asset paths)
├── campus-navigation-plan.md      Architecture and implementation notes
├── README.md                      Project documentation and deployment guide
├── assets/
│   └── images/
│       ├── building-placeholder.svg  Fallback illustration for location cards
│       └── favicon.svg               Browser tab SVG icon
├── css/
│   ├── main.css                   Design tokens, layout shell, header, sidebar
│   ├── map.css                    Map controls, markers, overlays, route & GPS pins
│   ├── components.css             Search, chips, directions, info cards, QR panel
│   └── responsive.css             Tablet (≤1024px), mobile (≤768px), print styles
├── data/
│   ├── campus-buildings.json      18 building groupings, approximate zones, entrances
│   ├── campus-data.json           55 nodes (51 destinations, 4 junctions) & 60 edges
│   ├── campus-data.schema.json    JSON Schema (Draft-07) for campus-data.json
│   └── campus-survey-template.json Reference template for field survey additions
└── js/
    ├── app.js                     Application entry point & live route orchestration
    ├── campus-overlay.js          Approximate building zones, labels & network layers
    ├── data.js                    JSON loader, validator & adjacency graph builder
    ├── demo.js                    Guided 7-step presentation / demo mode controller
    ├── location.js                Click-triggered Geolocation, snapping & throttling
    ├── map.js                     Leaflet map, markers, live GPS halo & route paths
    ├── navigation.js              Dijkstra shortest-path engine & walking time
    ├── qr.js                      QR code generation, PNG export & public URL config
    ├── search.js                  Search index & category filter matching
    └── ui.js                      Building/location cards, deep links & Navigate Here
```

---

## Local Setup Instructions

> **Important:** Because the application loads JSON files with `fetch()` and uses ES6 JavaScript modules (`<script type="module">`), browsers block running `index.html` directly over `file://`. Serve the repository over a local HTTP server:

### Option 1 — VS Code Live Server
1. Open `Campus-Navigation-System` in Visual Studio Code.
2. Install the **Live Server** extension (`ritwickdey.LiveServer`).
3. Right-click `index.html` and select **Open with Live Server**.
4. Open `http://127.0.0.1:5500/index.html` (or `http://localhost:5500/`).

### Option 2 — Python HTTP Server
```bash
python -m http.server 8080
```
Then open `http://localhost:8080/` in your browser.

---

## Technologies Used

| Technology | Version / Source | Role |
|---|---|---|
| HTML5 & CSS3 | Native | Semantic layout, responsive bottom-sheet UI, print styles |
| JavaScript | ES6 Modules | Modular client-side architecture (no build step required) |
| [Leaflet.js](https://leafletjs.com/) | `1.9.4` (unpkg CDN) | Interactive map rendering, custom panes, markers, overlays |
| [qrcode.js](https://cdnjs.com/libraries/qrcodejs) | `1.0.0` (cdnjs CDN) | Client-side QR code canvas rendering and PNG download |
| Map Tiles | OpenStreetMap & Esri | API-key-free OSM street tiles, Esri World Street & Imagery |
| Browser Geolocation API | Native Web API | Explicit opt-in live GPS positioning and `watchPosition` tracking |
| Google Fonts | `Inter` & `Poppins` | UI typography |

---

## Limitations & Important Notes

- **Approximate Zones & Estimated Distances:** Building footprint zones in `data/campus-buildings.json` are marked `isApproximate: true`, and many route edge distances (`distanceMetres`) and walking times (`~60 m/min`) are coordinate-based estimates until full physical field measurements replace them.
- **Indoor & GPS Accuracy Limits:** Live GPS depends on device hardware and satellite/Wi-Fi signal quality. Accuracy drops indoors or near dense concrete structures (the app displays a warning when accuracy exceeds `35 m`). The short connector from the user's GPS fix to the nearest campus graph node (within `1000 m`) is a straight-line estimate rather than a surveyed footpath.
- **HTTPS Requirement for Geolocation:** Modern browsers block `navigator.geolocation` on insecure `http://` origins other than `localhost` / `127.0.0.1`. Hosting on GitHub Pages provides `https://` automatically.
- **Localhost vs. Production QR Codes:** QR codes created on `localhost` / `127.0.0.1` only resolve on the local machine. Either open the live GitHub Pages site to download QR PNGs, or set your deployed URL in the QR panel's **Public Base URL** field (or `DEFAULT_PUBLIC_BASE_URL` in `js/qr.js`).
- **External Network Dependencies:** Although all routing, search, and QR generation run locally in the browser, initial asset loading requires internet access for `unpkg.com`, `cdnjs.cloudflare.com`, Google Fonts, and map tile servers.

---

## GitHub Pages Deployment Instructions

All CSS, JS, JSON, and image paths are strictly relative (with zero root-leading `/` links or build steps), so the site works out of the box at both a **repository subdirectory** (`https://<username>.github.io/<repo-name>/`) and a **custom/user root domain** (`https://<username>.github.io/`).

1. **Create a GitHub repository** (e.g., `Campus-Navigation-System`) and push the full contents of this folder—including `index.html`, `.nojekyll`, `assets/`, `css/`, `data/`, and `js/`—to your `main` branch.
2. Open your repository on GitHub and navigate to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
5. Wait 1–2 minutes for GitHub Pages to publish your HTTPS URL (e.g., `https://<username>.github.io/Campus-Navigation-System/`).
6. **Verify live deployment in a browser:**
   - Confirm the Leaflet map tiles, 51 destination markers, and 18 building zones load with zero 404 errors in DevTools (`data/campus-data.json`, `data/campus-buildings.json`, `assets/images/favicon.svg`).
   - Test a deep link directly: `https://<username>.github.io/Campus-Navigation-System/?location=library`.
   - Test **Use My Current Location** over HTTPS to confirm Geolocation works properly.
7. **Generate printable QR codes:**
   - Open the **QR Codes** panel on the deployed GitHub Pages URL (or paste that URL into the **Public Base URL** input, or hardcode it in `DEFAULT_PUBLIC_BASE_URL` inside `js/qr.js`), verify the green public-URL confirmation banner appears, and download the PNGs for campus signage.

---

## Acknowledgements

Developed for **GSSS Institute of Engineering and Technology for Women (GSSSIETW), Mysuru, Karnataka**.  
Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) · Street & Satellite tiles © Esri.
