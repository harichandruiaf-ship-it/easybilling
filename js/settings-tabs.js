/**
 * Enterprise tabbed Business Settings controller, GST slab preset pills,
 * Account Holder quick-fill, and enhanced GSTIN -> PAN + State + Jurisdiction autofill.
 */
import { stateFromGstin } from "./gst-helpers.js";
import { showToast } from "./toast.js";

const TAB_STORAGE_KEY = "easybilling_settings_tab_v1";

export function setupSettingsTabs() {
  const nav = document.getElementById("settings-tabs-nav");
  if (!nav) return;
  const tabs = [...nav.querySelectorAll("[data-settings-tab]")];
  const panels = [...document.querySelectorAll("[data-settings-panel]")];
  if (!tabs.length || !panels.length) return;

  function activate(key, { persist = true } = {}) {
    const valid = tabs.some((t) => t.getAttribute("data-settings-tab") === key)
      ? key
      : tabs[0].getAttribute("data-settings-tab");
    tabs.forEach((t) => {
      const active = t.getAttribute("data-settings-tab") === valid;
      t.classList.toggle("is-active", active);
      t.setAttribute("aria-selected", active ? "true" : "false");
    });
    panels.forEach((p) => {
      const active = p.getAttribute("data-settings-panel") === valid;
      p.hidden = !active;
      p.classList.toggle("hidden", !active);
    });
    if (persist) {
      try {
        localStorage.setItem(TAB_STORAGE_KEY, valid);
      } catch (_) {
        /* ignore */
      }
    }
  }

  let initial = tabs[0].getAttribute("data-settings-tab");
  try {
    const saved = localStorage.getItem(TAB_STORAGE_KEY);
    if (saved) initial = saved;
  } catch (_) {
    /* ignore */
  }
  activate(initial, { persist: false });

  nav.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-settings-tab]");
    if (!btn) return;
    activate(btn.getAttribute("data-settings-tab"));
  });

  // GST Slab preset pills (0%, 5%, 12%, 18%, 28%)
  const slabWrap = document.getElementById("gst-slab-presets");
  const cgstInp = document.getElementById("set-cgst-pct");
  const sgstInp = document.getElementById("set-sgst-pct");

  function syncActiveSlabPill() {
    if (!slabWrap) return;
    const total = Math.round(((parseFloat(cgstInp?.value) || 0) + (parseFloat(sgstInp?.value) || 0)) * 100) / 100;
    slabWrap.querySelectorAll("[data-gst-slab]").forEach((btn) => {
      const v = Number(btn.getAttribute("data-gst-slab"));
      const match = Math.abs(v - total) < 0.01 && Math.abs((parseFloat(cgstInp?.value) || 0) - v / 2) < 0.01;
      btn.classList.toggle("is-active", match);
      btn.setAttribute("aria-pressed", match ? "true" : "false");
    });
  }

  slabWrap?.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-gst-slab]");
    if (!btn) return;
    if (document.getElementById("settings-fieldset")?.disabled) {
      showToast("Click Edit settings first to change GST slab.", { type: "info" });
      return;
    }
    const slab = Number(btn.getAttribute("data-gst-slab"));
    const half = slab / 2;
    if (cgstInp) cgstInp.value = String(half);
    if (sgstInp) sgstInp.value = String(half);
    syncActiveSlabPill();
    showToast(`Default GST set to ${slab}% (${half}% CGST + ${half}% SGST).`);
  });

  cgstInp?.addEventListener("input", syncActiveSlabPill);
  sgstInp?.addEventListener("input", syncActiveSlabPill);

  // "Same as Business Name" quick-fill for Account Holder
  document.getElementById("btn-acc-holder-copy")?.addEventListener("click", () => {
    if (document.getElementById("settings-fieldset")?.disabled) return;
    const biz = document.getElementById("set-name")?.value.trim() || "";
    const holder = document.getElementById("set-acc-holder");
    if (holder && biz) {
      holder.value = biz;
      holder.dispatchEvent(new Event("input", { bubbles: true }));
      showToast("Account holder copied from business name.");
    }
  });

  // Enhanced GSTIN blur: auto-fill PAN (chars 2-12) + Jurisdiction suggestion
  document.getElementById("set-gstin")?.addEventListener("blur", (e) => {
    const gstin = String(e.target?.value || "").trim().toUpperCase();
    if (gstin.length === 15) {
      const panInp = document.getElementById("set-pan");
      if (panInp && !panInp.value.trim()) {
        panInp.value = gstin.slice(2, 12);
      }
      const st = stateFromGstin(gstin);
      const jurInp = document.getElementById("set-jurisdiction");
      if (st && jurInp && !jurInp.value.trim()) {
        jurInp.value = `Subject to ${st.name} Jurisdiction`;
      }
    }
  });

  return { activate, syncActiveSlabPill };
}
