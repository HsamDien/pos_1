/**
 * app.js — Main POS Application Logic
 * MarketPOS — Supermarket Point of Sale
 *
 * Fixes applied:
 *  #1  — No inline onclick; all events use addEventListener + data-* attributes
 *  #3  — UUID syncToken per sale for server-side dedup
 *  #7  — Timestamps, syncState, version on every record
 *  #9  — Correct padStart(2,'0') for month and day formatting
 */

// ═══════════════════════════════════════════
// STATE
// ═══════════════════════════════════════════

const STATE = {
  cart: [],
  invoiceCounter: 1,
  currentInvoiceId: null,
  paymentMethod: 'cash',
  discount: 0,
  suspendedInvoices: [],
  language: localStorage.getItem('marketpos_lang') || 'en',
  keypadTarget: 'cashTendered',
};

const I18N = {
  en: {
    appTitle: 'MarketPOS — Smart Supermarket Point of Sale',
    installPrompt: '📲 Install MarketPOS for offline use',
    install: 'Install',
    online: 'Online',
    offline: 'Offline',
    syncing: 'Syncing...',
    switchLanguage: 'Switch language',
    refreshProducts: 'Refresh product catalog',
    managerPanel: 'Manager panel',
    cashier1: 'Cashier 1',
    invoice: 'INVOICE',
    hold: '⏸ Hold',
    suspendInvoice: 'Suspend invoice',
    void: '✕ Void',
    voidInvoice: 'Void invoice',
    product: 'Product',
    qty: 'Qty',
    price: 'Price',
    total: 'Total',
    cartEmpty: 'Cart is empty',
    cartHint: 'Scan a barcode or search for a product',
    subtotal: 'Subtotal',
    discount: 'Discount',
    totalUpper: 'TOTAL',
    cash: '💵 Cash',
    card: '💳 Card',
    mobile: '📱 Mobile',
    cashTendered: 'Cash Tendered',
    change: 'Change:',
    completeSale: 'COMPLETE SALE',
    scanEnterBarcode: 'Scan / Enter Barcode',
    camera: '📷 Camera',
    stopCamera: 'Stop Camera',
    scanPlaceholder: 'Scan or type barcode...',
    productSearch: 'Product Search',
    searchPlaceholder: 'Search by name or barcode...',
    heldInvoices: 'Held Invoices',
    noHeldInvoices: 'No held invoices',
    managerAccess: '⚙ Manager Access',
    username: 'Username',
    managerPlaceholder: 'manager',
    password: 'Password',
    invalidCredentials: 'Invalid credentials. Please try again.',
    authenticate: 'Authenticate',
    editInvoice: '✏ Edit Current Invoice',
    salesReport: '📊 Sales Report',
    manageProducts: '📦 Manage Products',
    voidInvoiceAction: '🗑 Void Invoice',
    managerRequired: '🔒 Manager Required',
    managerAuthRequired: 'This action requires manager authorization.',
    incorrectPassword: 'Incorrect password.',
    authorize: 'Authorize',
    saleComplete: 'Sale Complete!',
    print: '🖨 Print',
    newSale: 'New Sale →',
    cartIsEmpty: 'Cart is empty',
    insufficientCash: 'Insufficient cash tendered',
    onlyInStock: 'Only {stock} in stock for {name}',
    productNotFound: 'Product not found',
    added: 'Added: {name}',
    noProductsFound: 'No products found',
    held: 'Held: {invoiceId}',
    restored: 'Restored: {invoiceId}',
    invoiceNotFound: 'Invoice not found',
    removeFromCart: 'Remove "{name}" from cart?',
    voidCurrentInvoice: 'Void the current invoice? This cannot be undone.',
    marketposInstalled: 'MarketPOS installed!',
    products: '{count} products',
    restore: 'Restore',
    thankYou: 'Thank you for shopping with us!',
    keyClear: 'C',
    keypadLabel: 'Number keypad',
    typeToSearchProducts: 'Type to search products...',
    notFound: 'Not found: {barcode}',
    removed: 'Removed: {name}',
    invoiceVoided: 'Invoice voided',
    backOnlineSyncing: '🌐 Back online — syncing...',
    offlineSaved: '📴 Offline — sales saved locally',
    offlineUsingCache: 'Offline — using cached products',
    productsLoaded: '✅ {count} products loaded',
    productRefreshFailed: '⚠ Product refresh failed — using cache',
    syncedSales: '✅ Synced {count} sale{plural}',
    pendingRetry: '⚠ {count} sale{plural} pending retry',
    cannotAuthenticateOffline: 'Cannot authenticate — offline',
    welcome: '✅ Welcome, {username}',
    cameraLibraryMissing: 'Camera library not loaded',
    cameraActive: '📷 Camera scanner active',
    cameraPermissionDenied: 'Camera permission denied — use USB scanner',
    cameraUnavailable: 'Camera unavailable — use USB scanner',
    cameraStopped: 'Camera stopped',
  },
  ar: {
    appTitle: 'ماركت POS — نظام نقطة بيع للسوبرماركت',
    installPrompt: '📲 ثبّت MarketPOS للعمل بدون إنترنت',
    install: 'تثبيت',
    online: 'متصل',
    offline: 'غير متصل',
    syncing: 'تتم المزامنة...',
    switchLanguage: 'تغيير اللغة',
    refreshProducts: 'تحديث قائمة المنتجات',
    managerPanel: 'لوحة المدير',
    cashier1: 'الكاشير 1',
    invoice: 'الفاتورة',
    hold: '⏸ تعليق',
    suspendInvoice: 'تعليق الفاتورة',
    void: '✕ إلغاء',
    voidInvoice: 'إلغاء الفاتورة',
    product: 'المنتج',
    qty: 'الكمية',
    price: 'السعر',
    total: 'الإجمالي',
    cartEmpty: 'السلة فارغة',
    cartHint: 'امسح الباركود أو ابحث عن منتج',
    subtotal: 'المجموع الفرعي',
    discount: 'الخصم',
    totalUpper: 'الإجمالي',
    cash: '💵 نقدي',
    card: '💳 بطاقة',
    mobile: '📱 موبايل',
    cashTendered: 'المبلغ المدفوع',
    change: 'الباقي:',
    completeSale: 'إتمام البيع',
    scanEnterBarcode: 'مسح / إدخال الباركود',
    camera: '📷 الكاميرا',
    stopCamera: 'إيقاف الكاميرا',
    scanPlaceholder: 'امسح أو اكتب الباركود...',
    productSearch: 'بحث المنتجات',
    searchPlaceholder: 'ابحث بالاسم أو الباركود...',
    heldInvoices: 'الفواتير المعلقة',
    noHeldInvoices: 'لا توجد فواتير معلقة',
    managerAccess: '⚙ دخول المدير',
    username: 'اسم المستخدم',
    managerPlaceholder: 'manager',
    password: 'كلمة المرور',
    invalidCredentials: 'بيانات الدخول غير صحيحة. حاول مرة أخرى.',
    authenticate: 'تسجيل الدخول',
    editInvoice: '✏ تعديل الفاتورة الحالية',
    salesReport: '📊 تقرير المبيعات',
    manageProducts: '📦 إدارة المنتجات',
    voidInvoiceAction: '🗑 إلغاء الفاتورة',
    managerRequired: '🔒 مطلوب المدير',
    managerAuthRequired: 'هذا الإجراء يحتاج موافقة المدير.',
    incorrectPassword: 'كلمة المرور غير صحيحة.',
    authorize: 'تفويض',
    saleComplete: 'تم البيع!',
    print: '🖨 طباعة',
    newSale: 'بيع جديد ←',
    cartIsEmpty: 'السلة فارغة',
    insufficientCash: 'المبلغ المدفوع غير كاف',
    onlyInStock: 'المتوفر فقط {stock} من {name}',
    productNotFound: 'المنتج غير موجود',
    added: 'تمت الإضافة: {name}',
    noProductsFound: 'لا توجد منتجات',
    held: 'تم التعليق: {invoiceId}',
    restored: 'تمت الاستعادة: {invoiceId}',
    invoiceNotFound: 'الفاتورة غير موجودة',
    removeFromCart: 'حذف "{name}" من السلة؟',
    voidCurrentInvoice: 'إلغاء الفاتورة الحالية؟ لا يمكن التراجع عن ذلك.',
    marketposInstalled: 'تم تثبيت MarketPOS!',
    products: '{count} منتج',
    restore: 'استعادة',
    thankYou: 'شكراً لتسوقكم معنا!',
    keyClear: 'مسح',
    keypadLabel: 'لوحة الأرقام',
    typeToSearchProducts: 'اكتب للبحث عن المنتجات...',
    notFound: 'غير موجود: {barcode}',
    removed: 'تم الحذف: {name}',
    invoiceVoided: 'تم إلغاء الفاتورة',
    backOnlineSyncing: '🌐 عاد الاتصال — تتم المزامنة...',
    offlineSaved: '📴 غير متصل — سيتم حفظ المبيعات محلياً',
    offlineUsingCache: 'غير متصل — استخدام المنتجات المحفوظة',
    productsLoaded: '✅ تم تحميل {count} منتج',
    productRefreshFailed: '⚠ فشل تحديث المنتجات — استخدام النسخة المحفوظة',
    syncedSales: '✅ تمت مزامنة {count} عملية بيع',
    pendingRetry: '⚠ {count} عملية بيع بانتظار إعادة المحاولة',
    cannotAuthenticateOffline: 'لا يمكن تسجيل الدخول بدون اتصال',
    welcome: '✅ أهلاً، {username}',
    cameraLibraryMissing: 'مكتبة الكاميرا غير محملة',
    cameraActive: '📷 ماسح الكاميرا يعمل',
    cameraPermissionDenied: 'تم رفض إذن الكاميرا — استخدم ماسح USB',
    cameraUnavailable: 'الكاميرا غير متاحة — استخدم ماسح USB',
    cameraStopped: 'تم إيقاف الكاميرا',
  },
};

// ═══════════════════════════════════════════
// UTILITIES
// ═══════════════════════════════════════════

function formatCurrency(n) {
  return '$' + Number(n || 0).toFixed(2);
}

function t(key, vars = {}) {
  const table = I18N[STATE.language] || I18N.en;
  const fallback = I18N.en[key] || key;
  return String(table[key] || fallback).replace(/\{(\w+)\}/g, (_, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : `{${name}}`
  );
}

function applyLanguage(lang = STATE.language) {
  STATE.language = I18N[lang] ? lang : 'en';
  localStorage.setItem('marketpos_lang', STATE.language);

  document.documentElement.lang = STATE.language;
  document.documentElement.dir = STATE.language === 'ar' ? 'rtl' : 'ltr';
  document.title = t('appTitle');

  document.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder));
  });
  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    el.setAttribute('title', t(el.dataset.i18nTitle));
  });
  document.querySelectorAll('[data-i18n-aria-label]').forEach(el => {
    el.setAttribute('aria-label', t(el.dataset.i18nAriaLabel));
  });

  const toggle = document.getElementById('languageToggleBtn');
  if (toggle) {
    toggle.textContent = STATE.language === 'ar' ? 'EN' : 'ع';
    toggle.setAttribute('aria-label', t('switchLanguage'));
  }

  const syncLabel = document.querySelector('#syncStatus .sync-label');
  const syncBadge = document.getElementById('syncStatus');
  if (syncLabel && syncBadge) {
    const state = ['online', 'offline', 'syncing'].find(s => syncBadge.classList.contains(s)) || 'online';
    syncLabel.textContent = t(state);
  }

  const productCount = document.getElementById('productCount');
  const count = productCount?.textContent.match(/\d+/)?.[0];
  if (productCount && count) productCount.textContent = t('products', { count });
}

function toggleLanguage() {
  applyLanguage(STATE.language === 'ar' ? 'en' : 'ar');
  startClock();
  renderCart();
  loadSuspendedInvoices();
}

window.t = t;
window.applyLanguage = applyLanguage;

/** Cryptographically secure UUID v4 — Fix #3 */
function generateUUID() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, c =>
    (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)
  );
}

/**
 * Generate human-readable invoice ID.
 * Fix #9: month and day use padStart(2, '0').
 */
function generateInvoiceId(counter) {
  const now = new Date();
  const y   = now.getFullYear();
  const m   = String(now.getMonth() + 1).padStart(2, '0');  // Fix #9
  const d   = String(now.getDate()).padStart(2, '0');        // Fix #9
  const seq = String(counter).padStart(4, '0');
  return `INV-${y}${m}${d}-${seq}`;
}

/** Escape untrusted strings before inserting into innerHTML */
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'info', duration = 3500) {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  // Fix #1: use textContent, never innerHTML for user-supplied data
  const icons = { success: '✅', error: '❌', warning: '⚠', info: 'ℹ' };
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;

  const iconEl = document.createElement('span');
  iconEl.textContent = icons[type] || '';
  const msgEl = document.createElement('span');
  msgEl.textContent = message;
  toast.appendChild(iconEl);
  toast.appendChild(msgEl);
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.transition = '0.3s';
    toast.style.opacity    = '0';
    toast.style.transform  = 'translateX(20px)';
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

window.showToast = showToast;

// ═══════════════════════════════════════════
// CART OPERATIONS
// ═══════════════════════════════════════════

function getCartItem(barcode) {
  return STATE.cart.find(i => i.barcode === barcode);
}

function addToCart(product, qty = 1) {
  if (!product?.barcode) return;
  const existing = getCartItem(product.barcode);
  const stock = Number.parseInt(product.stock, 10);
  const currentQty = existing ? existing.qty : 0;

  if (Number.isFinite(stock) && stock >= 0 && currentQty + qty > stock) {
    showToast(t('onlyInStock', { stock, name: product.name }), 'warning');
    return;
  }

  if (existing) {
    existing.qty += qty;
    renderCart();
    highlightRow(product.barcode);
    showToast(`+${qty} × ${product.name}`, 'success', 1500);
  } else {
    STATE.cart.push({
      barcode:  String(product.barcode),
      name:     String(product.name),
      price:    Number(product.price) || 0,
      category: String(product.category || ''),
      stock:    Number.isFinite(stock) ? stock : null,
      qty,
    });
    renderCart();
    showToast(t('added', { name: product.name }), 'success', 1500);
  }
  updateTotals();
  document.getElementById('barcodeInput')?.focus();
}

function removeFromCart(barcode) {
  STATE.cart = STATE.cart.filter(i => i.barcode !== barcode);
  renderCart();
  updateTotals();
}

function updateQty(barcode, delta) {
  const item = getCartItem(barcode);
  if (!item) return;
  if (delta > 0 && Number.isFinite(item.stock) && item.qty + delta > item.stock) {
    showToast(t('onlyInStock', { stock: item.stock, name: item.name }), 'warning');
    return;
  }
  item.qty = Math.max(0, item.qty + delta);
  if (item.qty === 0) removeFromCart(barcode);
  else { renderCart(); updateTotals(); }
}

function clearCart() {
  STATE.cart     = [];
  STATE.discount = 0;
  const di = document.getElementById('discountInput');
  if (di) di.value = '';
  renderCart();
  updateTotals();
}

// ─── TOTALS ───────────────────────────────

function calcTotals() {
  const subtotal    = STATE.cart.reduce((s, i) => s + i.price * i.qty, 0);
  const discountAmt = subtotal * (STATE.discount / 100);
  const total       = subtotal - discountAmt;
  return { subtotal, discountAmt, total };
}

function updateTotals() {
  const { subtotal, discountAmt, total } = calcTotals();
  document.getElementById('subtotalDisplay').textContent = formatCurrency(subtotal);
  document.getElementById('discountDisplay').textContent = `-${formatCurrency(discountAmt)}`;
  document.getElementById('totalDisplay').textContent    = formatCurrency(total);
  document.getElementById('checkoutTotal').textContent   = formatCurrency(total);
  updateChange();
}

function updateChange() {
  const { total }  = calcTotals();
  const tendered   = parseFloat(document.getElementById('cashTendered').value) || 0;
  const change     = tendered - total;
  const el         = document.getElementById('changeDisplay');
  el.textContent   = formatCurrency(Math.max(0, change));
  el.style.color   = change >= 0 ? 'var(--success)' : 'var(--danger)';
}

function setKeypadTarget(id) {
  if (!document.getElementById(id)) return;
  STATE.keypadTarget = id;
  document.querySelectorAll('.cash-field, .discount-wrap').forEach(el =>
    el.classList.toggle('keypad-active', el.querySelector(`#${CSS.escape(id)}`))
  );
}

function applyKeypadInput(key) {
  const input = document.getElementById(STATE.keypadTarget) || document.getElementById('cashTendered');
  if (!input) return;

  let value = input.value || '';
  if (key === 'clear') value = '';
  else if (key === 'back') value = value.slice(0, -1);
  else if (key === '.') {
    if (!value.includes('.')) value = value ? `${value}.` : '0.';
  } else {
    value = value === '0' ? key : `${value}${key}`;
  }

  if (input.id === 'discountInput') {
    const n = Math.min(100, Math.max(0, parseFloat(value) || 0));
    input.value = value === '' ? '' : String(n);
    STATE.discount = n;
    updateTotals();
  } else {
    input.value = value;
    updateChange();
  }
  input.focus();
}

// ─── RENDER CART ──────────────────────────
// Fix #1: no inline onclick — build DOM nodes, use data-* + event delegation

function renderCart() {
  const tbody = document.getElementById('cartBody');
  const empty = document.getElementById('cartEmpty');

  if (STATE.cart.length === 0) {
    tbody.replaceChildren();
    empty.style.display  = 'flex';
    return;
  }
  empty.style.display = 'none';
  tbody.replaceChildren();

  const frag = document.createDocumentFragment();
  STATE.cart.forEach((item, idx) => {
    const tr = document.createElement('tr');
    tr.dataset.barcode = item.barcode;

    const rowNum = document.createElement('td');
    rowNum.className = 'row-num';
    rowNum.textContent = String(idx + 1);

    const productCell = document.createElement('td');
    const name = document.createElement('span');
    name.className = 'product-name-cell';
    name.textContent = item.name;
    const barcode = document.createElement('span');
    barcode.className = 'product-barcode';
    barcode.textContent = item.barcode;
    productCell.append(name, barcode);

    const qtyCell = document.createElement('td');
    const qtyControls = document.createElement('div');
    qtyControls.className = 'qty-controls';
    const decBtn = document.createElement('button');
    decBtn.className = 'qty-btn';
    decBtn.dataset.action = 'dec';
    decBtn.dataset.barcode = item.barcode;
    decBtn.setAttribute('aria-label', 'Decrease');
    decBtn.textContent = '-';
    const qtyValue = document.createElement('span');
    qtyValue.className = 'qty-value';
    qtyValue.textContent = String(item.qty);
    const incBtn = document.createElement('button');
    incBtn.className = 'qty-btn';
    incBtn.dataset.action = 'inc';
    incBtn.dataset.barcode = item.barcode;
    incBtn.setAttribute('aria-label', 'Increase');
    incBtn.textContent = '+';
    qtyControls.append(decBtn, qtyValue, incBtn);
    qtyCell.appendChild(qtyControls);

    const priceCell = document.createElement('td');
    priceCell.className = 'price-cell';
    priceCell.textContent = formatCurrency(item.price);

    const totalCell = document.createElement('td');
    totalCell.className = 'total-cell';
    totalCell.textContent = formatCurrency(item.price * item.qty);

    const actionCell = document.createElement('td');
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'delete-btn';
    deleteBtn.dataset.action = 'delete';
    deleteBtn.dataset.barcode = item.barcode;
    deleteBtn.title = 'Remove item';
    deleteBtn.textContent = 'x';
    actionCell.appendChild(deleteBtn);

    tr.append(rowNum, productCell, qtyCell, priceCell, totalCell, actionCell);
    frag.appendChild(tr);
  });
  tbody.appendChild(frag);
}

function highlightRow(barcode) {
  const row = document.querySelector(`tr[data-barcode="${CSS.escape(barcode)}"]`);
  if (row) { row.classList.remove('highlight'); void row.offsetWidth; row.classList.add('highlight'); }
}

// Fix #1: single delegated listener on tbody — no per-row listeners
function setupCartDelegation() {
  const tbody = document.getElementById('cartBody');
  tbody.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, barcode } = btn.dataset;
    if (action === 'inc')    updateQty(barcode, +1);
    if (action === 'dec')    updateQty(barcode, -1);
    if (action === 'delete') await protectedDelete(barcode);
  });
}

// ═══════════════════════════════════════════
// BARCODE SCAN HANDLER
// ═══════════════════════════════════════════

async function handleScan(barcode) {
  barcode = String(barcode).trim();
  if (!barcode) return;

  // Fix #2 (db.js): O(1) primary-key lookup — no getAll()
  const product = await DB.getProductByBarcode(barcode);

  if (product) {
    addToCart(product);
  } else {
    showToast(`❓ ${t('notFound', { barcode })}`, 'error');
    const input = document.getElementById('barcodeInput');
    if (input) {
      input.style.borderColor = 'var(--danger)';
      setTimeout(() => { input.style.borderColor = ''; }, 800);
    }
  }
}

// ═══════════════════════════════════════════
// PRODUCT SEARCH
// ═══════════════════════════════════════════

let _searchDebounce = null;

function setupProductSearch() {
  const input = document.getElementById('productSearch');
  input?.addEventListener('input', () => {
    clearTimeout(_searchDebounce);
    _searchDebounce = setTimeout(() => renderSearchResults(input.value), 200);
  });
}

async function renderSearchResults(query) {
  const results   = await DB.searchProducts(query);
  const container = document.getElementById('searchResults');
  if (!container) return;

  // Fix #1: build DOM nodes, never inject product data via innerHTML
  container.replaceChildren();

  if (results.length === 0) {
    const p = document.createElement('p');
    p.style.cssText = 'color:var(--text-3);font-size:12px;text-align:center;padding:20px;';
    p.textContent   = query ? t('noProductsFound') : t('typeToSearchProducts');
    container.appendChild(p);
    return;
  }

  results.forEach(product => {
    const div  = document.createElement('div');
    div.className = 'search-result-item';

    const info = document.createElement('div');
    info.className = 'sri-info';

    const name = document.createElement('div');
    name.className   = 'sri-name';
    name.textContent = product.name;

    const bc = document.createElement('div');
    bc.className   = 'sri-barcode';
    bc.textContent = product.barcode;

    info.appendChild(name);
    info.appendChild(bc);

    const price = document.createElement('div');
    price.className   = 'sri-price';
    price.textContent = formatCurrency(product.price);

    const addBtn = document.createElement('button');
    addBtn.className   = 'sri-add-btn';
    addBtn.textContent = '+';
    addBtn.setAttribute('aria-label', `Add ${product.name}`);

    div.appendChild(info);
    div.appendChild(price);
    div.appendChild(addBtn);

    // Fix #1: addEventListener — no onclick attribute
    div.addEventListener('click', () => addToCart(product));
    container.appendChild(div);
  });
}

// ═══════════════════════════════════════════
// SUSPENDED INVOICES
// ═══════════════════════════════════════════

async function suspendCurrentInvoice() {
  if (STATE.cart.length === 0) { showToast(t('cartIsEmpty'), 'warning'); return; }

  const { subtotal, discountAmt, total } = calcTotals();
  const now = new Date().toISOString();

  const invoice = {
    invoiceId:  STATE.currentInvoiceId,
    syncToken:  generateUUID(),              // Fix #3
    items:      STATE.cart.map(i => ({ ...i })),
    subtotal,
    discountAmt,
    discount:   STATE.discount,
    total,
    status:     'suspended',
    createdAt:  now,                         // Fix #7
    updatedAt:  now,
    version:    1,                           // Fix #7
  };

  await DB.suspendInvoice(invoice);
  clearCart();
  advanceInvoice();
  await loadSuspendedInvoices();
  showToast(t('held', { invoiceId: invoice.invoiceId }), 'warning');
}

async function restoreSuspendedInvoice(invoiceId) {
  if (STATE.cart.length > 0) {
    if (!window.confirm('Suspend current cart and restore this one?')) return;
    await suspendCurrentInvoice();
  }

  const invoice = await DB.getSuspendedInvoice(invoiceId);
  if (!invoice) { showToast(t('invoiceNotFound'), 'error'); return; }

  STATE.cart             = invoice.items.map(i => ({ ...i }));
  STATE.discount         = invoice.discount || 0;
  STATE.currentInvoiceId = invoice.invoiceId;

  const di = document.getElementById('discountInput');
  if (di) di.value = STATE.discount || '';

  await DB.removeSuspendedInvoice(invoiceId);
  renderCart();
  updateTotals();
  await loadSuspendedInvoices();
  document.getElementById('invoiceNumber').textContent = invoiceId;
  showToast(t('restored', { invoiceId }), 'success');
}

async function loadSuspendedInvoices() {
  const invoices = await DB.getSuspendedInvoices();
  STATE.suspendedInvoices = invoices;

  const list  = document.getElementById('suspendedList');
  const count = document.getElementById('suspendedCount');
  if (count) count.textContent = invoices.length;

  // Fix #1: build DOM, no innerHTML with invoice data
  list.replaceChildren();
  if (invoices.length === 0) {
    const p = document.createElement('p');
    p.className   = 'no-suspended';
    p.textContent = t('noHeldInvoices');
    list.appendChild(p);
    return;
  }

  invoices.forEach(inv => {
    const div = document.createElement('div');
    div.className = 'suspended-item';

    const info = document.createElement('div');
    info.className = 'suspended-info';

    const idEl = document.createElement('div');
    idEl.className   = 'suspended-id';
    idEl.textContent = inv.invoiceId;

    const meta = document.createElement('div');
    meta.className   = 'suspended-meta';
    meta.textContent = `${inv.items?.length || 0} items · ${new Date(inv.createdAt).toLocaleTimeString()}`;

    const totEl = document.createElement('div');
    totEl.className   = 'suspended-total';
    totEl.textContent = formatCurrency(inv.total);

    const btn = document.createElement('button');
    btn.className   = 'suspended-restore';
    btn.textContent = t('restore');
    // Fix #1: addEventListener
    btn.addEventListener('click', () => restoreSuspendedInvoice(inv.invoiceId));

    info.appendChild(idEl);
    info.appendChild(meta);
    div.appendChild(info);
    div.appendChild(totEl);
    div.appendChild(btn);
    list.appendChild(div);
  });
}

// ═══════════════════════════════════════════
// CHECKOUT
// Fix #3: UUID syncToken ensures server-side dedup even on retry
// Fix #7: syncState + version on every sale record
// ═══════════════════════════════════════════

async function processCheckout() {
  if (STATE.cart.length === 0) { showToast(t('cartIsEmpty'), 'warning'); return; }

  const { subtotal, discountAmt, total } = calcTotals();
  const tendered = parseFloat(document.getElementById('cashTendered').value) || 0;

  if (STATE.paymentMethod === 'cash' && tendered < total) {
    showToast(t('insufficientCash'), 'error');
    return;
  }

  const stockCheck = await DB.validateStock(STATE.cart);
  if (!stockCheck.ok) {
    showToast(stockCheck.message, 'error');
    return;
  }

  const now = new Date().toISOString();

  const saleData = {
    syncToken:     generateUUID(),   // Fix #3: server checks this for dedup
    invoiceId:     STATE.currentInvoiceId,
    date:          now,
    createdAt:     now,              // Fix #7
    syncState:     'pending',        // Fix #7: pending | synced | failed
    version:       1,                // Fix #7: conflict resolution
    items: STATE.cart.map(i => ({
      barcode: i.barcode,
      name:    i.name,
      qty:     i.qty,
      price:   i.price,
      total:   i.price * i.qty,
    })),
    subtotal,
    discount:      STATE.discount,
    discountAmt,
    total,
    paymentMethod: STATE.paymentMethod,
    cashTendered:  tendered,
    change:        Math.max(0, tendered - total),
  };

  // Offline-first: persist locally before any network call
  const saved = await DB.saveSaleWithStock(saleData);
  saleData.localId = saved.localId;

  // Background sync (won't block UI)
  if (SYNC.isOnline()) SYNC.syncPendingSales();

  showReceipt(saleData);
}

// ─── RECEIPT ──────────────────────────────

function showReceipt(sale) {
  const modal = document.getElementById('receiptModal');
  const body  = document.getElementById('receiptBody');

  // Fix #1: build DOM nodes, no innerHTML with sale data
  body.replaceChildren();

  const addLine = (left, right, cls = 'receipt-line', style = '') => {
    const div = document.createElement('div');
    div.className = cls;
    if (style) div.style.cssText = style;
    const l = document.createElement('span'); l.textContent = left;
    const r = document.createElement('span'); r.textContent = right;
    div.appendChild(l); div.appendChild(r);
    body.appendChild(div);
  };

  const meta = document.createElement('div');
  meta.style.cssText = 'font-size:10px;color:var(--text-3);margin-bottom:4px;';
  meta.textContent   = new Date(sale.date).toLocaleString();
  body.appendChild(meta);

  const inv = document.createElement('div');
  inv.style.cssText = 'font-size:10px;color:var(--text-3);margin-bottom:12px;';
  inv.textContent   = sale.invoiceId;
  body.appendChild(inv);

  sale.items.forEach(i => addLine(`${i.name} ×${i.qty}`, formatCurrency(i.total)));

  addLine(t('subtotal'), formatCurrency(sale.subtotal), 'receipt-line', 'margin-top:8px');
  if (sale.discount > 0)
    addLine(`${t('discount')} (${sale.discount}%)`, `-${formatCurrency(sale.discountAmt)}`);

  const totDiv = document.createElement('div');
  totDiv.className = 'receipt-total-line';
  const tl = document.createElement('span'); tl.textContent = t('totalUpper');
  const tr = document.createElement('span'); tr.textContent = formatCurrency(sale.total);
  tr.style.color = 'var(--accent)';
  totDiv.appendChild(tl); totDiv.appendChild(tr);
  body.appendChild(totDiv);

  if (sale.paymentMethod === 'cash') {
    addLine(t('cash'), formatCurrency(sale.cashTendered), 'receipt-line', 'margin-top:4px');
    addLine(t('change'), formatCurrency(sale.change), 'receipt-line', 'color:var(--success)');
  }

  const thanks = document.createElement('div');
  thanks.style.cssText = 'text-align:center;margin-top:12px;font-size:10px;color:var(--text-3);';
  thanks.textContent   = t('thankYou');
  body.appendChild(thanks);

  modal.classList.remove('hidden');
}

// ═══════════════════════════════════════════
// PROTECTED ACTIONS
// ═══════════════════════════════════════════

async function protectedDelete(barcode) {
  const item = getCartItem(barcode);
  if (!item) return;
  const ok = await AUTH.requireAuth(t('removeFromCart', { name: item.name }));
  if (ok) { removeFromCart(barcode); showToast(t('removed', { name: item.name }), 'warning'); }
}

async function voidInvoice() {
  if (STATE.cart.length === 0) return;
  const ok = await AUTH.requireAuth(t('voidCurrentInvoice'));
  if (ok) { clearCart(); advanceInvoice(); showToast(t('invoiceVoided'), 'warning'); }
}

// ═══════════════════════════════════════════
// INVOICE NUMBERING — Fix #9
// ═══════════════════════════════════════════

function advanceInvoice() {
  STATE.invoiceCounter++;
  localStorage.setItem('invoice_counter', STATE.invoiceCounter);
  STATE.currentInvoiceId = generateInvoiceId(STATE.invoiceCounter);
  document.getElementById('invoiceNumber').textContent = STATE.currentInvoiceId;
}

function initInvoiceNumber() {
  const stored = parseInt(localStorage.getItem('invoice_counter'), 10) || 0;
  STATE.invoiceCounter   = stored + 1;
  STATE.currentInvoiceId = generateInvoiceId(STATE.invoiceCounter);
  localStorage.setItem('invoice_counter', STATE.invoiceCounter);
  document.getElementById('invoiceNumber').textContent = STATE.currentInvoiceId;
}

// ═══════════════════════════════════════════
// CLOCK
// ═══════════════════════════════════════════

function startClock() {
  const clockEl = document.getElementById('clock');
  const dateEl  = document.getElementById('dateDisplay');
  function tick() {
    const now = new Date();
    if (clockEl) clockEl.textContent = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map(n => String(n).padStart(2, '0')).join(':');
    if (dateEl) dateEl.textContent = now.toLocaleDateString(STATE.language === 'ar' ? 'ar-JO' : 'en-US', {
      weekday: 'short', month: 'short', day: 'numeric',
    });
  }
  tick();
  if (!startClock.timer) startClock.timer = setInterval(tick, 1000);
}

// ═══════════════════════════════════════════
// PWA
// ═══════════════════════════════════════════

let _deferredInstallPrompt = null;

function setupPWA() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    _deferredInstallPrompt = e;
    document.getElementById('installBanner')?.classList.remove('hidden');
  });
  document.getElementById('installBtn')?.addEventListener('click', async () => {
    if (!_deferredInstallPrompt) return;
    _deferredInstallPrompt.prompt();
    const { outcome } = await _deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') showToast(t('marketposInstalled'), 'success');
    _deferredInstallPrompt = null;
    document.getElementById('installBanner')?.classList.add('hidden');
  });
  document.getElementById('dismissInstall')?.addEventListener('click', () =>
    document.getElementById('installBanner')?.classList.add('hidden'));

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./service-worker.js')
      .then(() => console.log('[SW] Registered'))
      .catch(err => console.warn('[SW] Failed:', err));
  }
}

// ═══════════════════════════════════════════
// EVENT BINDINGS — Fix #1: all addEventListener
// ═══════════════════════════════════════════

function bindEvents() {
  document.getElementById('discountInput')?.addEventListener('input', (e) => {
    STATE.discount = Math.min(100, Math.max(0, parseFloat(e.target.value) || 0));
    updateTotals();
  });
  document.getElementById('discountInput')?.addEventListener('focus', () => setKeypadTarget('discountInput'));

  document.getElementById('cashTendered')?.addEventListener('input', updateChange);
  document.getElementById('cashTendered')?.addEventListener('focus', () => setKeypadTarget('cashTendered'));

  document.getElementById('tabletKeypad')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-key]');
    if (!btn) return;
    applyKeypadInput(btn.dataset.key);
  });

  document.querySelectorAll('.pay-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pay-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      STATE.paymentMethod = btn.dataset.method;
      const cashWrap = document.getElementById('cashInputWrap');
      if (cashWrap) cashWrap.style.display = STATE.paymentMethod === 'cash' ? 'block' : 'none';
    });
  });

  document.getElementById('suspendBtn')?.addEventListener('click', suspendCurrentInvoice);
  document.getElementById('voidBtn')?.addEventListener('click', voidInvoice);
  document.getElementById('checkoutBtn')?.addEventListener('click', processCheckout);

  document.getElementById('printReceiptBtn')?.addEventListener('click', () => window.print());
  document.getElementById('newSaleBtn')?.addEventListener('click', () => {
    document.getElementById('receiptModal').classList.add('hidden');
    clearCart();
    advanceInvoice();
    const ct = document.getElementById('cashTendered');
    if (ct) ct.value = '';
    document.getElementById('barcodeInput')?.focus();
  });

  document.getElementById('refreshProductsBtn')?.addEventListener('click', async () => {
    await SYNC.refreshProducts();
    renderSearchResults(document.getElementById('productSearch').value || '');
  });

  document.getElementById('languageToggleBtn')?.addEventListener('click', toggleLanguage);

  document.getElementById('mgrVoidBtn')?.addEventListener('click', () => {
    document.getElementById('managerModal').classList.add('hidden');
    voidInvoice();
  });
}

// ═══════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════

async function init() {
  applyLanguage();
  startClock();
  setupPWA();
  await openDB();

  AUTH.init();
  SCANNER.init(handleScan);
  setupCartDelegation();

  initInvoiceNumber();
  await loadSuspendedInvoices();
  setupProductSearch();
  bindEvents();
  setKeypadTarget('cashTendered');
  renderCart();
  updateTotals();
  await renderSearchResults('');
  await SYNC.init();

  console.log('[MarketPOS] Ready ✓');
}

document.addEventListener('DOMContentLoaded', init);
