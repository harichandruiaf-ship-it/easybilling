/**
 * Inline “i” info tips — hover or click to read help text.
 */

const INFO_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;

let tipIdSeq = 0;

/**
 * @param {string} bodyHtml Safe HTML for the tip body (caller escapes dynamic values).
 * @param {{ label?: string }} [opts]
 */
export function infoTipHtml(bodyHtml, opts = {}) {
  const label = opts.label || "More information";
  const id = `info-tip-panel-${++tipIdSeq}`;
  return `<span class="info-tip">
    <button type="button" class="info-tip-btn" aria-label="${escapeAttr(label)}" aria-expanded="false" aria-controls="${id}">
      ${INFO_ICON}
    </button>
    <span class="info-tip-panel" id="${id}" role="tooltip">${bodyHtml}</span>
  </span>`;
}

function escapeAttr(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

export function setupInfoTips() {
  if (document.body.dataset.infoTipsWired === "1") return;
  document.body.dataset.infoTipsWired = "1";

  document.addEventListener("click", (e) => {
    const btn = e.target.closest?.(".info-tip-btn");
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      const tip = btn.closest(".info-tip");
      const open = !tip?.classList.contains("is-open");
      document.querySelectorAll(".info-tip.is-open").forEach((el) => {
        el.classList.remove("is-open");
        el.querySelector(".info-tip-btn")?.setAttribute("aria-expanded", "false");
      });
      if (tip && open) {
        tip.classList.add("is-open");
        btn.setAttribute("aria-expanded", "true");
      }
      return;
    }
    if (!e.target.closest?.(".info-tip")) {
      document.querySelectorAll(".info-tip.is-open").forEach((el) => {
        el.classList.remove("is-open");
        el.querySelector(".info-tip-btn")?.setAttribute("aria-expanded", "false");
      });
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    document.querySelectorAll(".info-tip.is-open").forEach((el) => {
      el.classList.remove("is-open");
      el.querySelector(".info-tip-btn")?.setAttribute("aria-expanded", "false");
    });
  });
}
