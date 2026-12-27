---
trigger: always_on
---

# Changelog & Semantic Versioning Rule

Whenever you prepare or create a git commit in this repository:

1. **Bump the application version** according to SemVer (`MAJOR.MINOR.PATCH`) based on the complexity and scope of the changes:
   - **PATCH (`x.y.Z`)**: Bug fixes, typo/copy updates, minor CSS tweaks, test additions, docs-only or config-only changes.
   - **MINOR (`x.Y.0`)**: New user-facing features, new modules/exports, significant UX/responsive enhancements, security hardening milestones, or backwards-compatible schema additions.
   - **MAJOR (`X.0.0`)**: Breaking data-model migrations (e.g., `/businesses/{id}` multi-tenant rewrite), major architectural overhauls, or breaking workflow changes.
2. **Keep the version synchronized** across all of these files:
   - `js/app-version.js` (`export const APP_VERSION = "X.Y.Z";`)
   - `package.json` (`"version": "X.Y.Z"`)
   - `index.html` (`<span id="footer-app-version">X.Y.Z</span>`)
3. **Update `CHANGELOG.md`** before committing:
   - Add a new dated section `## [X.Y.Z] — YYYY-MM-DD` at the top (below the header/unreleased section).
   - Summarize *what* changed (grouped under Added / Changed / Fixed / Security / Docs as appropriate).
   - List **every file changed, added, or deleted** in that commit under a `Files` bullet list.
   - Record the commit message (and commit SHA in the next update or after amending only if appropriate — never rewrite pushed history).
4. **Update `sw.js` `CACHE_NAME`** whenever precached JS/CSS/HTML/asset files change so PWAs pick up the release cleanly.
5. **Commit & push** when a requested phase or milestone is finished, after verification (`npm test` and `node --check` on modified JS files).
