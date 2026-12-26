/**
 * About + Help documentation pages (injected into #view-about / #view-help).
 * Kept in one module so index.html stays manageable while docs stay complete.
 */
import { APP_VERSION } from "./app-version.js";

export function mountAboutPage() {
  const root = document.getElementById("view-about");
  if (!root || root.dataset.docsMounted === "1") {
    syncDocsVersion(root);
    return;
  }
  root.dataset.docsMounted = "1";
  root.innerHTML = ABOUT_HTML;
  syncDocsVersion(root);
}

/**
 * @param {string | null} [sectionId] e.g. "help-faq" from `#/help/help-faq`
 */
export function mountHelpPage(sectionId = null) {
  const root = document.getElementById("view-help");
  if (!root) return;
  if (root.dataset.docsMounted !== "1") {
    root.dataset.docsMounted = "1";
    root.innerHTML = HELP_HTML;
    syncDocsVersion(root);
  } else {
    syncDocsVersion(root);
  }
  scrollHelpSection(sectionId);
}

function scrollHelpSection(sectionId) {
  if (!sectionId) return;
  const safe = String(sectionId).replace(/[^a-z0-9-]/gi, "");
  if (!safe) return;
  const run = () => {
    const el = document.getElementById(safe);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.classList.add("docs-section--flash");
    window.setTimeout(() => el.classList.remove("docs-section--flash"), 1200);
  };
  // Wait until the help view is visible so scrollIntoView lands correctly.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      window.setTimeout(run, 40);
    });
  });
}

function syncDocsVersion(root) {
  root?.querySelectorAll("[data-docs-version]").forEach((el) => {
    el.textContent = APP_VERSION;
  });
}

const ABOUT_HTML = `
  <h1 class="page-title">
    <span class="page-title-icon" aria-hidden="true">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
    </span>
    <span class="page-title-text">About Easy Billing</span>
  </h1>
  <p class="page-quick-links muted small">
    <a href="#/help" class="text-link">Help centre</a>
    <span class="page-quick-sep" aria-hidden="true">·</span>
    <a href="#/dashboard" class="text-link">Dashboard</a>
    <span class="page-quick-sep" aria-hidden="true">·</span>
    <a href="#/settings" class="text-link">Business settings</a>
  </p>

  <article class="docs-article card form-block">
    <h2 class="docs-h2">What Easy Billing is</h2>
    <p>Easy Billing is a personal GST billing application for Indian small businesses and sellers.<span data-brand-business-about hidden></span> It helps you create tax invoices, track customers and outstanding balances, record payments, jot quick orders to bill later, and review revenue with a dashboard and period reports.</p>
    <p>Data is stored per signed-in account in Firebase (Authentication + Cloud Firestore). Invoices are print- and PDF-ready with CGST / SGST (intra-state) or IGST (inter-state) tax layouts, bank details, and terms from your business profile.</p>
    <p class="muted small">App version <strong data-docs-version></strong>. © Easy Billing<span data-brand-business-copyright></span>. All rights reserved.</p>
  </article>

  <article class="docs-article card form-block">
    <h2 class="docs-h2">Who it is for</h2>
    <ul class="docs-list">
      <li>Sole proprietors and small teams who issue GST-style tax invoices regularly</li>
      <li>Sellers who need a clear view of billed, collected, and outstanding amounts</li>
      <li>Businesses that want customer directories, opening balances, and FIFO payment allocation</li>
      <li>Users who prefer a left-sidebar personal billing layout with pin/unpin navigation</li>
    </ul>
  </article>

  <article class="docs-article card form-block">
    <h2 class="docs-h2">What the product covers</h2>
    <ul class="docs-list">
      <li><strong>Billing dashboard</strong> — KPIs, charts, India FY filter, and quick-order reminders</li>
      <li><strong>Reports</strong> — period filters, customer/payment filters, charts, PDF and CSV export</li>
      <li><strong>GST invoices</strong> — create, preview, generate, edit, print, PDF, stamp, Original/Duplicate copies</li>
      <li><strong>Invoice register</strong> — search, normal/advanced filters, sort, deleted archives, bulk ZIP (up to 100)</li>
      <li><strong>Quick orders</strong> — draft orders with due dates that convert into GST invoices</li>
      <li><strong>Customers</strong> — directory, opening outstanding, record/revoke payments, invoice history</li>
      <li><strong>Business settings</strong> — seller GST, rates, bank, terms, hard refresh, version</li>
      <li><strong>Account</strong> — sign in, remember email, forgot password, profile name/password, sign out</li>
      <li><strong>Help &amp; About</strong> — this documentation and the Help centre with FAQs</li>
    </ul>
    <p>For step-by-step options and every workflow, open the <a href="#/help" class="text-link">Help centre</a>.</p>
  </article>

  <article class="docs-article card form-block">
    <h2 class="docs-h2">GST and India financial year</h2>
    <p>Intra-state supplies use CGST + SGST from Business settings. Inter-state supplies use IGST at CGST% + SGST%. Invoice numbers and account-period labels follow the Indian financial year (1 April–31 March). The sequence restarts each FY; numbering is assigned when you generate (not when you only preview).</p>
    <p>Easy Billing prepares GST-style invoices and ledgers. Always verify tax rates, GSTIN, place of supply, and filings with your tax advisor before submitting returns.</p>
  </article>

  <article class="docs-article card form-block">
    <h2 class="docs-h2">Accounts and access</h2>
    <p>Sign-in uses email and password. <strong>Create account is disabled for visitors</strong> — new accounts are admin-regulated. Contact support on WhatsApp <a href="https://wa.me/916383154719" target="_blank" rel="noopener noreferrer">6383154719</a> to request access.</p>
  </article>

  <article class="docs-article card form-block">
    <h2 class="docs-h2">Privacy and data</h2>
    <p>Your invoices, customers, payments, quick orders, and settings are stored under your user account in the cloud project configured for this app. Sign out from Profile when using a shared device. Hard refresh (Settings) clears local app caches and service workers on this device; it does not delete your cloud data.</p>
  </article>

  <article class="docs-article card form-block">
    <h2 class="docs-h2">Support</h2>
    <p>WhatsApp: <a href="https://wa.me/916383154719" target="_blank" rel="noopener noreferrer">6383154719</a></p>
    <p><a href="#/help" class="btn btn-primary">Open Help centre</a>
    <a href="#/settings" class="btn btn-secondary">Business settings</a></p>
  </article>
`;

const HELP_HTML = `
  <h1 class="page-title">
    <span class="page-title-icon" aria-hidden="true">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
    </span>
    <span class="page-title-text">Help centre</span>
    <span class="info-tip">
      <button type="button" class="info-tip-btn" aria-label="About this help centre" aria-expanded="false" aria-controls="tip-help-page">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
      </button>
      <span class="info-tip-panel" id="tip-help-page" role="tooltip">Complete guide to every screen, option, and workflow in Easy Billing (v<span data-docs-version></span>). Use the contents list to jump, or scroll in order.</span>
    </span>
  </h1>
  <p class="page-quick-links muted small">
    <a href="#/about" class="text-link">About</a>
    <span class="page-quick-sep" aria-hidden="true">·</span>
    <a href="#/help/help-faq" class="text-link">FAQs</a>
    <span class="page-quick-sep" aria-hidden="true">·</span>
    <a href="#/dashboard" class="text-link">Dashboard</a>
  </p>

  <nav class="docs-toc card form-block" aria-label="Help contents">
    <h2 class="docs-h2">Contents</h2>
    <ol class="docs-toc-list">
      <li><a href="#/help/help-start">Getting started</a></li>
      <li><a href="#/help/help-nav">Navigation &amp; layout</a></li>
      <li><a href="#/help/help-auth">Sign in, profile &amp; account</a></li>
      <li><a href="#/help/help-settings">Business settings</a></li>
      <li><a href="#/help/help-dashboard">Dashboard</a></li>
      <li><a href="#/help/help-reports">Reports</a></li>
      <li><a href="#/help/help-invoice">Create &amp; edit GST invoice</a></li>
      <li><a href="#/help/help-preview">Preview, generate &amp; save</a></li>
      <li><a href="#/help/help-view">Invoice view, print &amp; PDF</a></li>
      <li><a href="#/help/help-history">Invoice register</a></li>
      <li><a href="#/help/help-qo">Quick orders</a></li>
      <li><a href="#/help/help-customers">Customers &amp; payments</a></li>
      <li><a href="#/help/help-confirms">Confirmation prompts</a></li>
      <li><a href="#/help/help-workflows">End-to-end workflows</a></li>
      <li><a href="#/help/help-faq">FAQs (10)</a></li>
    </ol>
  </nav>

  <section id="help-start" class="docs-section card form-block">
    <h2 class="docs-h2">1. Getting started</h2>
    <ol class="docs-list">
      <li>Open the app over <strong>http://localhost</strong> or HTTPS (not a <code>file://</code> page). Run <code>npm run dev</code> for local development.</li>
      <li>Sign in with the email/password provided by your admin.</li>
      <li>Open <a href="#/settings" class="text-link">Business settings</a> and save seller name, address, phone, GSTIN, CGST/SGST %, bank details, and terms.</li>
      <li>Add customers (optional opening outstanding) or create your first invoice under <a href="#/create" class="text-link">New invoice</a>.</li>
      <li>Use Dashboard and Reports for overview; Invoice register for the full list.</li>
    </ol>
  </section>

  <section id="help-nav" class="docs-section card form-block">
    <h2 class="docs-h2">2. Navigation &amp; layout</h2>
    <h3 class="docs-h3">Sidebar groups</h3>
    <ul class="docs-list">
      <li><strong>Overview</strong> — Dashboard, Reports</li>
      <li><strong>Billing</strong> — New invoice, Invoices (register), Quick orders</li>
      <li><strong>Parties</strong> — Customers</li>
      <li><strong>Account</strong> — Business settings, About, Help, Profile (Open profile / Sign out)</li>
    </ul>
    <h3 class="docs-h3">Pin / unpin (large screens)</h3>
    <p>Use the panel icon next to the logo: <strong>Collapse sidebar (unpin)</strong> hides the docked sidebar and shows a top menu button; <strong>Pin sidebar open</strong> docks it again. Preference is saved in the browser.</p>
    <h3 class="docs-h3">Mobile</h3>
    <p>Hamburger opens the drawer; backdrop or ✕ closes it. Breadcrumbs appear under the top bar when signed in.</p>
    <h3 class="docs-h3">Footer</h3>
    <p>Product links, WhatsApp support, About notes, app version, and copyright.</p>
  </section>

  <section id="help-auth" class="docs-section card form-block">
    <h2 class="docs-h2">3. Sign in, profile &amp; account</h2>
    <ul class="docs-list">
      <li><strong>Email / Password</strong> — required; password min 6 characters; show/hide eye toggles</li>
      <li><strong>Remember email</strong> — stores email locally for next visit</li>
      <li><strong>Forgot password?</strong> — enter email first; sends Firebase reset link</li>
      <li><strong>Create an account</strong> — opens “Account creation unavailable”; contact admin via WhatsApp 6383154719</li>
      <li><strong>Profile</strong> — email (read-only), change password (if password sign-in), save display name, close</li>
      <li><strong>Sign out</strong> — confirm, then returns to login</li>
    </ul>
  </section>

  <section id="help-settings" class="docs-section card form-block">
    <h2 class="docs-h2">4. Business settings — every option</h2>
    <h3 class="docs-h3">Seller</h3>
    <ul class="docs-list">
      <li>Business / seller name* · Address* · Phone*</li>
      <li>GSTIN · Email · State name · State code · PAN · UDYAM Reg No. · Contact (additional)</li>
    </ul>
    <h3 class="docs-h3">GST rates</h3>
    <ul class="docs-list">
      <li>CGST % (default 2.5) · SGST % (default 2.5) — used for intra-state; IGST = sum for inter-state</li>
    </ul>
    <h3 class="docs-h3">Bank (printed on invoice)</h3>
    <ul class="docs-list">
      <li>Account holder name · Bank name · Branch · Account number · IFSC</li>
    </ul>
    <h3 class="docs-h3">Footer &amp; terms</h3>
    <ul class="docs-list">
      <li>Jurisdiction line (optional) · Terms &amp; conditions (textarea printed on invoice)</li>
    </ul>
    <p>Fields open in <strong>read-only mode</strong> to prevent accidental edits. Click <strong>Edit settings</strong> to unlock, then <strong>Save settings</strong> (asks for confirmation) or <strong>Cancel</strong>. Account period on invoices is <em>not</em> a setting — it is computed from invoice date (India FY Apr–Mar).</p>
    <h3 class="docs-h3">App refresh</h3>
    <p>Shows version. <strong>Hard refresh</strong> clears Cache Storage, unregisters service workers, and reloads (confirm first). Use if the UI looks outdated after an update.</p>
  </section>

  <section id="help-dashboard" class="docs-section card form-block">
    <h2 class="docs-h2">5. Dashboard — options &amp; behaviour</h2>
    <ul class="docs-list">
      <li>Loads invoices for the last <strong>36 months</strong>; customer outstanding is live from the directory</li>
      <li><strong>Account period (India FY)</strong> — All FYs in window, or a specific FY label</li>
      <li><strong>KPI cards</strong> (click for detail): Total billed · Collected · Outstanding · Invoices (avg ticket) · CGST · SGST · IGST</li>
      <li><strong>Charts</strong> (click to expand): invoice count by status · revenue by status · revenue by month (12) · daily revenue (30 days) · top customers · GST split · invoices by payment method</li>
      <li><strong>Quick orders strip</strong> — due date, line summary, Create invoice, dismiss (mark done with confirm), card opens detail modal with Mark as done / Create GST invoice</li>
      <li>Quick links: New GST invoice · Quick order · Customers · Invoice register · Business settings</li>
    </ul>
  </section>

  <section id="help-reports" class="docs-section card form-block">
    <h2 class="docs-h2">6. Reports — every filter &amp; export</h2>
    <h3 class="docs-h3">Filters</h3>
    <ul class="docs-list">
      <li><strong>Period</strong> — Today · Yesterday · This week · This month · This quarter · This year · Current FY (India) · Custom range (From / To)</li>
      <li><strong>Customer</strong> — All or one from directory</li>
      <li><strong>Payment status</strong> — All · Paid · Unpaid · Partial</li>
      <li><strong>Account period (India FY)</strong> — All (date range only) or specific FY</li>
    </ul>
    <h3 class="docs-h3">Actions</h3>
    <ul class="docs-list">
      <li><strong>Generate report</strong> — KPIs, charts, recent invoices table, summary by bucket</li>
      <li><strong>Download PDF</strong> — text report for the selected period</li>
      <li><strong>Download CSV</strong> — Invoice number, Account period, Date, Customer, Total, Paid, Due, Status, Payment method, CGST, SGST, IGST</li>
    </ul>
    <h3 class="docs-h3">KPIs shown</h3>
    <p>Invoices · Total billed · Collected on invoice · Due (filtered) · Avg ticket · GST total · Customer outstanding (all customers ledger)</p>
  </section>

  <section id="help-invoice" class="docs-section card form-block">
    <h2 class="docs-h2">7. Create &amp; edit GST invoice — every field</h2>
    <p>Routes: <code>#/create</code>, <code>?edit=</code>, <code>?customer=</code>, <code>?quickOrder=</code>.</p>
    <h3 class="docs-h3">Customer / buyer</h3>
    <ul class="docs-list">
      <li>Load saved customer (search by name) · Invoice date (drives FY numbering)</li>
      <li>Buyer: Name* · Address* · Phone* · State · State code · GSTIN · PAN / IT No. · Place of supply · Contact · Email</li>
    </ul>
    <h3 class="docs-h3">Consignee (Ship to)</h3>
    <ul class="docs-list">
      <li>Same as buyer (default on). If off: Consignee name* · address* · State · State code · GSTIN · phone · email</li>
    </ul>
    <h3 class="docs-h3">Invoice &amp; dispatch (optional)</h3>
    <ul class="docs-list">
      <li>Delivery note · Mode/terms of payment · Reference No. · Reference date · Other references</li>
      <li>Buyer’s order No. · Order dated · Dispatch Doc No. · Delivery note date · Dispatched through · Destination</li>
      <li>Bill of Lading / LR-RR No. · B/L or LR date · Motor Vehicle No. · Terms of delivery</li>
    </ul>
    <h3 class="docs-h3">Payment on this invoice</h3>
    <ul class="docs-list">
      <li>Status*: Unpaid · Partial · Paid in full</li>
      <li>Method*: Credit sale · Cash · UPI · Bank transfer · Cheque · Card</li>
      <li>Amount received on this invoice — only when Partial</li>
      <li>Hint shows balance before this invoice (dues or advance)</li>
    </ul>
    <h3 class="docs-h3">Tax &amp; other</h3>
    <ul class="docs-list">
      <li>e-Way Bill No. (optional)</li>
      <li>Transaction type: Intra-state (CGST+SGST) · Inter-state (IGST) — confirm if changing while editing</li>
      <li>Line items: Item name · HSN/SAC · Qty · Per (e.g. Kgs) · Rate · Amount · Add item · remove row</li>
      <li>Live totals: Taxable · CGST/SGST or IGST · Total</li>
    </ul>
    <p>Edit mode locks invoice number and date. Paid invoices show a strong warning before edit.</p>
  </section>

  <section id="help-preview" class="docs-section card form-block">
    <h2 class="docs-h2">8. Preview → generate / save workflow</h2>
    <ol class="docs-list">
      <li>Fill the form → <strong>Preview invoice</strong> / <strong>Preview changes</strong></li>
      <li>Review modal: Back to edit, or Generate / Save (with confirmation)</li>
      <li>New buyer without a saved customer → creates customer; existing → updates from form</li>
      <li>Seller name, address, and phone must be complete in settings or generate fails</li>
      <li>On success you open the saved invoice view; number/date assigned on first generate</li>
    </ol>
  </section>

  <section id="help-view" class="docs-section card form-block">
    <h2 class="docs-h2">9. Invoice view — live &amp; deleted</h2>
    <ul class="docs-list">
      <li><strong>Live</strong> (<code>#/invoice/id</code>): Back · Edit · Delete (confirm) · Download PDF · Print</li>
      <li><strong>Show company stamp</strong> checkbox · <strong>Invoice copy</strong>: Standard · Original for Recipient · Duplicate for Transporter</li>
      <li><strong>Deleted</strong> (<code>#/invoice-deleted/id</code>): read-only archive; no edit/delete; print/PDF/stamp/copy still work</li>
    </ul>
  </section>

  <section id="help-history" class="docs-section card form-block">
    <h2 class="docs-h2">10. Invoice register — filters &amp; bulk ZIP</h2>
    <ul class="docs-list">
      <li>Search: invoice no., customer, GSTIN, reference, HSN…</li>
      <li>Filter mode: Normal | Advanced</li>
      <li>Normal: Date range (All / Today / 7d / 30d / 90d / This month / Custom) · From/To · Account FY · Customer · Min/Max amount · Payment status (Any/Unpaid/Partial/Paid/<strong>Deleted</strong>) · Payment method</li>
      <li>Advanced: Invoice no. · Buyer GSTIN/PAN · Seller GSTIN/PAN · Place of supply · Location · Transport · Reference · HSN/item · Delivery note</li>
      <li>Apply filters · Clear all · Download filtered PDFs (ZIP) — max 100, confirm first</li>
      <li>Sort: Invoice date · Amount · Invoice number · Customer · Payment status (+ direction)</li>
      <li>Statuses: Paid · Partial · Unpaid · Deleted · Opening · pagination 25/page</li>
    </ul>
  </section>

  <section id="help-qo" class="docs-section card form-block">
    <h2 class="docs-h2">11. Quick orders — every option</h2>
    <ul class="docs-list">
      <li>Form: Customer name* · Phone · Send/deliver by · Product lines (Product · Qty · Unit default Pcs) · Notes · Save / Update · Cancel edit</li>
      <li>List: Create GST invoice · Edit · Mark done (confirm) · Delete (confirm)</li>
      <li>Convert opens New invoice with prefilled buyer/lines; set rates/tax on the invoice form</li>
    </ul>
  </section>

  <section id="help-customers" class="docs-section card form-block">
    <h2 class="docs-h2">12. Customers &amp; payments — every option</h2>
    <ul class="docs-list">
      <li>Search · Sort by Name | Outstanding · reverse · Add customer</li>
      <li>Card: Outstanding · Use in invoice · Show invoices · Record payment · Edit · Delete (confirm)</li>
      <li>Add/Edit: buyer fields (same family as invoice) · <strong>Opening outstanding</strong> on Add only · consignee same-as-buyer</li>
      <li>Record payment: amount* · date* · tick opening/invoices · method (Cash/UPI/Bank/Cheque/Card/Other) · note · confirm · FIFO when rows unticked</li>
      <li>Recent transactions · Revoke payment (confirm) restores balances</li>
      <li>Show invoices modal: amounts, balances, status, includes deleted rows</li>
    </ul>
  </section>

  <section id="help-confirms" class="docs-section card form-block">
    <h2 class="docs-h2">13. Confirmation prompts</h2>
    <p>Major actions open Proceed / Cancel: generate/save invoice, delete invoice/customer/quick order, add/edit customer, save/update quick order, revoke/record payment, edit paid invoice, change tax type while editing, save settings (or discard unsaved edits), save profile name, hard refresh, bulk ZIP, mark order done, sign out, and change password.</p>
  </section>

  <section id="help-workflows" class="docs-section card form-block">
    <h2 class="docs-h2">14. End-to-end workflows (nothing left out)</h2>
    <h3 class="docs-h3">A. First invoice</h3>
    <p>Settings → New invoice → buyer/lines/tax → Preview → confirm Generate → view/print/PDF.</p>
    <h3 class="docs-h3">B. Returning customer</h3>
    <p>Customers → Use in invoice, or search on create form → complete lines → generate.</p>
    <h3 class="docs-h3">C. Opening balance then collections</h3>
    <p>Add customer with opening outstanding → later Record payment (tick opening first or let FIFO apply).</p>
    <h3 class="docs-h3">D. Partial invoice + later payment</h3>
    <p>Create with Partial + amount on invoice → collect rest via Customers → Record payment.</p>
    <h3 class="docs-h3">E. Quick order to bill</h3>
    <p>Quick orders → save → Dashboard/list → Create GST invoice → generate → Mark done when finished.</p>
    <h3 class="docs-h3">F. Edit / delete invoice</h3>
    <p>Register or view → Edit (paid warning if needed) → Preview changes → Save. Or Delete (archive + balance adjust when possible).</p>
    <h3 class="docs-h3">G. Period reporting</h3>
    <p>Reports → set period/filters → Generate → PDF or CSV.</p>
    <h3 class="docs-h3">H. Bulk archive download</h3>
    <p>Register → filters → Download filtered PDFs (ZIP) → confirm.</p>
    <h3 class="docs-h3">I. Inter-state supply</h3>
    <p>Create → Transaction type Inter-state → IGST totals → optional e-Way bill → generate.</p>
    <h3 class="docs-h3">J. Account maintenance</h3>
    <p>Profile (name/password) · Sign out · Hard refresh · admin WhatsApp for new accounts.</p>
  </section>

  <section id="help-faq" class="docs-section card form-block">
    <h2 class="docs-h2">15. FAQs</h2>

    <details class="docs-faq">
      <summary>1. Why can’t I create an account myself?</summary>
      <p>Self-serve signup is disabled. Account creation is admin-regulated. Message WhatsApp <a href="https://wa.me/916383154719" target="_blank" rel="noopener noreferrer">6383154719</a> to request access.</p>
    </details>
    <details class="docs-faq">
      <summary>2. Why won’t Generate invoice work?</summary>
      <p>Complete Business settings (seller name, address, phone). Fix validation errors on buyer, lines, and payment fields. Confirm the generate dialog. Check your network/Firebase connection.</p>
    </details>
    <details class="docs-faq">
      <summary>3. When is the invoice number assigned?</summary>
      <p>On Generate (first save), not on Preview. Numbers follow India FY (Apr–Mar) from the invoice date and restart each FY.</p>
    </details>
    <details class="docs-faq">
      <summary>4. What is the difference between CGST/SGST and IGST here?</summary>
      <p>Intra-state uses CGST + SGST from settings. Inter-state uses IGST at CGST% + SGST%. Changing type while editing asks for confirmation because tax recalculates.</p>
    </details>
    <details class="docs-faq">
      <summary>5. How does outstanding balance update?</summary>
      <p>Invoices change net due; payments and revokes adjust invoice rows and customer outstanding. Opening outstanding is set when adding a customer. Soft-deleted invoices adjust balance when the full delete path succeeds.</p>
    </details>
    <details class="docs-faq">
      <summary>6. Can I edit a paid invoice?</summary>
      <p>Yes, but you must confirm a warning. Prefer correcting via payments/credit practices with your advisor; changing paid invoices can distort ledgers.</p>
    </details>
    <details class="docs-faq">
      <summary>7. What happens when I delete an invoice?</summary>
      <p>It is archived (filterable as Deleted), removed from the live register, and customer outstanding is adjusted when rules allow. Older archives may lack line items. Print/PDF still work on the deleted view.</p>
    </details>
    <details class="docs-faq">
      <summary>8. How do quick orders differ from invoices?</summary>
      <p>Quick orders are reminders (name, phone, due date, product lines, notes) without tax totals. Convert them with Create GST invoice, then set rates and generate a real invoice.</p>
    </details>
    <details class="docs-faq">
      <summary>9. Why is my sidebar missing on a large screen?</summary>
      <p>It may be unpinned. Use the top menu button to open it, then the panel icon to <strong>Pin sidebar open</strong>. On phones the menu is always a drawer.</p>
    </details>
    <details class="docs-faq">
      <summary>10. The screen looks outdated after an update — what should I do?</summary>
      <p>Open Business settings → Hard refresh (confirm). That clears caches and service workers and reloads the latest files. Sign-in and cloud data are unchanged.</p>
    </details>
  </section>

  <p class="muted small docs-end">Still stuck? WhatsApp <a href="https://wa.me/916383154719" target="_blank" rel="noopener noreferrer">6383154719</a> · <a href="#/about" class="text-link">About Easy Billing</a></p>
`;
