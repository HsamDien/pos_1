/**
 * db.js — IndexedDB Layer for MarketPOS
 *
 * Fixes applied:
 *  #2 — Proper IndexedDB indexes for name/category search; no full getAll() scans
 *  #3 — syncToken stored per sale for dedup detection
 *  #7 — syncState field tracked on every sale record
 *  #8 — Local stock decrement + inventory movement log
 */

const DB_NAME    = 'marketpos_db';
const DB_VERSION = 3;  // bumped for inventory log + normalized category index

const STORES = {
  PRODUCTS:  'products',
  SALES:     'sales',
  SUSPENDED: 'suspended_invoices',
  INVENTORY: 'inventory_logs',
};

let _db = null;

// ─── OPEN ─────────────────────────────────────────────────

function openDB() {
  return new Promise((resolve, reject) => {
    if (_db) { resolve(_db); return; }

    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (e) => {
      const db      = e.target.result;
      const oldVer  = e.oldVersion;

      // ── Products store ──
      if (!db.objectStoreNames.contains(STORES.PRODUCTS)) {
        const ps = db.createObjectStore(STORES.PRODUCTS, { keyPath: 'barcode' });
        // Fix #2: named indexes for efficient queries
        ps.createIndex('by_name',     'nameLower',  { unique: false });
        ps.createIndex('by_category', 'categoryLower', { unique: false });
      } else if (oldVer < 3) {
        const tx    = e.target.transaction;
        const store = tx.objectStore(STORES.PRODUCTS);
        if (!store.indexNames.contains('by_category')) {
          store.createIndex('by_category', 'categoryLower', { unique: false });
        } else {
          store.deleteIndex('by_category');
          store.createIndex('by_category', 'categoryLower', { unique: false });
        }
      }

      // ── Sales store ──
      if (!db.objectStoreNames.contains(STORES.SALES)) {
        const ss = db.createObjectStore(STORES.SALES, {
          keyPath: 'localId', autoIncrement: true,
        });
        ss.createIndex('by_synced',     'synced',     { unique: false });
        ss.createIndex('by_syncToken',  'syncToken',  { unique: true  }); // Fix #3: dedup index
        ss.createIndex('by_syncState',  'syncState',  { unique: false }); // Fix #7
        ss.createIndex('by_invoiceId',  'invoiceId',  { unique: false });
      } else if (oldVer < 2) {
        // Migration: add new indexes to existing store
        const tx    = e.target.transaction;
        const store = tx.objectStore(STORES.SALES);
        if (!store.indexNames.contains('by_syncToken')) {
          store.createIndex('by_syncToken', 'syncToken', { unique: false }); // non-unique for migration safety
        }
        if (!store.indexNames.contains('by_syncState')) {
          store.createIndex('by_syncState', 'syncState', { unique: false });
        }
      }

      // ── Suspended invoices store ──
      if (!db.objectStoreNames.contains(STORES.SUSPENDED)) {
        db.createObjectStore(STORES.SUSPENDED, { keyPath: 'invoiceId' });
      }

      if (!db.objectStoreNames.contains(STORES.INVENTORY)) {
        const inv = db.createObjectStore(STORES.INVENTORY, {
          keyPath: 'id', autoIncrement: true,
        });
        inv.createIndex('by_barcode', 'barcode', { unique: false });
        inv.createIndex('by_invoiceId', 'invoiceId', { unique: false });
        inv.createIndex('by_synced', 'synced', { unique: false });
      }
    };

    req.onsuccess  = (e) => { _db = e.target.result; resolve(_db); };
    req.onerror    = (e) => reject(e.target.error);
  });
}

// ─── HELPERS ──────────────────────────────────────────────

function getStore(storeName, mode = 'readonly') {
  return openDB().then(db => {
    const tx = db.transaction(storeName, mode);
    return tx.objectStore(storeName);
  });
}

function req2promise(idbReq) {
  return new Promise((resolve, reject) => {
    idbReq.onsuccess = () => resolve(idbReq.result);
    idbReq.onerror   = () => reject(idbReq.error);
  });
}

// Cursor-based range scan: returns all records where index value starts with prefix
function cursorStartsWith(index, prefix) {
  return new Promise((resolve, reject) => {
    const lower  = prefix;
    const upper  = prefix.replace(/.$/, c => String.fromCharCode(c.charCodeAt(0) + 1));
    const range  = IDBKeyRange.bound(lower, upper, false, true);
    const cursor = index.openCursor(range);
    const results = [];

    cursor.onsuccess = (e) => {
      const c = e.target.result;
      if (c) { results.push(c.value); c.continue(); }
      else resolve(results);
    };
    cursor.onerror = () => reject(cursor.error);
  });
}

// ─── PRODUCTS ─────────────────────────────────────────────

const DB = {

  /**
   * Bulk-replace all products after API sync.
   * Stores a normalised 'nameLower' field for index-based search.
   */
  async setProducts(products) {
    const store = await getStore(STORES.PRODUCTS, 'readwrite');
    await req2promise(store.clear());

    const normalized = products.map(p => ({
      ...p,
      barcode:   String(p.barcode).trim(),
      nameLower: String(p.name || '').toLowerCase(),  // Fix #2: indexed field
      categoryLower: String(p.category || '').toLowerCase(),
      stock: Number.parseInt(p.stock, 10) || 0,
    }));

    await Promise.all(normalized.map(p => req2promise(store.put(p))));
    return normalized.length;
  },

  /**
   * O(1) primary-key barcode lookup — no table scan.
   * Fix #2: uses keyPath directly, fastest possible lookup.
   */
  async getProductByBarcode(barcode) {
    const store = await getStore(STORES.PRODUCTS);
    return req2promise(store.get(String(barcode).trim()));
  },

  /**
   * Fix #2: Use IndexedDB indexes instead of getAll().filter().
   * - Barcode exact match → primary key get
   * - Name prefix         → by_name index cursor
   * - Category            → by_category index get
   * Falls back to partial scan only for short queries where a prefix range works.
   */
  async searchProducts(query) {
    const store = await getStore(STORES.PRODUCTS);

    if (!query || query.trim() === '') {
      // Show first 40 products alphabetically via index cursor
      return new Promise((resolve, reject) => {
        const index   = store.index('by_name');
        const results = [];
        const cursor  = index.openCursor();
        cursor.onsuccess = (e) => {
          const c = e.target.result;
          if (c && results.length < 40) { results.push(c.value); c.continue(); }
          else resolve(results);
        };
        cursor.onerror = () => reject(cursor.error);
      });
    }

    const q = query.trim().toLowerCase();

    // 1. Exact barcode match
    const byBarcode = await req2promise(store.get(query.trim()));
    if (byBarcode) return [byBarcode];

    // 2. Name prefix search via index — Fix #2
    const nameIndex = store.index('by_name');
    const byName    = await cursorStartsWith(nameIndex, q);

    // 3. Category filter — Fix #2
    const catIndex  = store.index('by_category');
    const byCat     = await cursorStartsWith(catIndex, q);

    // Merge, deduplicate by barcode, cap at 30
    const seen = new Set(byName.map(p => p.barcode));
    const merged = [...byName];
    for (const p of byCat) {
      if (!seen.has(p.barcode)) { seen.add(p.barcode); merged.push(p); }
    }
    return merged.slice(0, 30);
  },

  async countProducts() {
    const store = await getStore(STORES.PRODUCTS);
    return req2promise(store.count());
  },

  async validateStock(items) {
    const store = await getStore(STORES.PRODUCTS);
    for (const item of items) {
      const product = await req2promise(store.get(String(item.barcode).trim()));
      if (!product) {
        return { ok: false, message: `Product not found: ${item.barcode}` };
      }
      const available = Number.parseInt(product.stock, 10) || 0;
      if (available < item.qty) {
        return {
          ok: false,
          message: `Insufficient stock for ${product.name || item.barcode}. Available: ${available}`,
        };
      }
    }
    return { ok: true };
  },

  async applySaleStock(saleData) {
    const db = await openDB();
    const tx = db.transaction([STORES.PRODUCTS, STORES.INVENTORY], 'readwrite');
    const products = tx.objectStore(STORES.PRODUCTS);
    const inventory = tx.objectStore(STORES.INVENTORY);
    const now = new Date().toISOString();
    const txDone = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });

    await Promise.all((saleData.items || []).map(async item => {
      const barcode = String(item.barcode).trim();
      const product = await req2promise(products.get(barcode));
      if (!product) {
        tx.abort();
        throw new Error(`Product not found: ${barcode}`);
      }

      const before = Number.parseInt(product.stock, 10) || 0;
      if (before < item.qty) {
        tx.abort();
        throw new Error(`Insufficient stock for ${product.name || barcode}. Available: ${before}`);
      }

      const after = before - item.qty;
      product.stock = after;
      product.updatedAt = now;
      await req2promise(products.put(product));
      await req2promise(inventory.add({
        barcode,
        productName: product.name || item.name || '',
        invoiceId: saleData.invoiceId,
        syncToken: saleData.syncToken,
        type: 'sale',
        qtyChange: -item.qty,
        stockBefore: before,
        stockAfter: after,
        createdAt: now,
        synced: false,
      }));
    }));

    return txDone;
  },

  async saveSaleWithStock(saleData) {
    const db = await openDB();
    const tx = db.transaction([STORES.PRODUCTS, STORES.INVENTORY, STORES.SALES], 'readwrite');
    const products = tx.objectStore(STORES.PRODUCTS);
    const inventory = tx.objectStore(STORES.INVENTORY);
    const sales = tx.objectStore(STORES.SALES);
    const now = new Date().toISOString();
    const txDone = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });

    try {
      for (const item of saleData.items || []) {
        const barcode = String(item.barcode).trim();
        const product = await req2promise(products.get(barcode));
        if (!product) throw new Error(`Product not found: ${barcode}`);

        const before = Number.parseInt(product.stock, 10) || 0;
        if (before < item.qty) {
          throw new Error(`Insufficient stock for ${product.name || barcode}. Available: ${before}`);
        }

        const after = before - item.qty;
        product.stock = after;
        product.updatedAt = now;
        await req2promise(products.put(product));
        await req2promise(inventory.add({
          barcode,
          productName: product.name || item.name || '',
          invoiceId: saleData.invoiceId,
          syncToken: saleData.syncToken,
          type: 'sale',
          qtyChange: -item.qty,
          stockBefore: before,
          stockAfter: after,
          createdAt: now,
          synced: false,
        }));
      }

      const record = {
        ...saleData,
        synced: false,
        syncState: 'pending',
        retryCount: 0,
        savedAt: now,
      };
      const localId = await req2promise(sales.add(record));
      await txDone;
      return { ...record, localId };
    } catch (err) {
      try { tx.abort(); } catch (_) {}
      await txDone.catch(() => {});
      throw err;
    }
  },

  // ─── SALES ──────────────────────────────────────────────

  /**
   * Save a sale to the local offline queue.
   * Fix #3: syncToken stored for dedup.
   * Fix #7: syncState field.
   */
  async saveSale(saleData) {
    const store = await getStore(STORES.SALES, 'readwrite');
    const record = {
      ...saleData,
      synced:    false,
      syncState: 'pending',    // Fix #7
      retryCount: 0,
      savedAt:   new Date().toISOString(),
    };
    const localId = await req2promise(store.add(record));
    return { ...record, localId };
  },

  /** All sales in 'pending' or 'failed' sync state. Fix #7 */
  async getUnsyncedSales() {
    const store    = await getStore(STORES.SALES);
    const index    = store.index('by_synced');
    return req2promise(index.getAll(IDBKeyRange.only(false)));
  },

  /** Mark sale as synced. Fix #7: update syncState too. */
  async markSaleSynced(localId) {
    const store = await getStore(STORES.SALES, 'readwrite');
    const sale  = await req2promise(store.get(localId));
    if (sale) {
      sale.synced    = true;
      sale.syncState = 'synced';           // Fix #7
      sale.syncedAt  = new Date().toISOString();
      await req2promise(store.put(sale));
    }
  },

  /** On failure, increment retryCount and set syncState to 'failed'. Fix #7, #11 */
  async markSaleFailed(localId) {
    const store = await getStore(STORES.SALES, 'readwrite');
    const sale  = await req2promise(store.get(localId));
    if (sale) {
      sale.retryCount = (sale.retryCount || 0) + 1;
      sale.syncState  = 'failed';          // Fix #7
      sale.lastError  = new Date().toISOString();
      await req2promise(store.put(sale));
    }
  },

  // ─── SUSPENDED INVOICES ─────────────────────────────────

  async suspendInvoice(invoice) {
    const store = await getStore(STORES.SUSPENDED, 'readwrite');
    return req2promise(store.put(invoice));
  },

  async getSuspendedInvoices() {
    const store = await getStore(STORES.SUSPENDED);
    return req2promise(store.getAll());
  },

  async getSuspendedInvoice(invoiceId) {
    const store = await getStore(STORES.SUSPENDED);
    return req2promise(store.get(invoiceId));
  },

  async removeSuspendedInvoice(invoiceId) {
    const store = await getStore(STORES.SUSPENDED, 'readwrite');
    return req2promise(store.delete(invoiceId));
  },
};

window.DB    = DB;
window.openDB = openDB;
