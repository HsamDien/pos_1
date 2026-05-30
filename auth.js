/**
 * auth.js — Manager Authentication for MarketPOS
 *
 * Fix #4: Password validation is ALWAYS delegated to the backend (SYNC.verifyPassword).
 *         No passwords or hashes are ever evaluated client-side.
 *         Frontend only stores a session token returned by the server.
 */

const AUTH = (() => {

  let _resolveCallback = null;
  let _rejectCallback  = null;

  // ── FULL MANAGER LOGIN MODAL ───────────────────────────

  function openManagerModal() {
    resetModal('managerModal', ['managerUsername', 'managerPassword'], 'authError', 'managerPanel');
    document.getElementById('managerModal').classList.remove('hidden');
    setTimeout(() => document.getElementById('managerUsername')?.focus(), 100);
  }

  function closeManagerModal() {
    document.getElementById('managerModal').classList.add('hidden');
    document.getElementById('managerPanel').classList.add('hidden');
  }

  /**
   * Fix #4: credentials sent directly to SYNC.verifyPassword() which
   * calls the Apps Script backend. No client-side hash comparison.
   */
  async function submitManagerAuth() {
    const username = document.getElementById('managerUsername').value.trim();
    const password = document.getElementById('managerPassword').value;
    const errorEl  = document.getElementById('authError');
    const btn      = document.getElementById('authSubmitBtn');

    if (!username || !password) {
      showAuthError(errorEl, 'Username and password are required.');
      return;
    }

    setLoading(btn, 'Verifying…');

    try {
      // Fix #4: backend-only validation
      const ok = await SYNC.verifyPassword(username, password);

      if (ok) {
        errorEl.classList.add('hidden');
        document.getElementById('managerPanel').classList.remove('hidden');
        showToast(window.t ? t('welcome', { username }) : `Welcome, ${username}`, 'success');
      } else {
        showAuthError(errorEl, 'Invalid credentials. Please try again.');
        document.getElementById('managerPassword').value = '';
        document.getElementById('managerPassword').focus();
      }
    } catch (err) {
      showAuthError(errorEl, 'Verification error. Check your connection.');
    } finally {
      resetLoading(btn, 'Authenticate');
    }
  }

  // ── QUICK MANAGER PROMPT ───────────────────────────────

  /**
   * Show a modal requesting manager password for a protected action.
   * Returns a Promise<boolean>.
   */
  function requireAuth(message) {
    return new Promise((resolve, reject) => {
      _resolveCallback = resolve;
      _rejectCallback  = reject;

      const modal = document.getElementById('passwordModal');
      const msg   = document.getElementById('passwordModalMessage');
      const pw    = document.getElementById('quickPassword');
      const err   = document.getElementById('quickAuthError');

      msg.textContent = message || 'Manager authorization required.';
      pw.value        = '';
      err.classList.add('hidden');
      modal.classList.remove('hidden');
      setTimeout(() => pw.focus(), 100);
    });
  }

  function closePasswordModal(authorized = false) {
    document.getElementById('passwordModal').classList.add('hidden');
    if (_resolveCallback) {
      _resolveCallback(authorized);
      _resolveCallback = null;
      _rejectCallback  = null;
    }
  }

  /**
   * Fix #4: uses cached username + SYNC.verifyPassword (backend call).
   */
  async function submitQuickAuth() {
    const password = document.getElementById('quickPassword').value;
    const errorEl  = document.getElementById('quickAuthError');
    const btn      = document.getElementById('quickAuthBtn');

    if (!password) return;

    setLoading(btn, 'Checking…');

    try {
      const username = sessionStorage.getItem('mgr_username') || 'manager';
      const ok       = await SYNC.verifyPassword(username, password); // Fix #4

      if (ok) {
        errorEl.classList.add('hidden');
        closePasswordModal(true);
      } else {
        showAuthError(errorEl, 'Incorrect password.');
        document.getElementById('quickPassword').value = '';
        document.getElementById('quickPassword').focus();
      }
    } catch (e) {
      showAuthError(errorEl, 'Verification error. Check connection.');
    } finally {
      resetLoading(btn, 'Authorize');
    }
  }

  // ── HELPERS ────────────────────────────────────────────

  function showAuthError(el, msg) {
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function setLoading(btn, label) {
    btn.textContent = label;
    btn.disabled    = true;
  }

  function resetLoading(btn, label) {
    btn.textContent = label;
    btn.disabled    = false;
  }

  function resetModal(modalId, inputIds, errorId, panelId) {
    inputIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    document.getElementById(errorId)?.classList.add('hidden');
    document.getElementById(panelId)?.classList.add('hidden');
  }

  // ── BIND EVENTS ────────────────────────────────────────

  function bindEvents() {
    // Manager modal
    document.getElementById('openManagerBtn')?.addEventListener('click', openManagerModal);
    document.getElementById('closeManagerModal')?.addEventListener('click', closeManagerModal);
    document.getElementById('authSubmitBtn')?.addEventListener('click', submitManagerAuth);
    document.getElementById('managerPassword')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') submitManagerAuth();
    });

    // Quick auth modal
    document.getElementById('closePasswordModal')?.addEventListener('click', () => closePasswordModal(false));
    document.getElementById('quickAuthBtn')?.addEventListener('click', submitQuickAuth);
    document.getElementById('quickPassword')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') submitQuickAuth();
    });

    // Overlay click to dismiss
    document.getElementById('managerModal')?.addEventListener('click', e => {
      if (e.target.id === 'managerModal') closeManagerModal();
    });
    document.getElementById('passwordModal')?.addEventListener('click', e => {
      if (e.target.id === 'passwordModal') closePasswordModal(false);
    });
  }

  function init() { bindEvents(); }

  return { init, openManagerModal, closeManagerModal, requireAuth };

})();

window.AUTH = AUTH;
