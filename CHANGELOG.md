# Changelog — Easy Billing

All notable changes to **Easy Billing** are documented in this file.  
Versioning follows [Semantic Versioning](https://semver.org/):
- **MAJOR (`X.0.0`)** — Breaking architectural/schema migrations
- **MINOR (`x.Y.0`)** — New features, major enhancements, or security/UX milestones
- **PATCH (`x.y.Z`)** — Bug fixes, small tweaks, config, or docs updates

Each entry lists **what changed** and the **exact files** included in that commit.  
*(Rule enforced by [.agents/rules/changelog-and-versioning.md](.agents/rules/changelog-and-versioning.md) and [AGENTS.md](AGENTS.md).)*

---

## [2.4.2] — 2026-12-27 *(Customer Directory Redesign: Summary KPI Strip & Sleek Single-Row Cards)*

**Fixed / Redesigned**
- **Removed conflicting `#customers-list .customer-card { flex-direction: column; }` CSS specificity clash** left over from `v2.4.0` that prevented single-row horizontal customer cards from rendering properly.
- **Redesigned Customer Directory Cards (`js/app.js`, `css/app.css`):**
  - Clean single-row horizontal layout on desktop: **42px rounded avatar**, bold **Name**, **GSTIN monospace pill**, **invoice count chip**, crisp **phone & address icons**, semantic **Balance chip** (`Receivable` / `Advance credit` / `Settled`), soft-emerald **`+ Invoice`**, **`Invoices`**, **`Record receipt`**, and sleek square **Edit / Delete SVG icon buttons**.
  - Added subtle hover elevation & emerald border highlight across light and dark modes; cleanly stacks with 40px touch buttons on mobile/tablet.
- **Customer Directory Summary KPI strip (`index.html`, `js/app.js`, `css/app.css`):** Added 4 live overview cards above the list (`Total customers`, `Pending parties`, `Total receivable`, `Advance credits`).

**Changed**
- Bumped `sw.js` `CACHE_NAME` to `easy-billing-v52`.
- Synced app version to `2.4.2` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Modified: `CHANGELOG.md`, `css/app.css`, `index.html`, `js/app.js`, `js/app-version.js`, `package.json`, `sw.js`

---

## [2.4.1] — 2026-12-27 *(Single-Row Customer Cards, Aligned Toolbars, Custom Brand Loader & Working Reports Info Popovers)*

**Fixed**
- **Customer Directory Cards (`js/app.js`, `css/app.css`):** Restored **single full-width card per row** layout on desktop with avatar/name/address on the left and color-coded Outstanding pill + crisp single-line action buttons (`+ Invoice · Show invoices · Record receipt · Edit · Delete`) aligned neatly on the right.
- **Customer & Invoice Toolbar Alignment (`css/app.css`):** Locked `Search`, `Sort by`, direction button (`Name A → Z` / `Newest first`), `Cards | Table` toggle, and `Add customer` onto a uniform `44px` height and shared baseline (`align-items: flex-end`), and replaced remaining `background:` shorthands with `background-color:`.
- **Reports `ⓘ` Info Icons (`js/reports.js`, `index.html`, `css/app.css`):** Replaced static `title`-only badges with interactive **`infoTipHtml()`** popovers (desktop hover/click, keyboard focus, AND mobile tap) across **Account FY filter**, all 5 charts, **GSTR-3B**, **Receivables Aging**, **Recent invoices**, and **Summary by bucket**.

**Added / Enhanced**
- **Custom Easy Billing Brand Loader (`index.html`, `css/app.css`):** Upgraded both the boot loader (`#boot-loading`) and global action overlay (`#app-loading-overlay`) with our `icons/icon-192.png` emblem inside counter-rotating emerald orbital rings and a soft pulsing halo (dark & light mode aware).

**Changed**
- Bumped `sw.js` `CACHE_NAME` to `easy-billing-v51`.
- Synced app version to `2.4.1` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Modified: `CHANGELOG.md`, `css/app.css`, `index.html`, `js/app.js`, `js/app-version.js`, `js/reports.js`, `package.json`, `sw.js`

---

## [2.4.0] — 2026-12-27 *(Full-Width Data Layouts, Invoice Register Table View & Clear Receipt Labels)*

**Added / Enhanced**
- **Full-width available viewport layouts (`index.html`, `css/app.css`):**
  - Expanded `.container-wide` across **Dashboard**, **Reports**, **Customers**, **Invoice Register**, and **Quick Orders** from `720–1200px` up to `min(1760px, 100%)` so data-heavy tables, multi-chart grids, and directories use the entire available screen cleanly.
  - Upgraded **Customers Table** with a dedicated **Address** column and crisp full-width spacing; Customer Cards now arrange into a responsive multi-column grid on desktop (`≥900px`).
- **Invoice Register `Cards | Table` toggle (`index.html`, `js/app.js`, `css/app.css`):**
  - Added segmented **`Cards | Table`** toggle persisted in `localStorage` (`eb_history_view_mode`, defaulting to `Table` on desktop `≥960px` and `Cards` on mobile).
  - Full-width organized invoice table displaying **Invoice #**, **Date**, **Customer / Ship-to**, **GSTIN pill**, **Method**, **Status badge**, **Total (₹)**, **Due (₹)** (`tabular-nums`), and **`Open ↗`**.
- **Clearer payment-received terminology everywhere (`index.html`, `js/app.js`):**
  - Renamed ambiguous `"Pay"` → **`Log receipt`** (Customers table), `"Record payment"` → **`Record receipt`** (Customers card & modal heading/confirmation), `"Pay full"` → **`Fill full due`** (payment modal quick-fill), and `"+ Inv"` → **`+ Invoice`**.

**Changed**
- Bumped `sw.js` `CACHE_NAME` to `easy-billing-v50`.
- Synced app version to `2.4.0` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Modified: `CHANGELOG.md`, `css/app.css`, `index.html`, `js/app.js`, `js/app-version.js`, `package.json`, `sw.js`

---

## [2.3.1] — 2026-12-27 *(Fix Popup Charts, Dark Select Patterns, Mobile ⓘ Sizing, Reports Filter Bar v2 & Real Original Live Invoice Preview)*

**Fixed**
- **Missing Dashboard popup charts (`js/dashboard.js`):** Added Chart.js rendering branches in `openDashboardDetail()` for both **`collection-rate` (Monthly Collection Rate %)** and **`fy-compare` (YoY Current vs Prev FY comparison)** with full dark/light theme colors.
- **Dark-mode `<select>` repeating chevron pattern (`css/app.css`):** Changed `.form-block select` from `background:` shorthand to `background-color:` and enforced `background-repeat: no-repeat`, `background-position`, `background-size: 14px 14px`, and `color-scheme: dark` across all dropdown boxes so zero tiled SVG patterns appear.
- **Mobile `ⓘ` info circle buttons too large (`css/app.css`):** Forced crisp `18px × 18px` compact circular sizing on `.info-tip-btn` and `.report-info-badge` across all screens (including mobile `≤640px`).

**Added / Enhanced**
- **Full-fidelity Original GST Invoice Live Preview (`index.html`, `js/app.js`, `css/app.css`):** Upgraded **`Live preview`** from a summary card to the **exact original `renderInvoiceDocument(inv)` A4 GST invoice sheet**, dynamically updated as you type (80ms debounce, cached seller settings).
  - **Desktop (`≥1120px`):** Spacious sticky side-by-side split view (up to `1600px` wide) with **`Fit | 75% | 100%`** zoom pills and automatic `ResizeObserver` scaling.
  - **Tablet & Mobile (`<1120px`):** Responsive full-screen overlay sheet with **`Close ✕`** and pinch/scroll viewing.
- **Reports filter bar redesign (`index.html`, `css/app.css`):** Replaced the cluttered misaligned grid with a clean two-row toolbar — segmented **Period pills** + compact actions on row 1, and an aligned 4-column filter grid (`Date range · Customer · Payment status · Account FY` with inline `i` badge) on row 2.

**Changed**
- Bumped `sw.js` `CACHE_NAME` to `easy-billing-v49`.
- Synced app version to `2.3.1` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Modified: `CHANGELOG.md`, `css/app.css`, `index.html`, `js/app.js`, `js/app-version.js`, `js/dashboard.js`, `package.json`, `sw.js`

---

## [2.3.0] — 2026-12-27 *(Reports Redesign + PDF Charts, 3-Step Invoice Form + Live Preview, Nav Polish, Filter Chips, Customers Table & Pay Quick-Fill)*

**Added / Enhanced**
- **Reports redesign & embedded PDF charts (`js/reports.js`, `index.html`, `css/app.css`):**
  - Added quick segmented **Period pills** (`Today · Month · Quarter · FY · Custom`) synced directly with `#report-preset` for one-tap report switching.
  - Added modern **card headers with `ⓘ` info tooltip badges** across all chart, GSTR-3B, Receivables Aging, and summary table cards (removed duplicate inner Chart.js titles).
  - Embedded **crisp Chart.js PNGs** (`Revenue trend`, `Invoices by status`, `GST split`, `Top customers`, `Payment methods`) directly into **Download PDF** exports — automatically rendering with print-ready light ink on white paper even when exporting from Dark Mode.
- **New Invoice form overhaul (`index.html`, `js/invoice-form.js`, `js/app.js`, `css/app.css`):**
  - Reorganized `#form-invoice` into **3 clean numbered step cards**: `1. Party & invoice details`, `2. Line items & services`, and `3. Tax, discount & payment`.
  - Fixed sticky bottom bar grand total (`#sticky-tot-total`) to update live on every item/discount/tax change.
  - Added desktop (`≥1120px`) **`Live preview`** split-pane toggle showing real-time buyer info, supply type & status badges, itemized lines, taxes, and grand total beside the form.
- **Navigation bar & sidebar polish (`css/app.css`):** Deepened emerald gradient harmony, refined active left-accent pill glow and icon highlight, crisp section group spacing, and subtle hover transitions.
- **History active filter chips (`index.html`, `js/app.js`, `css/app.css`):** Added dynamic removable filter chips above `#history-list` showing active search, status, date preset, FY, customer, payment method, min/max amount, and advanced filters — plus one-tap `Clear all`.
- **Customers Cards ↔ Table toggle (`index.html`, `js/app.js`, `css/app.css`):** Added segmented `Cards | Table` toggle persisted in `localStorage` (`eb_customers_view_mode`) with a modern sortable data table (Avatar, Name, Phone, GSTIN pill, `tabular-nums` Outstanding color-coding, and quick `+ Inv / Invoices / Pay / Edit / ✕` actions).
- **Payment modal `Pay full` quick-fill (`index.html`, `js/app.js`, `css/app.css`):** Added one-tap **`Pay full`** button beside the received amount input plus live remaining/settled/advance preview.

**Changed**
- Bumped `sw.js` `CACHE_NAME` to `easy-billing-v48`.
- Synced app version to `2.3.0` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Modified: `CHANGELOG.md`, `css/app.css`, `index.html`, `js/app.js`, `js/app-version.js`, `js/invoice-form.js`, `js/reports.js`, `package.json`, `sw.js`

---

## [2.2.0] — 2026-12-27 *(Master UI/UX Fixes: Reports Crash Fix, White Header Icons, Dark Mode Overhaul, Collapsible History Filters, Unit Presets & 2 New Graphs)*

**Fixed**
- **Reports crash (`f is not defined`):** Replaced undefined `f` argument in `computeReportAnalytics(filtered, customers, range, { customerId })` in `js/reports.js` and updated all Chart.js titles, legends, axis ticks, and gridlines across both `js/reports.js` and `js/dashboard.js` to adapt dynamically to light/dark mode (including live recoloring via `eb-theme-change` event).
- **Header icon visibility in Light & Dark mode:** Forced crisp white (`#ffffff`) icons and translucent white hover/search styling on `#btn-sidebar-open` (hamburger menu) and `#btn-theme-toggle` (moon/sun) inside `.app-header-bar`.
- **Invoice View desktop scrolling:** Desktop/tablet (`≥860px`) now fits and expands the invoice sheet cleanly without unnecessary horizontal scrolling; horizontal touch scroll is restricted strictly to mobile (`<860px`).

**Added / Enhanced**
- **2 New Dashboard Graphs (10 total interactive charts!):**
  - **`Collection rate % (monthly)`** — shows % of billed revenue actually collected each month (color-coded green ≥80%, amber ≥50%, red <50%).
  - **`YoY comparison (current vs prev FY)`** — dual line comparing current India FY vs previous FY month-by-month.
  - Both wired into **`Customize graphs`** and drill-down detail modals!
- **Collapsible Invoice Register Filters (`index.html`, `js/app.js`, `css/app.css`):** Hid the bulky date range, FY, customer, min/max amount, and payment method grid behind **`Advanced filters ▾`** so users land directly on Search + 1-tap `All · Unpaid · Partial · Paid · Deleted` pills.
- **Modern Transaction Type Segmented Pill Toggle (`#form-invoice`):** Replaced dated radio buttons with clean interactive card-pills (`Intra-state · CGST + SGST` | `Inter-state · IGST only`).
- **Unit (`Per`) Dropdown Presets (`<datalist id="unit-presets-datalist">`):** 18 Indian billing units (`Kgs`, `Gms`, `Pcs`, `Nos`, `Box`, `Bag`, `Bundle`, `Mtr`, `Cm`, `Ltr`, `Ml`, `Set`, `Pair`, `Roll`, `Sq.ft`, `Hrs`, `Day`, `Job`) with full custom typing support on both Invoice Line Items and Item Catalog.
- **Dark Mode & Mobile Contrast Overhaul (`css/app.css`):** Deep high-contrast dark palette across tables, cards, modals, dropdowns, inputs, buttons, pills, and mobile navigation + comfortable mobile touch spacing (`42–44px` buttons, 2-col KPIs, edge-balanced padding).

**Changed**
- Bumped `sw.js` `CACHE_NAME` to `easy-billing-v47`.
- Synced app version to `2.2.0` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Modified: `CHANGELOG.md`, `css/app.css`, `index.html`, `js/app.js`, `js/app-version.js`, `js/dashboard.js`, `js/invoice-form.js`, `js/reports.js`, `package.json`, `sw.js`

---

## [2.1.0] — 2026-12-27 *(Commit `2c573d1` — Master UI/UX Rollout Part 2: Interactive Dashboard Drill-Downs, Prev/Next Graphs, Customize Panel, Customer Avatars & Share Buttons)*

**Added**
- **Interactive Dashboard Graph Overhaul (`js/dashboard.js`, `css/app.css`)**:
  - Added **`Revenue vs Collections`** dual grouped bar on `monthly` and **new `Receivables Aging` horizontal bar chart** (`0–30 / 31–60 / 61–90 / 90+` days overdue).
  - Added **per-graph `‹ Prev` / `Next ›` time-window shift controls** on **Monthly Revenue** (12-month step) and **Daily Revenue** (30-day step).
  - Added **`Customize graphs` panel** (toggle show/hide, `↑`/`↓` reorder, reset default — persisted in `localStorage`).
  - Added **4-card Key Metrics Strip** inside every drill-down popup (`Total billed`, `Collected`, `Outstanding / Due`, `Invoices`).
  - Added **deep multi-level clickable drill-downs + reroute links**:
    - **Month bar / row click** → opens that exact month's invoices, collections & due metrics (clicking any invoice jumps to `#/invoice/:id` + **Share WhatsApp** + `← All months` back button!).
    - **Date point / row click** → opens that exact day's invoices & receipts (`← Back to 30 days` + `#/invoice/:id`!).
    - **Aging bucket click** → lists overdue invoices in that bucket with `WhatsApp` reminder & `Open ↗`.
    - **Customer / Status / GST rows** → direct reroute buttons (`Invoices ↗`, `+ Bill`, `Unpaid/Partial/Paid ↗`, `GSTR-1 & 3B Reports ↗`).
- **Customer CRM Polish (`js/app.js`, `index.html`, `css/app.css`)**: Colored initials avatars + GSTIN pills on every customer card; **Actions** column with **1-tap `WhatsApp` share & `Open ↗`** on every row inside **Customer Invoices Modal**.
- **Invoice Register Segmented Status Pills (`index.html`, `js/app.js`)**: 1-tap `All · Unpaid · Partial · Paid · Deleted` pill bar synced with `#hist-payment-status` and Dashboard reroute handoff.

**Changed**
- Removed 4 redundant navigation buttons from Dashboard overview toolbar (replaced with compact inline FY selector, `Customize graphs`, and `+ New invoice`).
- Bumped `sw.js` `CACHE_NAME` to `easy-billing-v46`.
- Synced app version to `2.1.0` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Modified: `CHANGELOG.md`, `css/app.css`, `index.html`, `js/app.js`, `js/app-version.js`, `js/dashboard.js`, `package.json`, `sw.js`

---

## [2.0.0] — 2026-12-27 *(Commit `1b47b8e` — Master UI/UX Rollout Part 1: Design System, Profile Avatars, Rich Menu & Enterprise Tabbed Settings)*

**Added**
- **Global Avatar / Profile Picture System** (`js/avatar-ui.js`, `updateUserPhoto` in `js/auth.js`): Pulls Google `photoURL` automatically on Google Sign-In, supports custom photo upload/removal inside `#profile-modal`, provides deterministic colored initials fallback, and displays consistently across the **Top Header**, **Sidebar**, **Profile Dropdown**, and **Profile Modal**.
- **Header Utility Cluster & Rich Profile Dropdown** (`index.html`, `js/app.js`, `css/app.css`): Added sleek **`+ New invoice`** pill button and circular **Header Avatar trigger**; expanded Profile dropdown with avatar header card, **My profile & photo**, **Business settings**, **Item catalog**, **Toggle dark / light mode**, **Help centre**, **About (v2.0.0)**, and separated **Sign out**.
- **Enterprise Tabbed Business Settings** (`js/settings-tabs.js`, `index.html`, `css/app.css`): 2-pane left sub-nav on desktop (`≥860px`) and horizontal scrollable pill tabs on mobile/tablet (**Business profile**, **Tax & GST**, **Bank & UPI**, **Invoicing & terms**, **Branding**), preserving all existing form IDs and read-only/edit/save/cancel safety.
- **Smart Autofill & Preset Controls in Settings**: **GST slab preset pills (`0% · 5% · 12% · 18% · 28%`)** auto-splitting CGST/SGST; **`Same as business`** quick-fill chip on Account Holder Name; **GSTIN blur auto-fills PAN (chars 2–12), State, State Code & Jurisdiction suggestion**.
- **Cross-OS / Windows Visual Polish** (`css/app.css`): Custom styled `<select>` chevrons replacing dated native Windows arrows, crisp thin scrollbars across Chrome/Edge/Firefox, and global `.segmented-control` pill component.

**Changed**
- Pre-cached `./js/avatar-ui.js` and `./js/settings-tabs.js` in `sw.js` and bumped `CACHE_NAME` to `easy-billing-v45`.
- Synced app version to `2.0.0` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Added: `js/avatar-ui.js`, `js/settings-tabs.js`
- Modified: `CHANGELOG.md`, `css/app.css`, `index.html`, `js/app.js`, `js/app-version.js`, `js/auth.js`, `package.json`, `sw.js`

---

## [1.8.0] — 2026-12-27 *(Commit `dae5c2e` — Phase 8: Modern SaaS UI/UX Overhaul, Button Deduplication & Security/Polish Fixes)*

**Changed (UI/UX Redesign — Stripe / Mercury / Linear Patterns)**
- **De-duplicated navigation chrome:** Removed visual clutter from 8 repeated `.page-quick-links` rows across every page (sidebar, breadcrumbs, `⌘K`/`Ctrl+K` search, and mobile bottom bar already provide navigation).
- **Reports toolbar overhaul (`index.html`, `js/reports.js`, `css/app.css`):** Replaced the 9-button wall with **1 primary CTA** (`Generate report`), **2 secondary buttons** (`Download PDF`, `Print`), and a categorized **`<details class="export-menu">` dropdown** (*Export & Backup ▾*) grouping Spreadsheets/GST (`Report CSV`, `GSTR-1 JSON`, `GSTR-1 CSV`, `Tally XML`, `Party ledger CSV`) and Data portability (`Download backup JSON`, `Restore backup JSON`).
- **Create Invoice progressive disclosure & sticky CTA bar (`index.html`, `js/app.js`, `css/app.css`):** Collapsed secondary PO/dispatch/transport fields into `<details class="form-disclosure">`; anchored a live **Grand Total + Preview invoice** `.sticky-form-bar` across mobile, tablet, and desktop.
- **Invoice View toolbar & format strip (`index.html`, `css/app.css`):** Consolidated actions into a balanced left/right toolbar (primary actions vs Edit / subtle danger-ghost Delete; removed redundant Back button) plus a compact `.invoice-format-bar` card for Document, Copy, Template, and Stamp toggle.
- **Fintech polish:** Applied `font-variant-numeric: tabular-nums` on every currency/KPI/table number, refined card elevation & hairline borders, consistent `:focus-visible` rings, and responsive 2-col/full-width mobile controls.

**Fixed & Hardened**
- Added **`Content-Security-Policy`** header and updated `Permissions-Policy` (`microphone=(self)` for Voice Quick-Order) in `firebase.json`.
- Fixed dead `formPreviewBusy` double-submit guard in `js/invoice-form.js`.
- Wrapped `decodeURIComponent()` in `try/catch` in `scripts/dev-server.mjs` (prevents `URIError` crash on malformed URLs).
- Added `assertCustomerCanDelete(db, uid, customerId)` in `js/customers.js` & `js/app.js` (blocks deleting customers with non-zero balance or linked invoices).
- Fixed Global Search `page-add-customer` focus/scroll and `sessionStorage` query handoff for `#/history?q=`.
- Added `beforeunload` unsaved-changes guard for Business Settings edit mode.
- Removed unused legacy repo clutter (`assets/stamp.old.svg`, `icons/icon-192 old*.png`, `icons/icon-512 old*.png`).
- Brought `docs/SCREEN_INVENTORY.md` and `docs/SOP/01-first-run-and-settings.md` up to date with `v1.8.0`.

**Changed**
- Bumped `sw.js` `CACHE_NAME` to `easy-billing-v44`.
- Synced app version to `1.8.0` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Deleted: `assets/stamp.old.svg`, `icons/icon-192 old.png`, `icons/icon-192 old 1.png`, `icons/icon-512 old.png`, `icons/icon-512 old 1.png`
- Modified: `CHANGELOG.md`, `css/app.css`, `docs/SCREEN_INVENTORY.md`, `docs/SOP/01-first-run-and-settings.md`, `firebase.json`, `index.html`, `js/app.js`, `js/app-version.js`, `js/customers.js`, `js/global-search.js`, `js/invoice-form.js`, `js/reports.js`, `package.json`, `scripts/dev-server.mjs`, `sw.js`

---

## [1.7.0] — 2026-12-27 *(Commit `282e421` — Phase 7: Rule 46(b) Invoice Prefix, Discount Edit Restore, Buyer State Autofill & Backup Restore)*

**Added**
- **Custom Invoice Numbering Prefix / Series** (`formatRule46InvoiceNumber` in `js/invoice-math.js`, `#set-invoice-prefix` in `index.html`, `js/auth.js`, `js/invoices.js`, `js/app.js`): Optional 1–6 char prefix (`A-Z`, `0-9`, `-`) with live GST Rule 46(b) `≤16 char` preview (automatically compacts `2026-2027` → `26-27` when needed).
- **Validated JSON Backup Restore** (`js/backup-restore.js`, `#report-restore-backup-btn` in Reports): Parses and validates Easy Billing backup `.json` files, shows a confirmation dialog with exact record counts, and safely merges records scoped strictly to the signed-in `uid`.
- **Buyer State Autocomplete & GSTIN Auto-fill** (`list="gst-states-datalist"` on `#inv-buyer-state` + blur/change handlers in `js/invoice-form.js`): Auto-fills buyer State Name and 2-digit GST state code from GSTIN or state selection.
- Expanded `tests/invoice-math.test.mjs` with `formatRule46InvoiceNumber` charset and 16-char cap tests (23/23 passing).

**Fixed**
- Editing an invoice now restores its saved `discountPercent` into `#inv-discount-pct` (and resets to `0` on `resetForm()`).

**Changed**
- Pre-cached `./js/backup-restore.js` in `sw.js` and bumped `CACHE_NAME` to `easy-billing-v43`.
- Synced app version to `1.7.0` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Added: `js/backup-restore.js`
- Modified: `CHANGELOG.md`, `index.html`, `js/app.js`, `js/app-version.js`, `js/auth.js`, `js/invoice-form.js`, `js/invoice-math.js`, `js/invoices.js`, `js/reports.js`, `package.json`, `sw.js`, `tests/invoice-math.test.mjs`

---

## [1.6.0] — 2026-12-27 *(Commit `184d569` — Phase 6: Custom Logo/Stamp Branding, Invoice Discount % & GST State Autocomplete)*

**Added**
- **Custom Business Branding Uploads** (`js/branding-media.js`, `#view-settings`, `js/auth.js`, `js/invoice-pdf.js`): Upload PNG/JPG/WebP **Logo** and **Stamp / Signature** images, auto-compressed client-side via `<canvas>` to compact data URLs stored in `users/{uid}`, with live preview and remove buttons. Rendered across **A4** and **Thermal 58/80mm** invoice templates without overwriting custom stamps with the fallback SVG.
- **Invoice-Level Discount (%)** (`applyInvoiceDiscount` in `js/invoice-math.js`, `#inv-discount-pct` in `index.html`, `js/invoice-form.js`, `js/invoices.js`, `js/invoice-pdf.js`): Live discount preview before GST calculation, persisted cleanly with backward-compatible defaults (`discountPercent: 0`, `discountAmount: 0`), and printed on both A4 and Thermal receipts when `> 0`.
- **Indian GST State Autocomplete** (`<datalist id="gst-states-datalist">`): Populated from `GST_STATES` and wired to `#set-state-name` so selecting a state automatically fills the matching 2-digit GST state code.
- Expanded `tests/invoice-math.test.mjs` with `applyInvoiceDiscount` clamping and math tests (22/22 passing).

**Changed**
- Persisted `sellerUpiId`, `sellerLogoDataUrl`, `sellerStampDataUrl`, `grossSubtotal`, `discountPercent`, and `discountAmount` in `invoiceFieldsFromPayload` (`js/invoices.js`).
- Pre-cached `./js/branding-media.js` in `sw.js` and bumped `CACHE_NAME` to `easy-billing-v42`.
- Synced app version to `1.6.0` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Added: `js/branding-media.js`
- Modified: `CHANGELOG.md`, `css/app.css`, `index.html`, `js/app.js`, `js/app-version.js`, `js/auth.js`, `js/invoice-form.js`, `js/invoice-math.js`, `js/invoice-pdf.js`, `js/invoices.js`, `package.json`, `sw.js`, `tests/invoice-math.test.mjs`

---

## [1.5.0] — 2026-12-27 *(Commit `8881cd6` — Phase 5: Thermal 58/80mm Receipts, Voice Quick-Order, Offline Persistence & CI)*

**Added**
- **Thermal 58mm & 80mm Receipt Print Templates** (`buildThermalReceiptHtml` in `js/invoice-pdf.js`, `#invoice-view-template-select`, `css/app.css`): Monospace roll-ready receipt layouts with seller/GSTIN, itemized qty × rate, CGST/SGST/IGST, Round Off, Total, paid/due status, and UPI ID.
- **Voice Quick-Order Dictation** (`js/voice-input.js`, `#btn-qo-voice` in `#view-quick-orders`): Working Web Speech API (`en-IN`) mic button with animated listening state that appends dictated notes directly into `#qo-memo` (gracefully informs unsupported browsers).
- **Multi-Tab Offline Persistence & Live Network Banner** (`js/auth.js`, `#network-status-banner` in `index.html`, `setupNetworkStatusBanner` in `js/app.js`): Enabled Firestore v10 `persistentLocalCache` + `persistentMultipleTabManager` (with safe fallback to `getFirestore(app)`) and live offline/back-online status banner.
- **Service Worker Precache Verifier & GitHub Actions CI** (`scripts/verify-sw-assets.mjs`, `.github/workflows/ci.yml`): Automated CI running `npm test`, `node --check` on every JS file, SW precache coverage verification, and JSON config validation on every push/PR.

**Changed**
- Pre-cached `./js/voice-input.js` in `sw.js` and bumped `CACHE_NAME` to `easy-billing-v41`.
- Synced app version to `1.5.0` across `js/app-version.js`, `package.json`, and `index.html`.
- *(Note: Tamil / Hindi regional language toggle deferred cleanly until full application enhancements are complete, as requested.)*

**Files**
- Added: `.github/workflows/ci.yml`, `js/voice-input.js`, `scripts/verify-sw-assets.mjs`
- Modified: `CHANGELOG.md`, `css/app.css`, `index.html`, `js/app.js`, `js/app-version.js`, `js/auth.js`, `js/invoice-pdf.js`, `package.json`, `sw.js`

---

## [1.4.0] — 2026-12-27 *(Commit `f06fa5b` — Phase 4: GSTR-3B Summary, Tally XML, Document Types, Templates, Print CSS & Multi-User Blueprint)*

**Added**
- **GSTR-3B Table 3.1(a) Summary** (`buildGstr3bSummary` in `js/gst-helpers.js`, rendered card in `js/reports.js`): Outward taxable value, IGST, CGST, SGST, and total tax liability with intra/inter invoice counts.
- **TallyPrime Sales Voucher XML Export** (`buildTallyXmlExport` in `js/gst-helpers.js`, `#report-download-tally-xml` in Reports): XML-escaped voucher export eliminating CA/accounting lock-in.
- **Document Type Switcher** (`#invoice-view-doc-title`): Switch any invoice view/print/PDF between **Tax Invoice**, **Proforma Invoice**, **Quotation / Estimate**, **Delivery Challan**, **Credit Note**, and **Debit Note**.
- **Invoice Visual Templates** (`#invoice-view-template-select`): **Classic GST**, **Modern Emerald**, and **Compact Minimal** print/PDF templates.
- **Print Report Button** (`#report-print`) and multi-view print CSS.
- **Multi-User & Multi-Business Blueprint** (`docs/MULTI_USER_ARCHITECTURE.md`): Target `/businesses/{businessId}` schema, RBAC matrix, rules skeleton, zero-downtime migration plan, and DPDP checklist.
- Expanded `tests/gst-helpers.test.mjs` with GSTR-3B and Tally XML escaping unit tests.

**Fixed**
- `@media print` in `css/app.css` previously hid the entire page (`body * { visibility: hidden; }`) when printing Reports, Dashboard, or Customers. Scoped hiding exclusively to `body:has(#view-invoice:not([hidden]))`.

**Changed**
- Bumped `sw.js` `CACHE_NAME` to `easy-billing-v40`.
- Synced app version to `1.4.0` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Added: `docs/MULTI_USER_ARCHITECTURE.md`
- Modified: `CHANGELOG.md`, `css/app.css`, `index.html`, `js/app.js`, `js/app-version.js`, `js/gst-helpers.js`, `js/invoice-pdf.js`, `js/reports.js`, `package.json`, `sw.js`, `tests/gst-helpers.test.mjs`

---

## [1.3.0] — 2026-12-27 *(Commit `9188287` — Phase 3: Item Catalog UI, Receivables Aging, Party Ledger & Full Backup)*

**Added**
- **Product / Item Catalog UI** (`js/item-catalog-ui.js`, `#item-catalog-modal` in `index.html`): Add, edit, search, soft-archive, and 1-click **Use** saved items from **New invoice**, plus `<datalist id="invoice-item-catalog-list">` autocomplete on every `.inv-item-name` input (auto-fills HSN, Unit, and Rate).
- **Receivables Aging Buckets** (`js/aging-and-ledger.js`, rendered in `#reports-root`): Live `0–30`, `31–60`, `61–90`, and `90+` days overdue cards with warning highlight for `90+` days.
- **Party Ledger Statement CSV** (`#report-download-ledger-csv`): Chronological Dr/Cr running balance CSV per selected customer (UTF-8 BOM + CSV formula injection guard).
- **Full Zero-Lock-In JSON Backup** (`#report-download-backup-json`): Exports `settings`, `customers`, `invoices`, `deletedInvoices`, `quickOrders`, and `items` into one timestamped `.json` file.
- `tests/aging-and-ledger.test.mjs` — Unit tests for aging buckets, party ledger Dr/Cr running balances, and CSV formula protection.

**Changed**
- Fixed `lastMountDb` / `lastMountUid` tracking in `js/reports.js` and cleared caches cleanly on sign-out (`clearItemCatalogCache()` + `clearReportsCaches()`).
- Pre-cached `./js/aging-and-ledger.js` and `./js/item-catalog-ui.js` in `sw.js` and bumped `CACHE_NAME` to `easy-billing-v39`.
- Synced app version to `1.3.0` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Added: `js/aging-and-ledger.js`, `js/item-catalog-ui.js`, `tests/aging-and-ledger.test.mjs`
- Modified: `CHANGELOG.md`, `css/app.css`, `index.html`, `js/app.js`, `js/app-version.js`, `js/invoice-form.js`, `js/reports.js`, `package.json`, `sw.js`

---

## [1.2.0] — 2026-12-27 *(Commit `da0fc2a` — Phase 2: GST Helpers, UPI Links, WhatsApp Share & GSTR-1 Export)*

**Added**
- `js/gst-helpers.js` — Indian GST state/UT code table (`01`–`38`), `isValidGstin`, `stateFromGstin`, `isValidUpiId`, `normalizeIndianPhone`, `buildUpiUri`, `buildWhatsAppInvoiceShareUrl` (never sends `"Balance Due"` text for paid invoices), `buildGstr1Payload` (B2B, B2CL, B2CS, HSN summary, Doc Issue summary), and `gstr1ToCsv` (UTF-8 BOM + CSV formula injection guard).
- `js/items.js` — Reusable product/service catalog CRUD (`listItems`, `addItem`, `updateItem`, `archiveItem`, `deleteItem`) backed by Firestore `items` collection.
- `tests/gst-helpers.test.mjs` — Unit tests for GST state lookup, UPI deep links, WhatsApp share URLs, and GSTR-1 grouping + CSV export (17/17 tests passing).
- Seller **UPI ID** setting (`#set-upi-id`) with validation, printed inside invoice bank details, and used for live payment links.
- Automatic seller **State Name & State Code** fill on GSTIN blur in Settings.
- **Share WhatsApp** and **Pay via UPI** (`upi://pay?...`) actions on Invoice View (`#view-invoice`).
- **Triplicate for Supplier** copy label (CGST Rule 48(1)) in Invoice View.
- **GSTR-1 JSON** and **GSTR-1 CSV** export buttons in Reports (`#view-reports`).
- `items` collection security rules in `firestore.rules` (immutable `userId`, non-negative `rate`).
- Repo-wide versioning & changelog rule (`.agents/rules/changelog-and-versioning.md`, `AGENTS.md`, `CHANGELOG.md`).

**Fixed**
- Ship-To (`buildShipToStack` in `js/invoice-pdf.js`) no longer leaks buyer GSTIN, PAN, phone, email, or state when consignee details differ and are left blank.

**Changed**
- Pre-cached `./js/gst-helpers.js` and `./js/items.js` in `sw.js` and bumped `CACHE_NAME` to `easy-billing-v38`.
- Synced app version to `1.2.0` across `js/app-version.js`, `package.json`, and `index.html`.

**Files**
- Added: `.agents/rules/changelog-and-versioning.md`, `AGENTS.md`, `CHANGELOG.md`, `js/gst-helpers.js`, `js/items.js`, `tests/gst-helpers.test.mjs`
- Modified: `firestore.rules`, `index.html`, `js/app.js`, `js/app-version.js`, `js/auth.js`, `js/invoice-pdf.js`, `js/reports.js`, `package.json`, `sw.js`

---

## [1.1.0] — 2026-12-27 *(Commit `ea99919` — Phase 0 & 1: Critical Billing/Security Fixes, Google Sign-In, Dark Mode & Mobile Polish)*

**Added**
- **Google Sign-In** (`GoogleAuthProvider`, popup with `signInWithRedirect` fallback and `completeGoogleRedirectIfAny`), real **"Remember me"** persistence (`browserLocalPersistence` vs `browserSessionPersistence`), and friendly Auth error mapping.
- **Dark Mode** with FOUC-free inline hydration, header toggle button, and light-mode override for printed invoices.
- **Sticky mobile bottom nav bar** (`≤640px`: Home, Invoices, + New, Parties, More), `viewport-fit=cover`, `apple-touch-icon`, `env(safe-area-inset-*)`, and skip-to-content link.
- `Alt+N` keyboard shortcut (new invoice) and `role="combobox"` / `aria-activedescendant` / `aria-selected` on global search.
- `tests/number-to-words-in.test.mjs` and expanded `tests/invoice-math.test.mjs` (13/13 tests passing).
- Hosting security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`) and `firestore.indexes.json` registration in `firebase.json`.

**Fixed**
- Payment revocation & editing delta corruption (and deleted-invoice crashes) in `js/payments.js`; parallelized transaction reads; lowered `MAX_INVOICES_TO_ALLOCATE` from `2000` to `400`.
- GST/HSN premature whole-rupee rounding distortion, symmetric `round2`, `igstPercent` float drift, printed **Round Off** row, and mixed-unit quantity summing bug.
- Customer advance-credit wipe on `deleteInvoice`, discarded edited `invoiceDateIso` in `updateInvoice`, `partial` status normalization, and `skippedLedger: true` marker in `deleteInvoiceDocumentOnly`.
- `amountToWordsIn` edge cases (`Infinity`, `NaN`, `1.005`, `>= 100 Crore`).
- DOM XSS vector in `js/invoice-form.js` row builder; CSV formula injection + UTF-8 BOM in `js/reports.js`.
- Dead Dashboard Quick Order modal buttons (`ensureDashboardQuickOrderModalWired()` now called); stale cross-user caches cleared on sign-out (`clearAllUserCaches()`).
- Seller validation executed *before* creating/updating customers; deleted archive rows excluded from bulk ZIP export.
- `confirm-dialog.js` `Enter` key confirming when `Cancel` is focused; focus trap, focus restoration, and body scroll lock.
- Token-based loading overlay (`js/loading.js`), `assertive` error toasts (`js/toast.js`), `aria-hidden` carousel tablist fix.
- `reports-analytics.js` customer-filtered `outstanding` KPI, fallback IGST fields, and 120-month bucket cap; `reports.js` auto-refresh on filters and ASCII `...` truncation; `dashboard.js` chart resize hook and IGST detail title.
- Deferred `URL.revokeObjectURL()` by 1s; whitespace trimming in history amount filters; preserved `sellerSubtitle` and added GSTIN/PAN validation in Settings.
- Mobile horizontal overflow on `#view-invoice`, print `break-inside: avoid`, `2.47:1` → `>5.2:1` login placeholder contrast, ≥44px mobile touch targets, readable `#items-table` mobile inputs, global `prefers-reduced-motion`, and square `192×192` / `512×512` PWA icons.
- `firestore.rules` immutable `userId` on `update`, document size guards, non-negative invoice `total`, disabled hard deletes on `users`/`meta`/`moneyTransactions`/`deletedInvoices`, and explicit catch-all deny.
- `sw.js` precache missing `./js/payment-fifo.js` and `./assets/stamp.svg`, network-first HTML & `firebase-config.js`, bumped to `easy-billing-v37`.

**Files**
- `css/app.css`, `firebase.json`, `firestore.rules`, `icons/icon-192.png`, `icons/icon-512.png`, `index.html`, `js/app.js`, `js/auth.js`, `js/confirm-dialog.js`, `js/dashboard.js`, `js/global-search.js`, `js/invoice-form.js`, `js/invoice-math.js`, `js/invoice-pdf.js`, `js/invoices.js`, `js/loading.js`, `js/number-to-words-in.js`, `js/payment-fifo.js`, `js/payments.js`, `js/reports-analytics.js`, `js/reports.js`, `js/toast.js`, `package.json`, `sw.js`, `tests/invoice-math.test.mjs`, `tests/number-to-words-in.test.mjs`

---

## [1.0.2] — 2026-12-26 *(Commit `c0978ef` — Switch Firebase project config to `easybilling-dev`)*

**Changed**
- Switched default Firebase project and web config from `easy-billing-5ca31` to `easybilling-dev`.

**Files**
- `.firebaserc`, `firebase-config.js`

---

## [1.0.1] — 2026-12-26 *(Commit `7d2c6a3` — Production readiness & dynamic business branding)*

**Changed**
- Removed dev account reset utility, added dynamic business branding, read-only Settings mode with save confirmations, and bumped service worker cache to `easy-billing-v35`.

**Files**
- `css/app.css`, `index.html`, `js/app.js`, `js/dashboard.js`, `js/dev-account-reset.js` *(deleted)*, `js/docs-pages.js`, `js/reports.js`, `manifest.json`, `sw.js`

---

## [1.0.0] — Baseline *(Commit `775ccc0` — Sidebar refactor, confirm dialogs, docs & global search)*

**Added / Changed**
- Refactored sidebar layout, added confirmation dialogs, in-app docs pages, global search, info tooltips, and `scripts/dev-server.mjs`.

**Files**
- `css/app.css`, `index.html`, `js/app.js`, `js/confirm-dialog.js`, `js/dashboard.js`, `js/dev-account-reset.js`, `js/docs-pages.js`, `js/global-search.js`, `js/info-tip.js`, `js/invoice-form.js`, `package.json`, `scripts/dev-server.mjs`, `sw.js`
