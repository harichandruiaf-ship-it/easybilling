/**
 * Web Speech API voice dictation helper for Quick Order notes.
 * Gracefully informs the user when the browser lacks SpeechRecognition support.
 */
import { showToast } from "./toast.js";

function getSpeechCtor() {
  if (typeof window === "undefined") return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

/**
 * Wires a toggle microphone button to append dictated speech into a target input/textarea.
 * @param {{ buttonId: string, targetId: string, lang?: string }} opts
 */
export function setupVoiceDictation({ buttonId, targetId, lang = "en-IN" }) {
  const btn = document.getElementById(buttonId);
  const target = document.getElementById(targetId);
  if (!btn || !target) return;

  const SpeechCtor = getSpeechCtor();
  if (!SpeechCtor) {
    btn.title = "Voice dictation is not supported in this browser (try Chrome or Edge).";
    btn.addEventListener("click", () => {
      showToast("Voice dictation is not supported in this browser. Try Chrome or Edge.", { type: "info" });
    });
    return;
  }

  let recognition = null;
  let listening = false;
  const idleLabel = btn.textContent || "Voice note";

  function stopUi() {
    listening = false;
    btn.classList.remove("is-listening");
    btn.setAttribute("aria-pressed", "false");
    btn.textContent = idleLabel;
  }

  btn.addEventListener("click", () => {
    if (listening && recognition) {
      recognition.stop();
      stopUi();
      return;
    }
    try {
      recognition = new SpeechCtor();
      recognition.lang = lang;
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onstart = () => {
        listening = true;
        btn.classList.add("is-listening");
        btn.setAttribute("aria-pressed", "true");
        btn.textContent = "Listening… (tap to stop)";
      };

      recognition.onresult = (event) => {
        const transcript = Array.from(event.results || [])
          .map((r) => r?.[0]?.transcript || "")
          .join(" ")
          .trim();
        if (!transcript) return;
        const existing = String(target.value || "").trim();
        const next = existing ? `${existing} ${transcript}` : transcript;
        target.value = target.maxLength > 0 ? next.slice(0, target.maxLength) : next;
        target.dispatchEvent(new Event("input", { bubbles: true }));
        showToast("Voice note added.");
      };

      recognition.onerror = (event) => {
        const code = String(event?.error || "");
        if (code === "not-allowed" || code === "service-not-allowed") {
          showToast("Microphone permission denied. Allow mic access in browser settings.", { type: "error" });
        } else if (code !== "aborted" && code !== "no-speech") {
          showToast(`Voice input error: ${code}`, { type: "error" });
        }
        stopUi();
      };

      recognition.onend = () => stopUi();
      recognition.start();
    } catch (ex) {
      stopUi();
      showToast(ex?.message || "Could not start voice dictation.", { type: "error" });
    }
  });
}
