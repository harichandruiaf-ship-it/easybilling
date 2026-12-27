# SOP 01 — First run: settings and verification

## Goal

Configure your **business profile**, **GST defaults**, **UPI/bank details**, and **branding** so new invoices and PDFs are accurate.

## Prerequisites

- You can sign in to Easy Billing (Email/Password or Google Sign-In).
- You know your **GSTIN**, **default intra-state CGST/SGST rates**, **bank details / UPI ID**, and optional **logo / stamp** image.

## Steps

1. Go to **Business settings** (`#/settings` from the sidebar menu) and click **Edit**.
2. Enter **seller legal name**, **address**, **phone**, and **GSTIN** (state name and 2-digit code auto-fill when you leave GSTIN).
3. Set **CGST and SGST** default percentages (intra-state defaults; IGST is derived automatically for inter-state supplies).
4. Enter **bank name, account, IFSC**, optional **UPI ID** (for invoice payment links & WhatsApp reminders), and **payment terms** / **jurisdiction line**.
5. Optionally set an **invoice number prefix** (up to 6 chars, e.g. `INV` — live preview enforces the 16-char GST Rule 46(b) limit).
6. Optionally upload a **business logo** and **stamp / signature** (PNG/JPG/WebP, auto-compressed locally).
7. Click **Save settings** and confirm.
8. Open **Dashboard** and verify no error toasts appear.

## Success criteria

- Settings persist after refresh (and show in your invoice branding header).
- Creating a **test invoice** (see SOP 02) shows your business details, logo, prefix, and tax split accurately.

## Common issues

- **Wrong tax split:** Check buyer vs seller state (intra vs inter-state) on the invoice form.
- **Firebase / permission errors:** Verify [firestore.rules](../../firestore.rules) are published to your Firebase project per [FIREBASE_SETUP.md](../../FIREBASE_SETUP.md).
