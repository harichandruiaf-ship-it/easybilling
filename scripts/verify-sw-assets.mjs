/**
 * Verifies that every asset listed in sw.js ASSETS exists on disk,
 * and every local JS module under js/ is precached in sw.js.
 */
import { readFileSync, existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const swSrc = readFileSync(path.join(root, "sw.js"), "utf8");

const match = swSrc.match(/const\s+ASSETS\s*=\s*\[([\s\S]*?)\];/);
if (!match) {
  console.error("Could not find ASSETS array in sw.js");
  process.exit(1);
}

const assets = [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const normalized = new Set(assets.map((a) => a.replace(/^\.\//, "")));

const missingOnDisk = [];
for (const rel of normalized) {
  if (!existsSync(path.join(root, rel))) {
    missingOnDisk.push(rel);
  }
}

const jsFiles = readdirSync(path.join(root, "js"))
  .filter((f) => f.endsWith(".js"))
  .map((f) => `js/${f}`);

const missingInSw = jsFiles.filter((f) => !normalized.has(f));

if (missingOnDisk.length || missingInSw.length) {
  if (missingOnDisk.length) {
    console.error("Assets listed in sw.js but missing on disk:", missingOnDisk);
  }
  if (missingInSw.length) {
    console.error("JS modules under js/ missing from sw.js ASSETS:", missingInSw);
  }
  process.exit(1);
}

console.log(`SW check passed: ${normalized.size} precached assets verified, all ${jsFiles.length} js/*.js modules covered.`);
