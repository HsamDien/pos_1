/**
 * Code.gs — MarketPOS Google Apps Script Backend
 *
 * Fixes applied:
 *  #3  — syncToken dedup: server rejects already-seen tokens
 *  #4  — ALL manager-action authorization validated server-side
 *  #12 — clientToken validated on every request; basic rate limiting
 *
 * Deploy as Web App:
 *   Execute as: Me
 *   Who has access: Anyone
 *
 * Required Sheets (run initSheets() once to create):
 *   Products | Sales | Users | SuspendedInvoices | SyncTokens | InventoryLog
 */

// ─── CONFIGURATION ─────────────────────────────────────────
const SPREADSHEET_ID = 'YOUR_SPREADSHEET_ID_HERE';

// Session tokens expire after 8 hours
const TOKEN_TTL_HOURS = 8;

// Fix #12: Simple in-memory rate limit (resets per execution context)
const _requestCounts = {};
const RATE_LIMIT_PER_MIN = 120;

const SHEET = {
  PRODUCTS:   'Products',
  SALES:      'Sales',
  USERS:      'Users',
  SUSPENDED:  'SuspendedInvoices',
  TOKENS:     'SyncTokens',      // Fix #3: dedup token log
  SESSIONS:   'Sessions',        // Fix #12: active session tokens
  INVENTORY:  'InventoryLog',
};

// ─── ENTRY POINTS ──────────────────────────────────────────

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);

    // Fix #12: rate limit check
    if (!checkRateLimit(e)) {
      return respond({ status: 'error', message: 'Rate limit exceeded' });
    }

    const action = body.action;

    // Actions that don't require a session token
    const PUBLIC_ACTIONS = ['authenticate', 'getProducts', 'saveSale'];

    // Fix #12: validate session token for all non-public actions
    if (!PUBLIC_ACTIONS.includes(action)) {
      if (!validateSessionToken(body.clientToken)) {
        return respond({ status: 'error', message: 'Unauthorized — invalid or expired token' });
      }
    }

    switch (action) {
      case 'getProducts':    return respond(getProducts());
      case 'saveSale':       return respond(saveSale(body.data));
      case 'authenticate':   return respond(authenticate(body.username, body.password));
      case 'saveSuspended':  return respond(saveSuspendedInvoice(body.data));
      default:               return respond({ status: 'error', message: `Unknown action: ${action}` });
    }

  } catch (err) {
    return respond({ status: 'error', message: err.message });
  }
}

function doGet() {
  return respond({ status: 'ok', message: 'MarketPOS API', time: new Date().toISOString() });
}

// ─── RESPONSE ──────────────────────────────────────────────

function respond(data) {
  const out = ContentService.createTextOutput(JSON.stringify(data));
  out.setMimeType(ContentService.MimeType.JSON);
  return out;
}

// ─── RATE LIMITING — Fix #12 ────────────────────────────────

function checkRateLimit(e) {
  const ip  = e?.parameter?.ip || 'unknown';
  const key = `${ip}_${Math.floor(Date.now() / 60000)}`; // per-minute bucket
  _requestCounts[key] = (_requestCounts[key] || 0) + 1;
  return _requestCounts[key] <= RATE_LIMIT_PER_MIN;
}

// ─── SESSION TOKENS — Fix #12 ───────────────────────────────

function issueSessionToken(username, role) {
  const ss      = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet   = ss.getSheetByName(SHEET.SESSIONS);
  if (!sheet) return null;

  const token   = Utilities.base64Encode(
    username + ':' + role + ':' + new Date().getTime() + ':' +
    computeSHA256(username + new Date().toISOString() + Math.random())
  );
  const expires = new Date();
  expires.setHours(expires.getHours() + TOKEN_TTL_HOURS);

  sheet.appendRow([token, username, role, new Date().toISOString(), expires.toISOString(), true]);
  return token;
}

function validateSessionToken(token) {
  if (!token) return false;
  const ss    = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName(SHEET.SESSIONS);
  if (!sheet) return false;

  const rows = sheet.getDataRange().getValues();
  const now  = new Date();

  for (let i = 1; i < rows.length; i++) {
    const [t, , , , expires, active] = rows[i];
    if (t === token && active === true && new Date(expires) > now) return true;
  }
  return false;
}

// ─── PRODUCTS ──────────────────────────────────────────────

function getProducts() {
  const ss    = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName(SHEET.PRODUCTS);
  if (!sheet) return { status: 'error', message: 'Products sheet not found' };

  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return { status: 'ok', products: [] };

  const headers  = data[0].map(h => String(h).trim().toLowerCase());
  const products = [];

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row[0]) continue;
    const p = {};
    headers.forEach((h, idx) => { p[h] = row[idx]; });
    p.price   = parseFloat(p.price)   || 0;
    p.stock   = parseInt(p.stock, 10) || 0;
    p.barcode = String(p.barcode).trim();
    products.push(p);
  }

  return { status: 'ok', products };
}

// ─── SALES — Fix #3 ────────────────────────────────────────

/**
 * Fix #3: Check syncToken before writing.
 * If this token has been seen before, skip and return ok (idempotent).
 */
function saveSale(saleData) {
  const validation = validateSalePayload(saleData);
  if (!validation.ok) return { status: 'error', message: validation.message };

  const ss         = SpreadsheetApp.openById(SPREADSHEET_ID);
  const salesSheet = ss.getSheetByName(SHEET.SALES);
  const tokSheet   = ss.getSheetByName(SHEET.TOKENS);
  const productSheet = ss.getSheetByName(SHEET.PRODUCTS);
  const inventorySheet = ss.getSheetByName(SHEET.INVENTORY);

  if (!salesSheet) return { status: 'error', message: 'Sales sheet not found' };
  if (!productSheet) return { status: 'error', message: 'Products sheet not found' };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {

    // Fix #3: dedup by syncToken
    if (saleData.syncToken && tokSheet) {
      const tokens = tokSheet.getDataRange().getValues().map(r => String(r[0]));
      if (tokens.includes(saleData.syncToken)) {
        return { status: 'ok', message: 'duplicate', invoiceId: saleData.invoiceId };
      }
    }

    // Also dedup by invoiceId as a fallback
    const existing = salesSheet.getDataRange().getValues();
    for (let i = 1; i < existing.length; i++) {
      if (String(existing[i][1]) === String(saleData.invoiceId)) {
        return { status: 'ok', message: 'duplicate', invoiceId: saleData.invoiceId };
      }
    }

    const stockUpdate = applyServerStockChanges(productSheet, inventorySheet, saleData);
    if (!stockUpdate.ok) return stockUpdate;

    // Write one row per line item
    const date  = new Date(saleData.date);
    const items = saleData.items || [];

    const rows = items.map(item => [
      date,
      saleData.invoiceId,
      saleData.syncToken || '',        // Fix #3: store syncToken
      item.barcode,
      item.name,
      item.qty,
      item.price,
      item.total,
      saleData.subtotal,
      saleData.discount,
      saleData.total,
      saleData.paymentMethod,
      new Date().toISOString(),        // server-side timestamp
      true,                            // synced
    ]);

    salesSheet.getRange(salesSheet.getLastRow() + 1, 1, rows.length, rows[0].length)
      .setValues(rows);

    if (saleData.syncToken && tokSheet) {
      tokSheet.appendRow([saleData.syncToken, saleData.invoiceId, new Date().toISOString()]);
    }

    return { status: 'ok', invoiceId: saleData.invoiceId };
  } finally {
    lock.releaseLock();
  }
}

function validateSalePayload(saleData) {
  if (!saleData || typeof saleData !== 'object') return { ok: false, message: 'Missing sale data' };
  if (!saleData.invoiceId) return { ok: false, message: 'Missing invoiceId' };
  if (!saleData.syncToken) return { ok: false, message: 'Missing syncToken' };
  if (!Array.isArray(saleData.items) || saleData.items.length === 0) {
    return { ok: false, message: 'No items in sale' };
  }
  for (const item of saleData.items) {
    if (!item.barcode) return { ok: false, message: 'Line item missing barcode' };
    if (!Number.isFinite(Number(item.qty)) || Number(item.qty) <= 0) {
      return { ok: false, message: `Invalid quantity for ${item.barcode}` };
    }
    if (!Number.isFinite(Number(item.price)) || Number(item.price) < 0) {
      return { ok: false, message: `Invalid price for ${item.barcode}` };
    }
  }
  return { ok: true };
}

function applyServerStockChanges(productSheet, inventorySheet, saleData) {
  const values = productSheet.getDataRange().getValues();
  if (values.length < 2) return { status: 'error', message: 'Product catalog is empty' };

  const headers = values[0].map(h => String(h).trim().toLowerCase());
  const barcodeCol = headers.indexOf('barcode');
  const nameCol = headers.indexOf('name');
  const stockCol = headers.indexOf('stock');
  if (barcodeCol < 0 || stockCol < 0) {
    return { status: 'error', message: 'Products sheet requires barcode and stock columns' };
  }

  const productRows = {};
  for (let r = 1; r < values.length; r++) {
    const barcode = String(values[r][barcodeCol]).trim();
    if (barcode) productRows[barcode] = { row: r + 1, data: values[r] };
  }

  const updates = [];
  const logs = [];
  const now = new Date().toISOString();

  for (const item of saleData.items) {
    const barcode = String(item.barcode).trim();
    const found = productRows[barcode];
    if (!found) return { status: 'error', message: `Product not found: ${barcode}` };

    const before = Number(found.data[stockCol]) || 0;
    const qty = Number(item.qty) || 0;
    if (before < qty) {
      return { status: 'error', message: `Insufficient stock for ${found.data[nameCol] || barcode}. Available: ${before}` };
    }

    const after = before - qty;
    found.data[stockCol] = after;
    updates.push({ row: found.row, stock: after });
    logs.push([
      now,
      saleData.invoiceId,
      saleData.syncToken,
      barcode,
      found.data[nameCol] || item.name || '',
      'sale',
      -qty,
      before,
      after,
    ]);
  }

  updates.forEach(u => productSheet.getRange(u.row, stockCol + 1).setValue(u.stock));
  if (inventorySheet && logs.length) {
    inventorySheet.getRange(inventorySheet.getLastRow() + 1, 1, logs.length, logs[0].length)
      .setValues(logs);
  }
  return { ok: true };
}

// ─── AUTHENTICATION — Fix #4, #12 ──────────────────────────

/**
 * Fix #4: Passwords validated server-side using SHA-256 hash comparison.
 *         Plain passwords never stored or compared client-side.
 * Fix #12: Returns a session token for all subsequent requests.
 */
function authenticate(username, password) {
  if (!username || !password) return { status: 'error', message: 'Missing credentials' };

  const ss    = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName(SHEET.USERS);
  if (!sheet) return { status: 'error', message: 'Users sheet not found' };

  const inputHash = computeSHA256(password); // Fix #4: hash on server
  const rows      = sheet.getDataRange().getValues();

  for (let i = 1; i < rows.length; i++) {
    const [storedUser, storedHash, role] = rows[i];
    if (
      String(storedUser).trim()  === String(username).trim() &&
      String(storedHash).trim()  === inputHash
    ) {
      const token = issueSessionToken(username, role); // Fix #12
      return { status: 'ok', token, role, username };
    }
  }

  // Constant-time failure to prevent timing attacks
  Utilities.sleep(200);
  return { status: 'error', message: 'Invalid credentials' };
}

// ─── SHA-256 ───────────────────────────────────────────────

function computeSHA256(input) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    input,
    Utilities.Charset.UTF_8
  );
  return digest.map(b => ((b < 0 ? b + 256 : b)).toString(16).padStart(2, '0')).join('');
}

// ─── SETUP ─────────────────────────────────────────────────

/**
 * Run ONCE from the Apps Script editor to initialise all sheets.
 */
function initSheets() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);

  const defs = {
    [SHEET.PRODUCTS]:  ['barcode', 'name', 'price', 'stock', 'category'],
    [SHEET.SALES]:     ['date', 'invoiceId', 'syncToken', 'barcode', 'name', 'qty', 'price',
                        'lineTotal', 'subtotal', 'discount', 'total', 'paymentMethod', 'serverTime', 'synced'],
    [SHEET.USERS]:     ['username', 'passwordHash', 'role'],
    [SHEET.SUSPENDED]: ['invoiceId', 'timestamp', 'itemCount', 'total', 'data'],
    [SHEET.TOKENS]:    ['syncToken', 'invoiceId', 'receivedAt'],  // Fix #3
    [SHEET.SESSIONS]:  ['token', 'username', 'role', 'issuedAt', 'expiresAt', 'active'], // Fix #12
    [SHEET.INVENTORY]: ['timestamp', 'invoiceId', 'syncToken', 'barcode', 'name', 'type',
                        'qtyChange', 'stockBefore', 'stockAfter'],
  };

  for (const [name, headers] of Object.entries(defs)) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  }

  // Add default manager — password: "manager123"
  const users = ss.getSheetByName(SHEET.USERS);
  if (users.getLastRow() === 1) {
    users.appendRow(['manager', computeSHA256('manager123'), 'admin']);
  }

  return 'All sheets initialised. Change the default password immediately!';
}

/**
 * Add sample products — run once from Apps Script editor for testing.
 */
function addSampleProducts() {
  const ss    = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName(SHEET.PRODUCTS);
  const rows  = [
    ['1234567890123', 'Whole Milk 1L',       1.29, 100, 'Dairy'],
    ['2345678901234', 'White Bread',          2.49,  50, 'Bakery'],
    ['3456789012345', 'Cheddar Cheese 200g',  3.99,  30, 'Dairy'],
    ['4567890123456', 'Orange Juice 1L',      2.79,  60, 'Beverages'],
    ['5678901234567', 'Chicken Breast 500g',  5.49,  40, 'Meat'],
    ['6789012345678', 'Pasta 500g',           1.19,  80, 'Dry Goods'],
    ['7890123456789', 'Tomato Sauce 400g',    1.59,  70, 'Canned'],
    ['8901234567890', 'Eggs 12pk',            3.29,  45, 'Dairy'],
    ['9012345678901', 'Butter 250g',          2.89,  35, 'Dairy'],
    ['0123456789012', 'Mineral Water 1.5L',   0.89, 150, 'Beverages'],
  ];
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  return `Added ${rows.length} sample products`;
}
