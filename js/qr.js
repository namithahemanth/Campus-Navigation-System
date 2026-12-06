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
const QR_SIZE                = 160;        // pixels (matches .qr-code-container 160×160 preview)
const QR_EXPORT_MIN_SIZE     = 1024;       // minimum exported PNG width/height in pixels for printing
const QR_EXPORT_QUIET_MODULES = 4;         // ISO/IEC 18004 standard >= 4-module white quiet zone on all 4 sides
const QR_COLOR_DARK          = '#1a2744';  // --color-navy (on-screen preview)
const QR_COLOR_LIGHT         = '#ffffff';  // white background
const QR_EXPORT_COLOR_DARK   = '#000000';  // pure black modules for maximum print/camera contrast
const QR_EXPORT_COLOR_LIGHT  = '#ffffff';  // pure opaque white background & quiet zone
const QR_ERROR_LEVEL         = 'M';        // Medium: 15% error correction — good balance for printing
const BULK_DOWNLOAD_DELAY_MS = 180;        // Stagger delay so browsers reliably accept all 51 PNG downloads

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

/** Stores { url, qrInstance } keyed by QR preview container element for lossless PNG export. */
const _qrRecords = new WeakMap();

/** Guard against overlapping bulk download runs. */
let _isBulkDownloading = false;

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

  // ── Download All QR PNGs button ───────────────────────────────────────────
  const downloadAllBtn    = document.getElementById('btn-download-all-qr');
  const bulkStatusEl      = document.getElementById('qr-bulk-status');

  if (downloadAllBtn) {
    downloadAllBtn.disabled = !Array.isArray(locations) || locations.length === 0 || !_libraryAvailable;
    downloadAllBtn.addEventListener('click', async () => {
      if (_isBulkDownloading) return;
      _isBulkDownloading = true;
      downloadAllBtn.disabled = true;
      if (bulkStatusEl) bulkStatusEl.textContent = `Preparing ${locations.length} QR PNG files…`;

      const { succeeded, failed } = await downloadAllQRCodes(grid, ({ completed, total, currentName }) => {
        if (bulkStatusEl) {
          bulkStatusEl.textContent = `Downloading ${completed}/${total}: ${currentName}…`;
        }
      });

      _isBulkDownloading = false;
      downloadAllBtn.disabled = false;
      if (bulkStatusEl) {
        bulkStatusEl.textContent = failed === 0
          ? `✓ Downloaded all ${succeeded} high-resolution QR PNG files (1024+ px, 4-module quiet zone).`
          : `Downloaded ${succeeded} QR PNG(s); ${failed} failed.`;
      }
    });
  }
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
  containerEl.dataset.qrUrl = url;

  try {
    /* global QRCode */
    const qrInstance = new QRCode(containerEl, {
      text:         url,
      width:        QR_SIZE,
      height:       QR_SIZE,
      colorDark:    QR_COLOR_DARK,
      colorLight:   QR_COLOR_LIGHT,
      correctLevel: QRCode.CorrectLevel[QR_ERROR_LEVEL]
    });
    _qrRecords.set(containerEl, { url, qrInstance });
    return true;
  } catch (err) {
    console.error('[CampusNav:qr] QR code generation failed:', err.message);
    _showQRError(containerEl, 'QR generation failed. The URL may be too long.');
    return false;
  }
}

/**
 * getQRMatrixForContainer(containerEl, fallbackUrl)
 *
 * Extracts the exact boolean module matrix from a rendered QRCode instance's
 * `_oQRCode` model (or generates one offscreen from `fallbackUrl` if needed).
 *
 * @param {HTMLElement} containerEl
 * @param {string}      [fallbackUrl]
 * @returns {{ moduleCount: number, isDark: (r: number, c: number) => boolean } | null}
 */
export function getQRMatrixForContainer(containerEl, fallbackUrl = '') {
  const record = containerEl ? _qrRecords.get(containerEl) : null;
  let model = record?.qrInstance?._oQRCode ?? null;

  if (!model && _isQRCodeLibraryReady()) {
    const url = fallbackUrl || record?.url || containerEl?.dataset?.qrUrl || '';
    if (url) {
      const scratch = document.createElement('div');
      const tmp = new window.QRCode(scratch, {
        text:         url,
        width:        256,
        height:       256,
        colorDark:    QR_EXPORT_COLOR_DARK,
        colorLight:   QR_EXPORT_COLOR_LIGHT,
        correctLevel: window.QRCode.CorrectLevel[QR_ERROR_LEVEL]
      });
      model = tmp?._oQRCode ?? null;
    }
  }

  if (
    model &&
    typeof model.getModuleCount === 'function' &&
    typeof model.isDark === 'function'
  ) {
    const moduleCount = model.getModuleCount();
    if (moduleCount > 0) {
      return {
        moduleCount,
        isDark: (r, c) => Boolean(model.isDark(r, c))
      };
    }
  }

  return null;
}

/**
 * renderHighResQRCanvas(matrix, options)
 *
 * Draws a print-grade, crisp square canvas (>= 1024x1024 px) directly from the
 * exact QR module matrix with integer pixel module sizing, opaque pure white
 * (#ffffff) background, >= 4-module white quiet zone on all 4 sides, and solid
 * black (#000000) square modules with zero smoothing/blur.
 *
 * @param {{ moduleCount: number, isDark: (r: number, c: number) => boolean }} matrix
 * @param {Object} [options]
 * @returns {{ canvas: HTMLCanvasElement, size: number, cellPx: number, quietZoneModules: number, moduleCount: number } | null}
 */
export function renderHighResQRCanvas(matrix, options = {}) {
  if (!matrix || typeof matrix.moduleCount !== 'number' || typeof matrix.isDark !== 'function') {
    return null;
  }

  const quietZoneModules = Math.max(QR_EXPORT_QUIET_MODULES, options.quietZoneModules ?? QR_EXPORT_QUIET_MODULES);
  const minSize          = Math.max(QR_EXPORT_MIN_SIZE, options.minSize ?? QR_EXPORT_MIN_SIZE);
  const moduleCount      = matrix.moduleCount;
  const totalModules     = moduleCount + quietZoneModules * 2;
  const cellPx           = Math.ceil(minSize / totalModules);
  const size             = totalModules * cellPx;

  const canvas = document.createElement('canvas');
  canvas.width  = size;
  canvas.height = size;

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = false;

  // Opaque pure white background + 4-module quiet zone on all four sides
  ctx.fillStyle = QR_EXPORT_COLOR_LIGHT;
  ctx.fillRect(0, 0, size, size);

  // Solid black sharp square QR modules
  ctx.fillStyle = QR_EXPORT_COLOR_DARK;
  for (let row = 0; row < moduleCount; row++) {
    for (let col = 0; col < moduleCount; col++) {
      if (matrix.isDark(row, col)) {
        ctx.fillRect(
          (col + quietZoneModules) * cellPx,
          (row + quietZoneModules) * cellPx,
          cellPx,
          cellPx
        );
      }
    }
  }

  return { canvas, size, cellPx, quietZoneModules, moduleCount };
}

/**
 * exportQRCodePNGDataURL(containerEl, fallbackUrl)
 *
 * Builds a high-resolution (>= 1024x1024), pure-white quiet-zone PNG data URL
 * directly from the underlying QR matrix (falling back to nearest-neighbor
 * quiet-zone padding only if an external test mock lacks `_oQRCode`).
 *
 * @param {HTMLElement} containerEl
 * @param {string}      [fallbackUrl]
 * @returns {string|null} PNG data URL ("data:image/png;base64,...") or null
 */
export function exportQRCodePNGDataURL(containerEl, fallbackUrl = '') {
  const matrix = getQRMatrixForContainer(containerEl, fallbackUrl);
  if (matrix) {
    const rendered = renderHighResQRCanvas(matrix);
    if (rendered?.canvas && typeof rendered.canvas.toDataURL === 'function') {
      return rendered.canvas.toDataURL('image/png');
    }
  }

  // Fallback for minimal mocks without _oQRCode (nearest-neighbor upscale + 10% white quiet zone)
  const previewCanvas = containerEl?.querySelector?.('canvas');
  if (!previewCanvas) return null;

  const targetCanvas = document.createElement('canvas');
  targetCanvas.width  = QR_EXPORT_MIN_SIZE;
  targetCanvas.height = QR_EXPORT_MIN_SIZE;
  const ctx = targetCanvas.getContext?.('2d', { alpha: false });

  if (ctx && typeof ctx.drawImage === 'function') {
    const pad = Math.round(QR_EXPORT_MIN_SIZE * 0.1);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = QR_EXPORT_COLOR_LIGHT;
    ctx.fillRect(0, 0, QR_EXPORT_MIN_SIZE, QR_EXPORT_MIN_SIZE);
    ctx.drawImage(previewCanvas, pad, pad, QR_EXPORT_MIN_SIZE - pad * 2, QR_EXPORT_MIN_SIZE - pad * 2);
    return targetCanvas.toDataURL('image/png');
  }

  return typeof previewCanvas.toDataURL === 'function'
    ? previewCanvas.toDataURL('image/png')
    : null;
}

/**
 * downloadQRCode(locationName, containerEl)
 *
 * Exports a high-resolution (>= 1024x1024 px), pure black-on-white QR PNG with a
 * standard >= 4-module white quiet zone and triggers download as "{locationName}-qr.png".
 *
 * @param {string}      locationName — building name (used as the filename)
 * @param {HTMLElement} containerEl  — the container holding the QR preview
 * @returns {boolean} true if download was triggered, false otherwise
 */
export function downloadQRCode(locationName, containerEl) {
  if (!containerEl) return false;

  try {
    const dataURL = exportQRCodePNGDataURL(containerEl);
    if (!dataURL || !dataURL.startsWith('data:image/png')) {
      console.warn('[CampusNav:qr] downloadQRCode() — could not generate PNG data URL.');
      return false;
    }

    const filename = _safeFilename(locationName) + '-qr.png';
    const triggerHref = _dataURLToDownloadHref(dataURL);
    const usesBlobUrl = triggerHref.startsWith('blob:');

    const link    = document.createElement('a');
    link.href     = triggerHref;
    link.download = filename;
    link.style.display = 'none';

    document.body.appendChild(link);
    link.click();

    setTimeout(() => {
      if (link.parentNode) {
        link.parentNode.removeChild(link);
      } else if (typeof document.body.removeChild === 'function') {
        try { document.body.removeChild(link); } catch { /* ignore */ }
      }
      if (usesBlobUrl && typeof URL?.revokeObjectURL === 'function') {
        URL.revokeObjectURL(triggerHref);
      }
    }, 1000);

    return true;
  } catch (err) {
    console.error('[CampusNav:qr] Download failed:', err.message);
    return false;
  }
}

/**
 * downloadAllQRCodes(gridEl, onProgress)
 *
 * Sequentially triggers crisp PNG downloads for every rendered destination card
 * inside `#qr-grid`, staggered cleanly so browsers do not drop bulk files.
 *
 * @param {HTMLElement} gridEl
 * @param {Function}    [onProgress]
 * @returns {Promise<{ total: number, succeeded: number, failed: number }>}
 */
export async function downloadAllQRCodes(gridEl = document.getElementById('qr-grid'), onProgress) {
  if (!gridEl) return { total: 0, succeeded: 0, failed: 0 };

  const cards = [...(gridEl.children ?? [])].filter(
    card => card?.classList?.contains?.('qr-card') || card?.dataset?.locationName
  );

  let succeeded = 0;
  let failed    = 0;
  const total   = cards.length;

  for (let i = 0; i < total; i++) {
    const card = cards[i];
    const name = card.dataset?.locationName || card.querySelector?.('.qr-card-name')?.textContent || `location-${i + 1}`;
    const qrContainer = card.dataset?.qrContainerRef || card.querySelector?.('.qr-code-container') || card.children?.[0];

    const ok = downloadQRCode(name, qrContainer);
    if (ok) succeeded++;
    else failed++;

    onProgress?.({ completed: i + 1, total, currentName: name, ok });

    if (i < total - 1) {
      await new Promise(resolve => setTimeout(resolve, BULK_DOWNLOAD_DELAY_MS));
    }
  }

  return { total, succeeded, failed };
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
  card.dataset.locationId   = location.id;
  card.dataset.locationName = location.name;
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', `QR code for ${_escapeHtml(location.name)}`);

  // QR canvas container
  const qrContainer = document.createElement('div');
  qrContainer.className = 'qr-code-container';
  qrContainer.dataset.qrUrl = url;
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
 * _dataURLToDownloadHref(dataURL)
 * Converts a PNG data URL to a Blob object URL when supported so bulk and
 * large PNG downloads remain reliable across mobile & desktop browsers.
 *
 * @param {string} dataURL
 * @returns {string}
 */
function _dataURLToDownloadHref(dataURL) {
  if (typeof Blob !== 'function' || typeof URL?.createObjectURL !== 'function' || typeof atob !== 'function') {
    return dataURL;
  }
  try {
    const base64 = dataURL.split(',')[1];
    if (!base64) return dataURL;
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
  } catch {
    return dataURL;
  }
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
