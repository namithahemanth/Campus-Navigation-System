/**
 * qr.js — QR code generation and administration panel
 * Campus Navigation System
 * GSSS Institute of Engineering and Technology for Women, Mysuru
 *
 * Responsibility:
 *   Generates per-building QR codes using the qrcode.js library (CDN).
 *   Each QR code encodes a deep-link URL: {baseURL}?location={id}
 *   The base URL is derived dynamically from window.location, so it
 *   works correctly on both localhost and a deployed domain.
 *
 * DEMONSTRATION FEATURE — No authentication.
 *   This panel is intended for authorised staff use in a controlled setting.
 *
 * IMPORTANT — Deployment URL requirement:
 *   QR codes generated on localhost encode a URL like:
 *     http://127.0.0.1:5500/index.html?location=main-block
 *   This URL only works on the developer's machine. Before printing QR
 *   codes for campus use, deploy the application to a stable public URL
 *   (e.g. GitHub Pages) and open the deployed app to regenerate QR codes.
 *
 * QR generation is INDEPENDENT of GPS coordinates.
 *   It only requires a building's id and name from campus-data.json.
 *
 * Dependency: qrcode.js 1.0.0
 *   Loaded via CDN in index.html:
 *   https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js
 *   This script exposes the global `QRCode` constructor.
 *
 * Exported functions:
 *   initQRPanel(locations)                        — sets up the panel UI
 *   generateQRCode(url, containerEl)              — renders a QR canvas
 *   downloadQRCode(locationName, containerEl)     — saves canvas as PNG
 *   buildDeepLinkURL(locationId)                  — constructs the full URL
 */

/* ============================================================
   QR CODE VISUAL SETTINGS
   Matches the navy/gold design system.
   ============================================================ */
const QR_SIZE          = 160;        // pixels (matches .qr-code-container 160×160)
const QR_COLOR_DARK    = '#1a2744';  // --color-navy  (the QR module colour)
const QR_COLOR_LIGHT   = '#ffffff';  // white background
const QR_ERROR_LEVEL   = 'M';        // Medium: 15% error correction — good balance for printing

/**
 * Single configurable deployment base URL for QR generation.
 * Points to the deployed GitHub Pages website so printed QR codes always
 * resolve publicly, even if inspected or downloaded while testing locally.
 */
export const DEFAULT_PUBLIC_BASE_URL = 'https://namithahemanth.github.io/Campus-Navigation-System/';

/* ============================================================
   PRIVATE STATE
   ============================================================ */

/** True when the qrcode.js library is confirmed available. */
let _libraryAvailable = false;

/** Runtime override for the public base URL (falls back to DEFAULT_PUBLIC_BASE_URL). */
let _configuredPublicBaseURL = DEFAULT_PUBLIC_BASE_URL;

/* ============================================================
   PUBLIC API
   ============================================================ */

/**
 * initQRPanel(locations)
 *
 * Sets up the QR panel: wires the open/close buttons, checks for the
 * qrcode.js library, then renders a QR card for every location.
 *
 * @param {Array<Object>} locations — validated locations from data.js
 */
export function initQRPanel(locations) {
  const panel      = document.getElementById('qr-panel');
  const openBtn    = document.getElementById('btn-qr-panel');
  const closeBtn   = document.getElementById('btn-close-qr-panel');
  const grid       = document.getElementById('qr-grid');

  if (!panel || !grid) {
    console.error('[CampusNav:qr] Required DOM elements not found (#qr-panel or #qr-grid).');
    return;
  }

  // ── Check qrcode.js is loaded ──────────────────────────────────────────────
  _libraryAvailable = _isQRCodeLibraryReady();

  // ── Open button (header) ───────────────────────────────────────────────────
  if (openBtn) {
    openBtn.addEventListener('click', () => _openPanel(panel));
  }

  // ── Close button ──────────────────────────────────────────────────────────
  if (closeBtn) {
    closeBtn.addEventListener('click', () => _closePanel(panel));
  }

  // ── Escape key closes the QR panel ────────────────────────────────────────
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel.classList.contains('open')) {
      _closePanel(panel);
    }
  });

  // ── Public Base URL configuration bar ─────────────────────────────────────
  const urlInput = document.getElementById('qr-base-url-input');
  const applyBtn = document.getElementById('btn-apply-qr-url');
  const resetBtn = document.getElementById('btn-reset-qr-url');

  const refreshGridAndStatus = (customFeedback = null) => {
    _syncBaseURLBanner(customFeedback);
    _populateGrid(grid, locations);
  };

  if (urlInput) {
    urlInput.value = getActiveBaseURL();
  }

  if (applyBtn && urlInput) {
    applyBtn.addEventListener('click', () => {
      const candidate = urlInput.value.trim();
      const validation = setPublicBaseURL(candidate);
      if (!validation.ok) {
        _syncBaseURLBanner({ type: 'warning', message: validation.message });
        return;
      }
      urlInput.value = getActiveBaseURL();
      const isLocal = isLocalhostURL(getActiveBaseURL());
      refreshGridAndStatus(
        isLocal
          ? { type: 'warning', message: '⚠️ Saved URL is still a localhost address. Use your public GitHub Pages HTTPS URL for printable QR codes.' }
          : { type: 'success', message: `✓ Regenerated ${locations.length} QR codes with public URL: ${getActiveBaseURL()}` }
      );
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      _configuredPublicBaseURL = DEFAULT_PUBLIC_BASE_URL;
      if (urlInput) urlInput.value = getActiveBaseURL();
      refreshGridAndStatus();
    });
  }

  // ── Populate the grid ─────────────────────────────────────────────────────
  _syncBaseURLBanner();
  _populateGrid(grid, locations);
}

/**
 * normalizeBaseURL(rawUrl)
 * Normalizes a deployment URL so GitHub Pages root or repository subpaths
 * (with or without trailing / or /index.html) cleanly append `?location={id}`.
 *
 * @param {string} rawUrl
 * @returns {string}
 */
export function normalizeBaseURL(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    let pathname = parsed.pathname || '/';
    if (pathname.endsWith('/index.html')) {
      pathname = pathname.slice(0, -'index.html'.length);
    } else if (!pathname.endsWith('/') && !pathname.split('/').pop().includes('.')) {
      pathname = `${pathname}/`;
    }
    return `${parsed.origin}${pathname}`;
  } catch {
    return trimmed.split('#')[0].split('?')[0];
  }
}

/**
 * isLocalhostURL(url)
 * Returns true if the URL points to localhost, loopback IPs, or local files.
 *
 * @param {string} url
 * @returns {boolean}
 */
export function isLocalhostURL(url) {
  const val = String(url ?? '').trim();
  if (!val) return true;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'file:') return true;
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' ||
           host === '127.0.0.1' ||
           host === '[::1]' ||
           host === '0.0.0.0' ||
           host.endsWith('.local');
  } catch {
    return false;
  }
}

/**
 * setPublicBaseURL(rawUrl)
 * Validates and configures the single public base URL used for QR code generation.
 * Passing an empty string reverts to window.location.
 */
export function setPublicBaseURL(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) {
    _configuredPublicBaseURL = '';
    return { ok: true, url: getActiveBaseURL() };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: 'Enter a valid full URL starting with https:// (e.g. https://username.github.io/Campus-Navigation-System/).' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, message: 'Base URL must use https:// (or http:// for testing).' };
  }

  _configuredPublicBaseURL = normalizeBaseURL(parsed.href);
  return { ok: true, url: _configuredPublicBaseURL };
}

/**
 * getActiveBaseURL()
 * Returns the currently active normalized base URL for QR deep links.
 */
export function getActiveBaseURL() {
  if (_configuredPublicBaseURL && _configuredPublicBaseURL.trim()) {
    return normalizeBaseURL(_configuredPublicBaseURL);
  }
  if (typeof window !== 'undefined' && window.location) {
    return normalizeBaseURL(window.location.origin + window.location.pathname);
  }
  return '';
}

/**
 * buildDeepLinkURL(locationId)
 *
 * Constructs the full deep-link URL for a given location id.
 * Uses configured public base URL (e.g. GitHub Pages) when provided, otherwise
 * normalizes window.location (compatible with GitHub Pages subpaths).
 *
 * @param {string} locationId
 * @returns {string} full URL e.g. "https://user.github.io/Campus-Navigation-System/?location=library"
 */
export function buildDeepLinkURL(locationId) {
  const base = getActiveBaseURL();
  return `${base}?location=${encodeURIComponent(locationId)}`;
}

/**
 * generateQRCode(url, containerEl)
 *
 * Renders a QR code into containerEl using the qrcode.js library.
 * The library creates a <canvas> element inside containerEl.
 *
 * Returns true on success, false if the library is unavailable or
 * if an error occurs (the caller shows a fallback message).
 *
 * @param {string}      url         — the URL to encode
 * @param {HTMLElement} containerEl — the target container element
 * @returns {boolean}
 */
export function generateQRCode(url, containerEl) {
  if (!_isQRCodeLibraryReady()) {
    _showQRError(containerEl, 'qrcode.js not loaded. Check your internet connection.');
    return false;
  }

  if (!url || typeof url !== 'string' || url.trim() === '') {
    _showQRError(containerEl, 'Invalid URL provided for QR generation.');
    return false;
  }

  if (!containerEl) {
    console.error('[CampusNav:qr] generateQRCode() — no container element provided.');
    return false;
  }

  // Clear any previous content (re-generation case)
  containerEl.innerHTML = '';

  try {
    /* global QRCode */
    new QRCode(containerEl, {
      text:         url,
      width:        QR_SIZE,
      height:       QR_SIZE,
      colorDark:    QR_COLOR_DARK,
      colorLight:   QR_COLOR_LIGHT,
      correctLevel: QRCode.CorrectLevel[QR_ERROR_LEVEL]
    });
    return true;
  } catch (err) {
    console.error('[CampusNav:qr] QR code generation failed:', err.message);
    _showQRError(containerEl, 'QR generation failed. The URL may be too long.');
    return false;
  }
}

/**
 * downloadQRCode(locationName, containerEl)
 *
 * Finds the <canvas> element rendered by qrcode.js inside containerEl
 * and triggers a PNG download named "{locationName}-qr.png".
 *
 * @param {string}      locationName — building name (used as the filename)
 * @param {HTMLElement} containerEl  — the container holding the QR canvas
 * @returns {boolean} true if download was triggered, false otherwise
 */
export function downloadQRCode(locationName, containerEl) {
  if (!containerEl) return false;

  const canvas = containerEl.querySelector('canvas');
  if (!canvas) {
    console.warn('[CampusNav:qr] downloadQRCode() — no canvas found in container. QR may not have generated yet.');
    return false;
  }

  try {
    const dataURL  = canvas.toDataURL('image/png');
    const filename = _safeFilename(locationName) + '-qr.png';

    const link    = document.createElement('a');
    link.href     = dataURL;
    link.download = filename;
    link.style.display = 'none';

    document.body.appendChild(link);
    link.click();
    // Small delay before removing so mobile browsers have time to handle it
    setTimeout(() => document.body.removeChild(link), 150);

    return true;
  } catch (err) {
    console.error('[CampusNav:qr] Download failed:', err.message);
    return false;
  }
}

/* ============================================================
   PRIVATE HELPERS
   ============================================================ */

/**
 * _syncBaseURLBanner(customFeedback)
 * Updates the warning/success banner and status text in #qr-panel.
 */
function _syncBaseURLBanner(customFeedback = null) {
  const noticeEl = document.getElementById('qr-panel-notice');
  const statusEl = document.getElementById('qr-url-status');
  const active   = getActiveBaseURL();
  const isLocal  = isLocalhostURL(active);

  if (noticeEl) {
    noticeEl.classList.toggle('is-public', !isLocal);
    if (isLocal) {
      noticeEl.innerHTML =
        `⚠️ QR codes currently point to a <strong>localhost</strong> URL (<code>${_escapeHtml(active)}</code>) and will not scan on phones. Enter your deployed GitHub Pages URL below before downloading/printing.`;
    } else {
      noticeEl.innerHTML =
        `✓ Using public URL <code>${_escapeHtml(active)}</code> — QR codes below encode live campus deep links.`;
    }
  }

  if (statusEl) {
    if (customFeedback) {
      statusEl.className = `qr-url-status is-${customFeedback.type ?? 'info'}`;
      statusEl.textContent = customFeedback.message;
    } else if (isLocal) {
      statusEl.className = 'qr-url-status is-warning';
      statusEl.textContent = 'Localhost detected — enter your https:// GitHub Pages URL above to regenerate printable QR codes.';
    } else {
      statusEl.className = 'qr-url-status is-success';
      statusEl.textContent = `Active QR base URL: ${active}`;
    }
  }
}

/**
 * _openPanel(panel)
 * Slides the QR panel into view.
 */
function _openPanel(panel) {
  panel.classList.add('open');
  panel.setAttribute('aria-hidden', 'false');

  // Move focus to the close button for keyboard users
  const closeBtn = panel.querySelector('.qr-panel-close');
  if (closeBtn) requestAnimationFrame(() => closeBtn.focus());
}

/**
 * _closePanel(panel)
 * Slides the QR panel out of view.
 */
function _closePanel(panel) {
  panel.classList.remove('open');
  panel.setAttribute('aria-hidden', 'true');

  // Return focus to the open button
  const openBtn = document.getElementById('btn-qr-panel');
  if (openBtn) requestAnimationFrame(() => openBtn.focus());
}

/**
 * _populateGrid(grid, locations)
 *
 * Clears the grid and either shows an empty-state message or renders
 * one QR card per location.
 *
 * @param {HTMLElement}   grid
 * @param {Array<Object>} locations
 */
function _populateGrid(grid, locations) {
  grid.innerHTML = '';

  if (!Array.isArray(locations) || locations.length === 0) {
    grid.innerHTML = `
      <p class="empty-state-message">
        No campus locations available to generate QR codes.<br />
        <small>Add verified campus locations to <code>data/campus-data.json</code> first.</small>
      </p>`;
    return;
  }

  if (!_libraryAvailable) {
    grid.innerHTML = `
      <p class="empty-state-message">
        ⚠️ QR code library (qrcode.js) could not be loaded.<br />
        <small>Check your internet connection and reload the page.</small>
      </p>`;
    return;
  }

  const fragment = document.createDocumentFragment();

  for (const location of locations) {
    // Skip locations without a valid id or name
    if (!location.id || !location.name) {
      console.warn('[CampusNav:qr] Skipping location with missing id or name:', location);
      continue;
    }

    const card = _createQRCard(location);
    fragment.appendChild(card);
  }

  grid.appendChild(fragment);
}

/**
 * _createQRCard(location)
 *
 * Builds a single QR card element for one location.
 * The card contains:
 *   - A container div where qrcode.js renders the canvas
 *   - The building name
 *   - The encoded URL (truncated for display)
 *   - A "Download PNG" button
 *
 * @param {Object} location
 * @returns {HTMLElement}
 */
function _createQRCard(location) {
  const url = buildDeepLinkURL(location.id);

  const card = document.createElement('div');
  card.className = 'qr-card';
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', `QR code for ${_escapeHtml(location.name)}`);

  // QR canvas container
  const qrContainer = document.createElement('div');
  qrContainer.className = 'qr-code-container';
  qrContainer.setAttribute('aria-label', `QR code encoding: ${url}`);

  // Building name
  const nameEl = document.createElement('p');
  nameEl.className   = 'qr-card-name';
  nameEl.textContent = location.name;

  // Encoded URL display (truncated for readability)
  const urlEl = document.createElement('p');
  urlEl.className   = 'qr-card-url';
  urlEl.textContent = url;
  urlEl.title       = url;   // Show full URL on hover

  // Download button
  const dlBtn = document.createElement('button');
  dlBtn.className   = 'btn btn-secondary qr-card-download';
  dlBtn.textContent = '⬇ Download PNG';
  dlBtn.setAttribute('aria-label', `Download QR code for ${_escapeHtml(location.name)} as PNG`);
  dlBtn.addEventListener('click', () => {
    downloadQRCode(location.name, qrContainer);
  });

  card.appendChild(qrContainer);
  card.appendChild(nameEl);
  card.appendChild(urlEl);
  card.appendChild(dlBtn);

  // Generate the QR code into the container after the card is assembled
  // Use requestAnimationFrame so the DOM is ready before qrcode.js renders
  requestAnimationFrame(() => {
    generateQRCode(url, qrContainer);
  });

  return card;
}

/**
 * _isQRCodeLibraryReady()
 * Returns true if the global QRCode constructor is available.
 * qrcode.js is loaded via <script> tag in index.html before the module.
 *
 * @returns {boolean}
 */
function _isQRCodeLibraryReady() {
  return typeof window !== 'undefined' &&
         typeof window.QRCode === 'function';
}

/**
 * _showQRError(containerEl, message)
 * Renders an error message inside a QR container.
 */
function _showQRError(containerEl, message) {
  if (!containerEl) return;
  containerEl.innerHTML = `<p class="empty-state-message" style="font-size:0.75rem;">⚠️ ${_escapeHtml(message)}</p>`;
}

/**
 * _safeFilename(name)
 * Converts a building name to a safe, lowercase filename string.
 * e.g. "Main Academic Block" → "main-academic-block"
 *
 * @param {string} name
 * @returns {string}
 */
function _safeFilename(name) {
  return String(name ?? 'building')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    || 'building';
}

/**
 * _escapeHtml(str)
 * Minimal HTML-escape to prevent XSS.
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
