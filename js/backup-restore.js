/**
 * Validated JSON backup parser & safe Firestore restore scoped strictly to `uid`.
 */
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { saveUserSettings } from "./auth.js";

/**
 * Parses and validates an Easy Billing backup JSON string.
 * @param {string} rawText
 */
export function parseAndValidateBackupJson(rawText) {
  let data;
  try {
    data = JSON.parse(String(rawText || ""));
  } catch (_) {
    throw new Error("Invalid JSON file. Choose a backup downloaded from Easy Billing.");
  }
  if (!data || typeof data !== "object") {
    throw new Error("Backup file is empty or malformed.");
  }
  const customers = Array.isArray(data.customers) ? data.customers.filter((x) => x && typeof x === "object") : [];
  const invoices = Array.isArray(data.invoices) ? data.invoices.filter((x) => x && typeof x === "object") : [];
  const items = Array.isArray(data.items) ? data.items.filter((x) => x && typeof x === "object") : [];
  const quickOrders = Array.isArray(data.quickOrders) ? data.quickOrders.filter((x) => x && typeof x === "object") : [];
  const settings = data.settings && typeof data.settings === "object" ? data.settings : null;

  if (!customers.length && !invoices.length && !items.length && !quickOrders.length && !settings) {
    throw new Error("Backup file contains no recognizable Easy Billing data.");
  }
  return {
    exportedAt: data.exportedAt || "",
    settings,
    customers,
    invoices,
    items,
    quickOrders,
  };
}

function stripIdAndForceOwner(row, uid) {
  const copy = { ...row };
  const id = typeof copy.id === "string" && copy.id.trim() ? copy.id.trim() : null;
  delete copy.id;
  copy.userId = uid;
  return { id, data: copy };
}

/**
 * Restores a validated backup into Firestore under the signed-in user's `uid`.
 * Uses `setDoc(..., { merge: true })` so existing unrelated documents are untouched.
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} uid
 */
export async function restoreBackupToFirestore(db, uid, backup) {
  if (!db || !uid) throw new Error("Sign in before restoring a backup.");
  const counts = { settingsRestored: false, customers: 0, items: 0, invoices: 0, quickOrders: 0 };

  if (backup.settings && (backup.settings.sellerName || backup.settings.sellerAddress || backup.settings.sellerPhone)) {
    await saveUserSettings(uid, backup.settings);
    counts.settingsRestored = true;
  }

  for (const row of backup.customers || []) {
    const { id, data } = stripIdAndForceOwner(row, uid);
    if (!id) continue;
    await setDoc(doc(db, "customers", id), { ...data, restoredAt: serverTimestamp() }, { merge: true });
    counts.customers += 1;
  }

  for (const row of backup.items || []) {
    const { id, data } = stripIdAndForceOwner(row, uid);
    if (!id) continue;
    if (typeof data.rate !== "number" || Number.isNaN(data.rate) || data.rate < 0) data.rate = 0;
    await setDoc(doc(db, "items", id), { ...data, restoredAt: serverTimestamp() }, { merge: true });
    counts.items += 1;
  }

  for (const row of backup.invoices || []) {
    const { id, data } = stripIdAndForceOwner(row, uid);
    if (!id) continue;
    if (typeof data.total !== "number" || Number.isNaN(data.total) || data.total < 0) data.total = 0;
    await setDoc(doc(db, "invoices", id), { ...data, restoredAt: serverTimestamp() }, { merge: true });
    counts.invoices += 1;
  }

  for (const row of backup.quickOrders || []) {
    const { id, data } = stripIdAndForceOwner(row, uid);
    if (!id) continue;
    await setDoc(doc(db, "quickOrders", id), { ...data, restoredAt: serverTimestamp() }, { merge: true });
    counts.quickOrders += 1;
  }

  return counts;
}
