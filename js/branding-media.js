/**
 * Client-side image compression for business logo & stamp/signature uploads.
 * Resizes uploaded PNG/JPG/WebP into compact data URLs safe for Firestore user docs.
 */

const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

/**
 * @param {File} file
 * @param {{ maxWidth?: number, maxHeight?: number, maxBytes?: number }} [opts]
 * @returns {Promise<string>}
 */
export async function compressImageFileToDataUrl(file, opts = {}) {
  const { maxWidth = 360, maxHeight = 200, maxBytes = 120000 } = opts;
  if (!file || !ALLOWED_TYPES.has(file.type)) {
    throw new Error("Please select a PNG, JPG, or WebP image.");
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Image is too large (max 5 MB before compression).");
  }

  const rawUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Invalid or corrupted image file."));
    el.src = rawUrl;
  });

  const scale = Math.min(1, maxWidth / Math.max(1, img.width), maxHeight / Math.max(1, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  ctx.drawImage(img, 0, 0, w, h);

  let out = canvas.toDataURL("image/png");
  if (out.length > maxBytes) {
    out = canvas.toDataURL("image/webp", 0.85);
  }
  if (out.length > maxBytes) {
    out = canvas.toDataURL("image/jpeg", 0.78);
  }
  if (out.length > maxBytes) {
    throw new Error("Image is still too large after compression. Try a simpler logo/stamp.");
  }
  return out;
}
