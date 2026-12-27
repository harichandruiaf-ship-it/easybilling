# Easy Billing — Project Instructions

All contributors and AI agents working in this repository MUST follow these rules:

- **Changelog & Versioning:** See [.agents/rules/changelog-and-versioning.md](.agents/rules/changelog-and-versioning.md). Before every commit:
  1. Bump the SemVer version (`MAJOR.MINOR.PATCH`) based on change complexity/impact and keep it in sync in `js/app-version.js`, `package.json`, and `index.html` (`#footer-app-version`).
  2. Update `CHANGELOG.md` with the summary of changes and the **exact list of modified/added/deleted files** for that commit.
  3. Bump `CACHE_NAME` in `sw.js` whenever cached app assets change.
- **Verification before commit:** Run `npm test` and `node --check` on modified JS files before committing/pushing.
- **End-of-phase delivery:** Commit and push to `origin/main` at the end of each completed phase once checks pass.
