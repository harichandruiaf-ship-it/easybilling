# Screen and route inventory

This document maps **URL hash routes** (`parseHash` / `route()` in `js/app.js`) to **DOM view containers** in `index.html` and primary user actions as of **v1.8.0**.

## Hash routing rules

- Default route when hash is empty or `#/` is **`dashboard`**.
- Path format: `#/<route>` or `#/<route>/<id>?query=params`.
- Query string (where used): `?customer=<customerId>`, `?edit=<invoiceId>`, `?quickOrder=<quickOrderId>`, `?q=<search>`.

| Hash route | Example | View `id` | Loader / behaviour |
|------------|---------|-----------|---------------------|
| `dashboard` | `#/dashboard` | `view-dashboard` | `mountDashboard` — KPIs, FY filter, charts, quick order reminders |
| `reports` | `#/reports` | `view-reports` | `mountReports` — analytics, GSTR-3B summary, receivables aging, Exports & Backup menu (PDF, CSV, GSTR-1 JSON/CSV, Tally XML, Party Ledger CSV, Backup/Restore JSON) |
| `quick-orders` | `#/quick-orders` | `view-quick-orders` | `renderQuickOrdersPage` — draft order reminders, voice dictation note, convert to invoice |
| `settings` | `#/settings` | `view-settings` | `fillSettingsForm` — read-only/edit seller profile, GSTIN/state autofill, CGST/SGST %, Rule 46(b) invoice prefix, bank & UPI ID, logo & stamp uploads, terms |
| `create` | `#/create` | `view-create` | GST invoice form (buyer, state autofill, supply mode, items + catalog autocomplete, discount %, collapsible dispatch/PO/e-Way section, sticky total/preview bar) |
| `customers` | `#/customers` | `view-customers` | `renderCustomersPage` — directory cards, add/edit modal, payment modal, invoice list modal |
| `history` | `#/history` | `view-history` | `renderHistory` — invoice register cards, search/filters/sort, bulk ZIP PDF |
| `invoice` | `#/invoice/<id>` | `view-invoice` | `renderInvoicePage` — print/PDF, WhatsApp share, Pay via UPI, document type (Tax Invoice, Proforma, Quotation, Challan, Credit/Debit Note), copy label (Original/Duplicate/Triplicate), templates (Classic/Modern/Minimal/Thermal 80mm/58mm), stamp toggle |
| `invoice-deleted` | `#/invoice-deleted/<id>` | `view-invoice` | `renderDeletedInvoicePage` — archived/deleted invoice read-only snapshot |
| `about` | `#/about` | `view-about` | `mountAboutPage` — product overview and version info |
| `help` | `#/help`, `#/help/<section>` | `view-help` | `mountHelpPage` — searchable help guide |
| `login` | `#/login` | `view-login` | Email/password sign-in, Google Sign-In, Remember me persistence, password reset |

## Modals and overlays

- **Invoice preview / generate** (`#invoice-preview-modal`)
- **Item Catalog** (`#item-catalog-modal`) — add/edit/search/archive reusable items
- **Customer add/edit** (`#customer-edit-modal`)
- **Record payment** (`#customer-payment-modal`)
- **Customer invoices list** (`#customer-invoices-modal`)
- **Dashboard detail** (`#dashboard-detail-modal`) & **Dashboard quick order** (`#dashboard-qo-modal`)
- **Profile** (`#profile-modal`), **Signup disabled** (`#signup-disabled-modal`), **App confirm** (`#app-confirm-modal`)

## Navigation entry points

- **Desktop / Tablet:** Persistent collapsible left sidebar + top header (global search `⌘K`/`Ctrl+K`, dark mode toggle) + breadcrumbs.
- **Mobile (`≤640px`):** Sticky bottom navigation bar (Home, Invoices, + New, Parties, More drawer).
