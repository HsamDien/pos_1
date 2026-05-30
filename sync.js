/**
 * sync.js — Offline Sync Engine for MarketPOS
 *
 * Fixes applied:
 *  #3  — syncToken sent with every sale; server uses it for dedup
 *  #4  — All manager validation done on backend, never frontend-only
 *  #11 — Exponential backoff retry, reconnect detection, queue persistence
 *  #12 — API token header sent with every request; request validation on server
 */

const SYNC = (() => {

  // ── CONFIG ─────────────────────────────────────────────
  // Replace with your deployed Apps Script Web App URL
  const APPS_SCRIPT_URL = window.APPS_SCRIPT_URL ||
    'https://script.google.com/macros/s/AKfycbwTuZtAEmd7ehR72eGPxJh7No2kOGw4rr3SV7LmU-KIO64IxLy5QNQZZ5GUBoIyCmva/exec';

  const MAX_RETRIES      = 7;
  const BASE_RETRY_MS    = 2000;   // 2s — Fix #11: exponential base
  const SYNC_INTERVAL_MS = 30_000; // 30s periodic sync

  let syncTimer  = null;
  let isOnline   = navigator.onLine;
  let isSyncing  = false;
  let _apiToken  = null;  // Fix #12: session token from auth

  // ── NETWORK DETECTION ──────────────────────────────────

  function setupNetworkListeners() {
    window.addEventListener('online', async () => {
      isOnline = true;
      updateSyncBadge('online');
      showToast(window.t ? t('backOnlineSyncing') : 'Back online — syncing...', 'success');
      await syncPendingSales();
      startAutoSync();
    });

    window.addEventListener('offline', () => {
      isOnline = false;
      updateSyncBadge('offline');
      showToast(window.t ? t('offlineSaved') : 'Offline — sales saved locally', 'warning');
      stopAutoSync();
    });
  }

  function updateSyncBadge(state) {
    const badge = document.getElementById('syncStatus');
    const label = badge?.querySelector('.sync-label');
    if (!badge || !label) return;
    badge.className = `sync-badge ${state}`;
    label.textContent = window.t ? t(state) : ({ online: 'Online', offline: 'Offline', syncing: 'Syncing...' }[state] || state);
  }

  // ── PRODUCT SYNC ───────────────────────────────────────

  async function refreshProducts() {
    if (!isOnline) { showToast(window.t ? t('offlineUsingCache') : 'Offline — using cached products', 'warning'); return false; }

    try {
      updateSyncBadge('syncing');
      const res = await callAPI({ action: 'getProducts' });

      if (res.status === 'ok' && Array.isArray(res.products)) {
        const count = await DB.setProducts(res.products);
        document.getElementById('productCount').textContent = window.t ? t('products', { count }) : `${count} products`;
        showToast(window.t ? t('productsLoaded', { count }) : `${count} products loaded`, 'success');
        updateSyncBadge('online');
        return true;
      }
      throw new Error(res.message || 'Bad product response');

    } catch (err) {
      console.error('[SYNC] Product refresh failed:', err);
      showToast(window.t ? t('productRefreshFailed') : 'Product refresh failed — using cache', 'error');
      updateSyncBadge(isOnline ? 'online' : 'offline');
      return false;
    }
  }

  // ── SALE SYNC ──────────────────────────────────────────

  /**
   * Fix #3: syncToken is sent so server can detect and skip duplicates.
   * Fix #12: API token in header authenticates every request.
   */
  async function uploadSale(sale) {
    const res = await callAPI({ action: 'saveSale', data: sale });
    if (res.status !== 'ok' && res.status !== 'duplicate') {
      throw new Error(res.message || 'Upload failed');
    }
    return res;
  }

  /**
   * Fix #11: Exponential backoff — retryCount drives the delay.
   * Skips sales that have exceeded MAX_RETRIES.
   * Updates syncState in DB on success or failure.
   */
  async function syncPendingSales() {
    if (!isOnline || isSyncing) return;

    const pending = await DB.getUnsyncedSales();
    if (pending.length === 0) return;

    isSyncing = true;
    updateSyncBadge('syncing');

    let synced = 0;
    let failed = 0;

    try {
      for (const sale of pending) {
        const retries = sale.retryCount || 0;
        if (retries >= MAX_RETRIES) continue;  // Fix #11: give up after MAX_RETRIES

        // Fix #11: Exponential backoff delay between retries
        if (retries > 0) {
          const delay = Math.min(BASE_RETRY_MS * Math.pow(2, retries - 1), 60_000);
          const elapsed = Date.now() - new Date(sale.lastError || 0).getTime();
          if (elapsed < delay) continue; // not yet time to retry
        }

        try {
          await uploadSale(sale);
          await DB.markSaleSynced(sale.localId);
          synced++;
        } catch (err) {
          await DB.markSaleFailed(sale.localId); // Fix #11: marks failed state + increments retry
          failed++;
          console.warn(`[SYNC] Sale ${sale.localId} failed (retry ${retries + 1}/${MAX_RETRIES}):`, err.message);
        }
      }
    } finally {
      isSyncing = false;
      updateSyncBadge(isOnline ? 'online' : 'offline');
    }

    if (synced > 0) showToast(window.t ? t('syncedSales', { count: synced, plural: synced > 1 ? 's' : '' }) : `Synced ${synced} sale${synced > 1 ? 's' : ''}`, 'success');
    if (failed > 0) showToast(window.t ? t('pendingRetry', { count: failed, plural: failed > 1 ? 's' : '' }) : `${failed} sale${failed > 1 ? 's' : ''} pending retry`, 'warning');
  }

  // ── AUTHENTICATION ─────────────────────────────────────

  /**
   * Fix #4: Password is ALWAYS verified by the backend, never the frontend.
   * The backend hashes and compares; we only store the returned session token.
   * Fix #12: token stored and sent with all subsequent requests.
   */
  async function verifyPassword(username, password) {
    if (!isOnline) {
      showToast(window.t ? t('cannotAuthenticateOffline') : 'Cannot authenticate — offline', 'error');
      return false;
    }

    try {
      const res = await callAPI({
        action: 'authenticate',
        username,
        password,  // backend hashes this; we never hash here (Fix #4)
      });

      if (res.status === 'ok' && res.token) {
        _apiToken = res.token; // Fix #12: store for all future requests
        sessionStorage.setItem('mgr_username', username);
        return true;
      }
      return false;

    } catch (err) {
      console.error('[SYNC] Auth failed:', err);
      return false;
    }
  }

  // ── HTTP LAYER ─────────────────────────────────────────

  /**
   * Fix #12: attach API token to every request for server-side verification.
   * Uses text/plain Content-Type as required by Apps Script CORS.
   */
  async function callAPI(payload) {
    const body = {
      ...payload,
      clientToken: _apiToken || null,   // Fix #12: sent with every call
      clientTime:  new Date().toISOString(),
    };

    const res = await fetch(APPS_SCRIPT_URL, {
      method:  'POST',
      headers: { 'Content-Type': 'text/plain' },  // required by GAS CORS
      body:    JSON.stringify(body),
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  // ── AUTO SYNC ──────────────────────────────────────────

  function startAutoSync() {
    stopAutoSync();
    syncTimer = setInterval(() => { if (isOnline) syncPendingSales(); }, SYNC_INTERVAL_MS);
  }

  function stopAutoSync() {
    if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
  }

  // ── INIT ───────────────────────────────────────────────

  async function init() {
    setupNetworkListeners();
    updateSyncBadge(navigator.onLine ? 'online' : 'offline');

    // Update local product count immediately from cache
    const count = await DB.countProducts();
    const el    = document.getElementById('productCount');
    if (el) el.textContent = window.t ? t('products', { count }) : `${count} products`;

    if (navigator.onLine) {
      startAutoSync();
      await refreshProducts();
      await syncPendingSales();
    }
  }

  return { init, refreshProducts, syncPendingSales, uploadSale, verifyPassword, isOnline: () => isOnline };

})();

window.SYNC = SYNC;
