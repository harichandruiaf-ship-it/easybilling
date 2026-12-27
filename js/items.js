/**
 * Reusable product/service catalog CRUD (Firestore `items` collection scoped by `userId`).
 */
import {
  collection,
  addDoc,
  doc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  where,
  serverTimestamp,
} from "firebase/firestore";
import { round2 } from "./invoice-math.js";

/**
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} uid
 */
export async function listItems(db, uid) {
  const q = query(collection(db, "items"), where("userId", "==", uid));
  const snap = await getDocs(q);
  const rows = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => !r.archived);
  rows.sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" }));
  return rows;
}

/**
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} uid
 */
export async function addItem(db, uid, data) {
  const name = String(data?.name || "").trim();
  if (!name) throw new Error("Item name is required.");
  const rate = round2(Math.max(0, Number(data?.rate) || 0));
  const ref = await addDoc(collection(db, "items"), {
    userId: uid,
    name,
    hsn: String(data?.hsn || "").trim(),
    unit: String(data?.unit || "Kgs").trim() || "Kgs",
    rate,
    gstPercent: round2(Math.max(0, Math.min(100, Number(data?.gstPercent) || 0))),
    archived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

/**
 * @param {import('firebase/firestore').Firestore} db
 */
export async function updateItem(db, itemId, data) {
  const ref = doc(db, "items", itemId);
  const name = String(data?.name || "").trim();
  if (!name) throw new Error("Item name is required.");
  await updateDoc(ref, {
    name,
    hsn: String(data?.hsn || "").trim(),
    unit: String(data?.unit || "Kgs").trim() || "Kgs",
    rate: round2(Math.max(0, Number(data?.rate) || 0)),
    gstPercent: round2(Math.max(0, Math.min(100, Number(data?.gstPercent) || 0))),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Soft-archive an item so historical invoices remain unaffected.
 * @param {import('firebase/firestore').Firestore} db
 */
export async function archiveItem(db, itemId) {
  await updateDoc(doc(db, "items", itemId), {
    archived: true,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Hard-delete an unused item.
 * @param {import('firebase/firestore').Firestore} db
 */
export async function deleteItem(db, itemId) {
  await deleteDoc(doc(db, "items", itemId));
}
