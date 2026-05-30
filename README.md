# MarketPOS — Setup & Deployment Guide

A professional offline-first supermarket POS system built with:
- **Frontend**: HTML + CSS + Vanilla JS (GitHub Pages)
- **Backend**: Google Apps Script
- **Database**: Google Sheets (cloud) + IndexedDB (local/offline)
- **PWA**: Full offline support, installable

---

## Project Structure

```
supermarket-pos/
├── index.html          Main POS interface
├── style.css           Industrial dark theme
├── app.js              Cart, checkout, invoice logic
├── db.js               IndexedDB (local database)
├── sync.js             Offline sync engine
├── auth.js             Manager authentication
├── scanner.js          USB + Camera barcode scanner
├── service-worker.js   PWA offline caching
├── manifest.json       PWA manifest
├── Code.gs             Google Apps Script backend
└── assets/
    └── icons/
        ├── icon-192.png
        └── icon-512.png
```

---

## Step 1: Google Sheets Setup

1. Go to [sheets.google.com](https://sheets.google.com) and create a new spreadsheet
2. Name it **"MarketPOS Database"**
3. Copy the spreadsheet ID from the URL:
   `https://docs.google.com/spreadsheets/d/**YOUR_ID_HERE**/edit`

---

## Step 2: Google Apps Script Setup

1. Open your spreadsheet → **Extensions → Apps Script**
2. Delete any existing code and paste the contents of `Code.gs`
3. Replace `YOUR_SPREADSHEET_ID_HERE` with your actual spreadsheet ID
4. Click **Save**
5. Run the `initSheets()` function to create all required sheets with headers
6. Run `addSampleProducts()` to add test products
7. **Deploy as Web App:**
   - Click **Deploy → New deployment**
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Click **Deploy** and **authorize** the permissions
8. Copy the **Web App URL** (looks like `https://script.google.com/macros/s/ABC.../exec`)

---

## Step 3: Frontend Configuration

1. Open `sync.js`
2. Replace the placeholder URL:
   ```js
   const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/YOUR_SCRIPT_ID/exec';
   ```
3. Save the file

---

## Step 4: GitHub Pages Deployment

1. Create a new GitHub repository (e.g., `marketpos`)
2. Push all files to the `main` branch
3. Go to **Settings → Pages**
4. Source: **Deploy from a branch** → `main` → `/ (root)`
5. Your POS will be live at: `https://YOUR_USERNAME.github.io/marketpos/`

---

## Step 5: PWA Icons

Generate icons at [realfavicongenerator.net](https://realfavicongenerator.net) or [maskable.app](https://maskable.app):
- `assets/icons/icon-192.png` (192×192)
- `assets/icons/icon-512.png` (512×512)

---

## Default Login

After running `initSheets()`, the default manager credentials are:

- **Username**: `manager`
- **Password**: `manager123`

**Change these immediately** in the Users sheet (store only SHA-256 hashes).

---

## Google Sheets Structure

### Products Sheet
| barcode | name | price | stock | category |
|---------|------|-------|-------|----------|
| 1234567890123 | Whole Milk 1L | 1.29 | 100 | Dairy |

### Sales Sheet (auto-populated)
| date | invoiceId | barcode | name | qty | price | lineTotal | subtotal | discount | total | paymentMethod | synced |

### Users Sheet
| username | passwordHash | role |
|----------|-------------|------|
| manager | (SHA-256 hash) | admin |

---

## Features

### Barcode Scanning
- **USB Scanner**: Plug in any USB HID barcode scanner — it works automatically (no drivers needed)
- **Camera Scanner**: Click the 📷 Camera button to use your device camera

### Offline Mode
- The app works completely offline
- Sales are queued in IndexedDB and synced when internet returns
- Products are cached locally after the first sync

### Suspended Invoices
- Click **⏸ Hold** to suspend the current cart
- Restore any suspended invoice from the right panel
- Multiple invoices can be suspended simultaneously

### Manager Actions
- Deleting items from cart requires manager password
- Voiding invoices requires manager password
- Manager panel accessed via ⚙ button in the status bar

### Payment Methods
- Cash (with change calculation)
- Card
- Mobile payment

---

## Troubleshooting

**Products not loading**
- Check that the Apps Script URL is correct in `sync.js`
- Verify the Apps Script is deployed as "Anyone" access
- Check browser console for CORS errors

**Camera not working**
- Camera requires HTTPS (GitHub Pages provides this)
- Allow camera permission in browser settings
- USB scanner still works as fallback

**Offline sync not working**
- Open browser DevTools → Application → IndexedDB → `marketpos_db`
- Check `sales` store for unsynced records
- Sync is attempted every 30 seconds when online

**CORS issues with Apps Script**
- The `doPost` function uses `ContentService` which handles CORS
- Make sure you're sending `Content-Type: text/plain` (already configured in sync.js)

---

## Security Notes

- Passwords are stored as SHA-256 hashes in Google Sheets
- The Apps Script URL is not a secret but is required for operation
- For production, consider adding IP allowlisting via Apps Script
- Never store the spreadsheet ID or script ID in public repositories if using sensitive data

---

## Customization

### Change Currency
In `app.js`, update `formatCurrency()`:
```js
function formatCurrency(n) {
  return '€' + Number(n || 0).toFixed(2); // Change $ to your currency symbol
}
```

### Change Sync Interval
In `sync.js`:
```js
const SYNC_INTERVAL_MS = 60 * 1000; // 60 seconds
```

### Add Thermal Printer Support
The receipt modal is already print-ready. For ESC/POS thermal printers:
1. Connect via WebUSB or a local print server
2. Format receipt as plain text with ESC/POS commands
3. Send via `navigator.usb` API (Chrome/Edge only)

---

## License

MIT — Free for commercial and personal use.
