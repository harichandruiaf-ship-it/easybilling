/**
 * Shared avatar / profile picture renderer with deterministic colored initials fallback.
 */

const AVATAR_PALETTE = [
  "#1a5f4a",
  "#0f766e",
  "#0369a1",
  "#4338ca",
  "#7c3aed",
  "#b45309",
  "#be123c",
  "#334155",
];

export function getInitials(name, fallback = "") {
  const clean = String(name || fallback || "U").trim();
  const parts = clean.split(/[\s._@-]+/).filter(Boolean);
  if (!parts.length) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function pickAvatarColor(seed) {
  const s = String(seed || "user");
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

/**
 * Renders either a circular photo or initials badge inside `el`.
 * @param {HTMLElement | null} el
 * @param {{ photoUrl?: string, name?: string, email?: string }} userInfo
 */
export function renderAvatarInto(el, { photoUrl = "", name = "", email = "" } = {}) {
  if (!el) return;
  const cleanUrl = String(photoUrl || "").trim();
  const initials = getInitials(name, email);
  const bg = pickAvatarColor(email || name);

  el.innerHTML = "";
  if (cleanUrl) {
    const img = document.createElement("img");
    img.src = cleanUrl;
    img.alt = "";
    img.className = "eb-avatar-img";
    img.referrerPolicy = "no-referrer";
    img.onerror = () => {
      el.innerHTML = "";
      el.style.backgroundColor = bg;
      el.textContent = initials;
    };
    el.style.backgroundColor = "transparent";
    el.appendChild(img);
  } else {
    el.style.backgroundColor = bg;
    el.textContent = initials;
  }
}

/**
 * Updates every user avatar across header, sidebar, profile dropdown, and profile modal.
 */
export function syncAllUserAvatars(userInfo) {
  document.querySelectorAll("[data-user-avatar]").forEach((el) => {
    renderAvatarInto(el, userInfo);
  });
  const cleanName = String(userInfo?.name || "").trim() || String(userInfo?.email || "Account").split("@")[0];
  document.querySelectorAll("[data-user-display-name]").forEach((el) => {
    el.textContent = cleanName;
  });
  document.querySelectorAll("[data-user-display-email]").forEach((el) => {
    el.textContent = String(userInfo?.email || "");
  });
}
