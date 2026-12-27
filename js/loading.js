const DEFAULT_MSG = "Loading…";
let nextToken = 1;
/** @type {Array<{ token: number, message: string }>} */
const activeOps = [];

function syncOverlay() {
  const el = document.getElementById("app-loading-overlay");
  if (!el) return;
  const body = document.body;
  if (activeOps.length === 0) {
    el.classList.add("hidden");
    el.setAttribute("aria-hidden", "true");
    el.removeAttribute("aria-busy");
    if (body) body.classList.remove("app-loading-active");
    return;
  }
  el.classList.remove("hidden");
  el.setAttribute("aria-hidden", "false");
  el.setAttribute("aria-busy", "true");
  if (body) body.classList.add("app-loading-active");
  const t = el.querySelector(".app-loading-text");
  if (t) t.textContent = activeOps[activeOps.length - 1].message || DEFAULT_MSG;
}

export function showLoading(message = DEFAULT_MSG) {
  const token = nextToken++;
  activeOps.push({ token, message: message || DEFAULT_MSG });
  syncOverlay();
  return token;
}

export function hideLoading(token) {
  if (activeOps.length === 0) return;
  if (typeof token === "number") {
    const idx = activeOps.findIndex((op) => op.token === token);
    if (idx !== -1) activeOps.splice(idx, 1);
  } else {
    activeOps.pop();
  }
  syncOverlay();
}

export async function withLoading(fn, message = DEFAULT_MSG) {
  const token = showLoading(message);
  try {
    return await fn();
  } finally {
    hideLoading(token);
  }
}
