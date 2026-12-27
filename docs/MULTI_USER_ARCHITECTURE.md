# Multi-User & Multi-Business Architecture Blueprint

> Status: **Planned Blueprint** (for `v2.0.0` migration — does **not** alter current live `userId`-scoped Firestore data).

This document defines how Easy Billing scales from a single-owner app (`1 UID = 1 business`) to a **multi-user, multi-branch / multi-business platform** with Role-Based Access Control (RBAC), auditability, and DPDP compliance.

---

## 1. Target Firestore Tenant Schema

```text
/users/{uid}
  - email, fullName, phone, defaultBusinessId, preferences (theme, language)
  - createdAt, consentVersion, consentAcceptedAt

/businesses/{businessId}
  - name, gstin, pan, stateCode, stateName, address, phone, email, upiId, bankDetails
  - invoiceSeries: { prefix, suffix, padding, fiscalYearFormat }
  - plan: "free" | "pro" | "team"
  - createdBy, createdAt

  /members/{uid}
    - role: "owner" | "admin" | "accountant" | "staff" | "viewer"
    - status: "active" | "suspended"
    - invitedBy, joinedAt

  /invites/{inviteId}
    - emailOrPhone, role, tokenHash, expiresAt, createdBy, acceptedBy, acceptedAt

  /counters/{fyKey}
    - nextSeq (updated server-side or inside Cloud Function transaction)

  /customers/{customerId}
    - name, gstin, pan, stateCode, phone, creditLimit, paymentTermsDays, outstandingBalance, archived

  /items/{itemId}
    - name, hsn, unit, rate, gstPercent, cessPercent, stockQty, archived

  /invoices/{invoiceId}
    - docType: "tax_invoice" | "proforma" | "quotation" | "challan" | "credit_note" | "debit_note"
    - status: "issued" | "void" (never hard-delete finalized tax invoices)
    - linkedInvoiceId (for credit/debit notes & quote conversions)
    - createdBy, updatedBy, ...

  /payments/{paymentId}
    - amount, method, utrOrChequeRef, receivedDate, allocations[], status: "active" | "revoked"
    - recordedBy, revokedBy, revokeReason

  /ledger/{txId}              # Append-only! Client update/delete = false
    - type, debit, credit, refId, refNumber, createdBy, createdAt

  /quickOrders/{orderId}
  /expenses/{expenseId}       # Purchase/vendor bills for ITC & P&L
  /auditLogs/{logId}          # Append-only who/what/when/before-after diff
```

---

## 2. RBAC Permission Matrix

| Capability | Owner | Admin | Accountant | Staff / Cashier | Viewer / CA |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Create/view invoices & quick orders | ✅ | ✅ | ✅ | ✅ | Read-only |
| Void invoice / issue Credit or Debit Note | ✅ | ✅ | ✅ | ❌ | ❌ |
| Record payments | ✅ | ✅ | ✅ | Create only | ❌ |
| Revoke / edit payments | ✅ | ✅ | ✅ | ❌ | ❌ |
| Reports, GSTR-1, GSTR-3B, Tally XML | ✅ | ✅ | ✅ | ❌ | ✅ |
| Edit business GST / bank / branding | ✅ | ✅ | ❌ | ❌ | ❌ |
| Manage team, roles, delete business | ✅ | ❌ | ❌ | ❌ | ❌ |

---

## 3. Firestore Rules Skeleton (`/businesses/{businessId}`)

```text
function memberDoc(businessId) {
  return get(/databases/$(database)/documents/businesses/$(businessId)/members/$(request.auth.uid));
}
function hasRole(businessId, allowed) {
  return request.auth != null
    && memberDoc(businessId).data.status == "active"
    && memberDoc(businessId).data.role in allowed;
}
```

- Every subcollection scopes reads/writes through `hasRole(businessId, [...])`.
- `/ledger` and `/auditLogs`: `allow update, delete: if false;` (written via Cloud Functions or append-only rules).
- Keep `firebase-admin` / GSP e-invoice secrets strictly inside **Cloud Functions** (never client JS).

---

## 4. Zero-Downtime Migration Strategy

1. Create a one-time idempotent migration script (`scripts/migrate-to-businesses.mjs`) with `--dry-run` and `--project` safety flags.
2. For each existing `/users/{uid}`:
   - Create `/businesses/{uid}` (deterministic ID = existing `uid` for idempotency) with seller settings.
   - Create `/businesses/{uid}/members/{uid}` with `role: "owner", status: "active"`.
   - Copy `customers`, `items`, `invoices`, `deletedInvoices`, `quickOrders`, `moneyTransactions`, and `meta/invSeq_*`.
3. Dual-read fallback in app during rollout; flip `defaultBusinessId` after verifying row counts and closing balances match 100%.
4. Require **Firebase App Check** + **Firestore Emulator Rules Test Matrix** (`owner`, `admin`, `accountant`, `staff`, `viewer`, cross-business attacker) before enabling production writes.

---

## 5. DPDP Act Readiness Checklist

- [ ] Self-service full JSON/ZIP export (delivered in `v1.3.0` via **Backup JSON**).
- [ ] Self-service account deletion (`deleteUser` + scheduled cascading Cloud Function cleanup).
- [ ] Privacy policy acceptance version + timestamp stored on `/users/{uid}`.
- [ ] "Sign out of all devices" via Admin SDK `revokeRefreshTokens(uid)`.
