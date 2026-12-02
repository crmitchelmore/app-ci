# App CI

Reusable GitHub Actions for application repositories. Pin consumers to a reviewed full commit SHA. Keep event filters, runner selection for native jobs, signing and publication approvals in the consuming repository.

| Entry point | Inputs | Behaviour |
| --- | --- | --- |
| `actions/verify-ios-sdk` | `archive`, optional `minimum-major` (default 27) | Read the main app's binary or XML Info.plist from an existing device xcarchive. Fail if its SDK is missing, ambiguous or below the configured floor. Run immediately after archiving, before export or upload. |
| `actions/wait-for-ios-build` | `app-id` or `bundle-id`, `version`, `build`, optional `timeout-minutes` (default 150) | Poll the matching iOS upload. On rejection, fail with Apple’s error codes. On completion, return the linked valid build as `build_id`. |
| `actions/app-store-review-gate` | `app-id`, `platform`, `version`, `build`, `require` | Read-only check of the App Store version and attached build. `preflight` blocks a conflicting version before any write, `submitted` requires an actual submission, and `approved` requires Apple to have approved that build. |
| `.github/workflows/node-test.yml` | `test-file` | Run a repository-owned Node test file with read-only checkout on hosted Ubuntu. |
| `actions/verify-macos-toolchain` | `architecture` (e.g. `arm64`) | Verify macOS, the requested architecture, Xcode and Git on the current runner. No checkout required. |
| `actions/bun-ci` | None | After checkout, install from the frozen Bun lockfile, lint, test and build. |
| `.github/workflows/rust-ci.yml` | Optional `apt-packages` | Run Cargo tests and Clippy on hosted Linux with a locked dependency graph. |
| `.github/workflows/npm-ci.yml` | `node-version` | On hosted Ubuntu, install from the root lockfile, build, then run lint and tests when the package defines them. Needs only contents read permission. |

The SDK check reads the toolchain stamp produced by the build. Deployment targets, signing entitlements, embedded component checks and App Store Connect processing remain the responsibility of the release pipeline.

Run the archive checker locally with `python3 actions/verify-ios-sdk/verify.py MyApp.xcarchive 27`. Run its regression tests with `python3 -m unittest discover -s tests -v`.

For the processing wait, pass the signing key as step-scoped `ASC_PRIVATE_KEY` or supply the installed key’s `ASC_KEY_PATH`, with its `ASC_KEY_ID` and `ASC_ISSUER_ID`. The action makes read requests to App Store Connect and refreshes its authorization on each attempt. Keep distribution, beta groups and release credentials in the caller. Run the processing tests with `node --test tests/*.test.mjs`.

Use the same credentials for the review gate. Run the shared `apple-store-preflight` skill on source, the signed archive, and listing before promotion. Its policy scan does not replace testing the reviewer's path or confirming privacy answers. Bind owner approval to a specific production identity, version and build, never “latest”. Run the review gate with `require: preflight` immediately before any submission write and write only if its `stage` output is `editable`. After submission, run it with `require: submitted`; later use `require: approved` for the acceptance check. A readback can lag; repeat the read, not the submission. A rejection or another active version needs reconciliation, not automatic withdrawal, replacement or a fabricated approval.

An owner-approved correction workflow may opt into `recover-draft: 'true'` on preflight only. This allows reusing one stale draft, or a rejected record whose previous attached build is demonstrably different from the candidate. It never allows an occupied review slot, an ambiguous set of drafts or resubmission of the same rejected build. Handle metadata-only corrections needing the same binary with the reviewer in App Store Connect.

## Web Alpha verification and production promotion

The [web release contract](docs/web-release-evidence.md) describes the read-only evidence action, the production environment preflight and the Tally web pilot.
