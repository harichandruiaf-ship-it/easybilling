import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  GoogleAuthProvider,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail,
  updateProfile,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
} from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";

let auth;
let db;

export function initAuthServices(app) {
  auth = getAuth(app);
  try {
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch (_) {
    db = getFirestore(app);
  }
  return { auth, db };
}

export function getAuthInstance() {
  return auth;
}

export function getDb() {
  return db;
}

export function mapAuthError(err) {
  const code = String(err?.code || "");
  const map = {
    "auth/invalid-credential": "Incorrect email or password.",
    "auth/wrong-password": "Incorrect email or password.",
    "auth/user-not-found": "No account found with that email.",
    "auth/invalid-email": "Enter a valid email address.",
    "auth/email-already-in-use": "An account with that email already exists.",
    "auth/weak-password": "Password must be at least 6 characters.",
    "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
    "auth/network-request-failed": "Network error. Check your internet connection.",
    "auth/user-disabled": "This account has been disabled. Contact support.",
    "auth/popup-closed-by-user": "Sign-in popup was closed before completing.",
    "auth/cancelled-popup-request": "Sign-in was cancelled. Try again.",
    "auth/account-exists-with-different-credential":
      "An account already exists with this email using a different sign-in method.",
    "auth/operation-not-allowed": "This sign-in method is not enabled in Firebase Console yet.",
    "auth/unauthorized-domain":
      "This domain is not authorized for sign-in. Add it in Firebase Console → Authentication → Settings → Authorized domains.",
  };
  return map[code] || (err?.message ? String(err.message) : "Authentication failed.");
}

export async function setAuthRememberPersistence(remember) {
  if (!auth) return;
  await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
}

export async function signUpUser(email, password, profile = {}) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  await ensureUserDoc(cred.user.uid, cred.user.email, profile);
  return cred.user;
}

export async function signInUser(email, password, { remember = true } = {}) {
  await setAuthRememberPersistence(remember);
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

function buildGoogleProvider() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return provider;
}

export async function signInWithGoogle({ remember = true } = {}) {
  await setAuthRememberPersistence(remember);
  const provider = buildGoogleProvider();
  try {
    const cred = await signInWithPopup(auth, provider);
    if (cred?.user) {
      await ensureUserDoc(cred.user.uid, cred.user.email || "", {
        fullName: cred.user.displayName || "",
        sellerEmail: cred.user.email || "",
      });
    }
    return cred.user;
  } catch (err) {
    if (err?.code === "auth/popup-blocked") {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

export async function completeGoogleRedirectIfAny() {
  if (!auth) return null;
  const cred = await getRedirectResult(auth);
  if (cred?.user) {
    await ensureUserDoc(cred.user.uid, cred.user.email || "", {
      fullName: cred.user.displayName || "",
      sellerEmail: cred.user.email || "",
    });
    return cred.user;
  }
  return null;
}

export function signOutUser() {
  return signOut(auth);
}

export async function sendPasswordResetToEmail(email) {
  await sendPasswordResetEmail(auth, email);
}

/** True if the signed-in user can change password via re-auth (email/password provider). */
export function userSupportsPasswordChange() {
  const u = auth?.currentUser;
  if (!u || !u.email) return false;
  return u.providerData.some((p) => p.providerId === "password");
}

/**
 * Updates Firebase Auth display name and `users/{uid}.fullName` (merge).
 * @param {string} uid
 * @param {string} fullName
 */
export async function updateUserFullName(uid, fullName) {
  const name = String(fullName || "").trim();
  const ref = doc(db, "users", uid);
  await setDoc(ref, { fullName: name, updatedAt: serverTimestamp() }, { merge: true });
  const u = auth.currentUser;
  if (u && u.uid === uid) {
    await updateProfile(u, { displayName: name });
  }
}

export async function updateUserPhoto(uid, photoDataUrl) {
  const clean = String(photoDataUrl || "").trim();
  const ref = doc(db, "users", uid);
  await setDoc(ref, { photoDataUrl: clean, updatedAt: serverTimestamp() }, { merge: true });
}

/**
 * @param {string} currentPassword
 * @param {string} newPassword
 */
export async function changePasswordWithReauth(currentPassword, newPassword) {
  const u = auth.currentUser;
  if (!u?.email) throw new Error("Not signed in.");
  const cred = EmailAuthProvider.credential(u.email, currentPassword);
  await reauthenticateWithCredential(u, cred);
  await updatePassword(u, newPassword);
}

export function onUserChanged(cb) {
  return onAuthStateChanged(auth, cb);
}

const defaultSeller = {
  fullName: "",
  sellerName: "",
  sellerSubtitle: "",
  sellerAddress: "",
  sellerPhone: "",
  sellerGstin: "",
  sellerEmail: "",
  sellerStateName: "",
  sellerStateCode: "",
  sellerPan: "",
  sellerUdyam: "",
  sellerContactExtra: "",
  bankName: "",
  bankBranch: "",
  accountHolderName: "",
  bankAccount: "",
  bankIfsc: "",
  sellerUpiId: "",
  sellerLogoDataUrl: "",
  sellerStampDataUrl: "",
  photoDataUrl: "",
  invoicePrefix: "",
  cgstPercent: 2.5,
  sgstPercent: 2.5,
  invoiceTerms: "",
  jurisdictionFooter: "",
};

export async function ensureUserDoc(uid, email, profile = {}) {
  const ref = doc(db, "users", uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return;
  const p = profile || {};
  const fullName = String(p.fullName || "").trim();
  const sellerEmail = String(p.sellerEmail || email || "").trim();
  await setDoc(ref, {
    email: email || "",
    ...defaultSeller,
    fullName,
    sellerEmail,
    createdAt: serverTimestamp(),
  });
}

export async function loadUserSettings(uid) {
  const ref = doc(db, "users", uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) return { ...defaultSeller, email: "" };
  const d = snap.data();
  return {
    email: d.email || "",
    fullName: d.fullName || "",
    sellerName: d.sellerName || "",
    sellerSubtitle: d.sellerSubtitle || "",
    sellerAddress: d.sellerAddress || "",
    sellerPhone: d.sellerPhone || "",
    sellerGstin: d.sellerGstin || "",
    sellerEmail: d.sellerEmail || "",
    sellerStateName: d.sellerStateName || "",
    sellerStateCode: d.sellerStateCode || "",
    sellerPan: d.sellerPan || "",
    sellerUdyam: d.sellerUdyam || "",
    sellerContactExtra: d.sellerContactExtra || "",
    bankName: d.bankName || "",
    bankBranch: d.bankBranch || "",
    accountHolderName: d.accountHolderName || "",
    bankAccount: d.bankAccount || "",
    bankIfsc: d.bankIfsc || "",
    sellerUpiId: d.sellerUpiId || "",
    sellerLogoDataUrl: d.sellerLogoDataUrl || "",
    sellerStampDataUrl: d.sellerStampDataUrl || "",
    photoDataUrl: d.photoDataUrl || "",
    invoicePrefix: String(d.invoicePrefix || "").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 6),
    cgstPercent: typeof d.cgstPercent === "number" ? d.cgstPercent : 2.5,
    sgstPercent: typeof d.sgstPercent === "number" ? d.sgstPercent : 2.5,
    invoiceTerms: d.invoiceTerms || "",
    jurisdictionFooter: d.jurisdictionFooter || "",
  };
}

export async function saveUserSettings(uid, settings) {
  const ref = doc(db, "users", uid);
  const cgst = Math.min(100, Math.max(0, Number(settings.cgstPercent) || 0));
  const sgst = Math.min(100, Math.max(0, Number(settings.sgstPercent) || 0));
  const payload = {
    sellerName: settings.sellerName,
    sellerAddress: settings.sellerAddress,
    sellerPhone: settings.sellerPhone,
    sellerGstin: settings.sellerGstin || "",
    sellerEmail: settings.sellerEmail || "",
    sellerStateName: settings.sellerStateName || "",
    sellerStateCode: settings.sellerStateCode || "",
    sellerPan: settings.sellerPan || "",
    sellerUdyam: settings.sellerUdyam || "",
    sellerContactExtra: settings.sellerContactExtra || "",
    bankName: settings.bankName || "",
    bankBranch: settings.bankBranch || "",
    accountHolderName: settings.accountHolderName || "",
    bankAccount: settings.bankAccount || "",
    bankIfsc: settings.bankIfsc || "",
    sellerUpiId: String(settings.sellerUpiId || "").trim(),
    cgstPercent: cgst,
    sgstPercent: sgst,
    invoiceTerms: settings.invoiceTerms || "",
    jurisdictionFooter: settings.jurisdictionFooter || "",
    updatedAt: serverTimestamp(),
  };
  if (typeof settings.sellerLogoDataUrl === "string") {
    payload.sellerLogoDataUrl = settings.sellerLogoDataUrl;
  }
  if (typeof settings.sellerStampDataUrl === "string") {
    payload.sellerStampDataUrl = settings.sellerStampDataUrl;
  }
  if (typeof settings.invoicePrefix === "string") {
    payload.invoicePrefix = settings.invoicePrefix.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 6);
  }
  if (typeof settings.sellerSubtitle === "string") {
    payload.sellerSubtitle = settings.sellerSubtitle;
  }
  await setDoc(ref, payload, { merge: true });
}
