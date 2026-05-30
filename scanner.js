/**
 * scanner.js — Barcode Scanner Module for MarketPOS
 *
 * Fix #10: Camera scanner has debounce + lastScannedCode + cooldown timer
 *          to prevent duplicate scans from the same barcode held in frame.
 */

const SCANNER = (() => {

  let html5QrScanner  = null;
  let cameraActive    = false;
  let onScanCallback  = null;

  // Fix #10: dedup state
  const SCAN_COOLDOWN_MS = 1500;
  let _lastCode = '';
  let _lastTime = 0;

  // ── USB / KEYBOARD SCANNER ────────────────────────────
  // Standard USB barcode scanners emulate a keyboard and fire Enter.
  // No WebUSB, no drivers — works offline.

  function setupKeyboardScanner() {
    const barcodeInput = document.getElementById('barcodeInput');
    if (!barcodeInput) return;

    // Re-focus barcode field when clicking non-interactive areas of cart
    document.querySelector('.cart-panel')?.addEventListener('click', (e) => {
      if (!e.target.closest('button, input, select, a')) {
        barcodeInput.focus();
      }
    });

    // Redirect stray keypresses to the barcode field
    document.addEventListener('keydown', (e) => {
      if (document.querySelector('.modal-overlay:not(.hidden)')) return;
      if (document.activeElement?.tagName === 'INPUT') return;
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        barcodeInput.focus();
      }
    });

    // Submit on Enter
    barcodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const value = barcodeInput.value.trim();
        if (value) { triggerScan(value); barcodeInput.value = ''; }
      }
    });

    // Manual search button
    document.getElementById('manualSearchBtn')?.addEventListener('click', () => {
      const value = barcodeInput.value.trim();
      if (value) { triggerScan(value); barcodeInput.value = ''; }
    });
  }

  // ── CAMERA SCANNER ────────────────────────────────────

  async function startCamera() {
    const container = document.getElementById('cameraContainer');
    if (!container) return;

    if (!window.Html5Qrcode) {
      showToast(window.t ? t('cameraLibraryMissing') : 'Camera library not loaded', 'error');
      return;
    }

    container.classList.remove('hidden');

    if (html5QrScanner) {
      try { await html5QrScanner.stop(); } catch (_) {}
      html5QrScanner = null;
    }

    try {
      html5QrScanner = new Html5Qrcode('qr-reader');

      const config = {
        fps: 12,
        qrbox: { width: 280, height: 120 },
        aspectRatio: 2.0,
        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.QR_CODE,
        ],
      };

      await html5QrScanner.start(
        { facingMode: 'environment' },
        config,
        handleCameraScan,  // Fix #10: goes through dedup layer
        () => {}           // ignore per-frame decode failures
      );

      cameraActive = true;
      showToast(window.t ? t('cameraActive') : 'Camera scanner active', 'success');

    } catch (err) {
      container.classList.add('hidden');
      cameraActive = false;

      if (err?.message?.includes('ermission')) {
        showToast(window.t ? t('cameraPermissionDenied') : 'Camera permission denied — use USB scanner', 'error');
      } else {
        showToast(window.t ? t('cameraUnavailable') : 'Camera unavailable — use USB scanner', 'warning');
      }
      console.warn('[SCANNER] Camera error:', err);
    }
  }

  async function stopCamera() {
    document.getElementById('cameraContainer')?.classList.add('hidden');
    if (html5QrScanner) {
      try { await html5QrScanner.stop(); } catch (_) {}
      html5QrScanner = null;
    }
    cameraActive = false;
    showToast(window.t ? t('cameraStopped') : 'Camera stopped', 'warning');
    document.getElementById('barcodeInput')?.focus();
  }

  /**
   * Fix #10: Debounce — same barcode within SCAN_COOLDOWN_MS is silently ignored.
   * Different barcode resets the cooldown immediately.
   */
  function handleCameraScan(decodedText) {
    const now = Date.now();
    const isSameCode  = decodedText === _lastCode;
    const isTooSoon   = (now - _lastTime) < SCAN_COOLDOWN_MS;

    if (isSameCode && isTooSoon) return; // Fix #10: suppress duplicate

    _lastCode = decodedText;
    _lastTime = now;
    triggerScan(decodedText);
  }

  // ── INTERNAL TRIGGER ─────────────────────────────────

  function triggerScan(barcode) {
    if (typeof onScanCallback === 'function') {
      onScanCallback(barcode.trim());
    }
  }

  // ── CAMERA TOGGLE ─────────────────────────────────────

  function bindCameraToggle() {
    const toggleBtn = document.getElementById('toggleCameraBtn');
    const stopBtn   = document.getElementById('stopCameraBtn');

    toggleBtn?.addEventListener('click', async () => {
      if (cameraActive) {
        await stopCamera();
        if (toggleBtn) toggleBtn.textContent = '📷 Camera';
      } else {
        await startCamera();
        if (toggleBtn) toggleBtn.textContent = '🛑 Stop';
      }
    });

    stopBtn?.addEventListener('click', async () => {
      await stopCamera();
      const tb = document.getElementById('toggleCameraBtn');
      if (tb) tb.textContent = '📷 Camera';
    });
  }

  // ── INIT ──────────────────────────────────────────────

  function init(callback) {
    onScanCallback = callback;
    setupKeyboardScanner();
    bindCameraToggle();
    setTimeout(() => document.getElementById('barcodeInput')?.focus(), 300);
  }

  return { init };

})();

window.SCANNER = SCANNER;
