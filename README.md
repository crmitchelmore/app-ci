# App CI

Reusable GitHub Actions for application repositories. Pin consumers to a reviewed full commit SHA. Keep event filters, runner selection for native jobs, signing and publication approvals in the consuming repository.

| Entry point | Inputs | Behaviour |
| --- | --- | --- |
| `actions/verify-ios-sdk` | `archive`, optional `minimum-major` (default 27) | Read the main app's binary or XML Info.plist from an existing device xcarchive. Fail if its SDK is missing, ambiguous or below the configured floor. Run immediately after archiving, before export or upload. |
| `actions/wait-for-ios-build` | `app-id` or `bundle-id`, `version`, `build`, optional `timeout-minutes` (default 150) | Poll the matching iOS upload. On rejection, fail with Apple’s error codes. On completion, return the linked valid build as `build_id`. |
| `.github/workflows/node-test.yml` | `test-file` | Run a repository-owned Node test file with read-only checkout on hosted Ubuntu. |
| `actions/verify-macos-toolchain` | `architecture` (e.g. `arm64`) | Verify macOS, the requested architecture, Xcode and Git on the current runner. No checkout required. |
| `actions/bun-ci` | None | After checkout, install from the frozen Bun lockfile, lint, test and build. |
| `.github/workflows/rust-ci.yml` | Optional `apt-packages` | Run Cargo tests and Clippy on hosted Linux with a locked dependency graph. |
| `.github/workflows/npm-ci.yml` | `node-version` | On hosted Ubuntu, install from the root lockfile, build, then run lint and tests when the package defines them. Needs only contents read permission. |

The SDK check reads the toolchain stamp produced by the build. Deployment targets, signing entitlements, embedded component checks and App Store Connect processing remain the responsibility of the release pipeline.

Run the archive checker locally with `python3 actions/verify-ios-sdk/verify.py MyApp.xcarchive 27`. Run its regression tests with `python3 -m unittest discover -s tests -v`.

For the processing wait, pass the signing key as step-scoped `ASC_PRIVATE_KEY` or supply the installed key’s `ASC_KEY_PATH`, with its `ASC_KEY_ID` and `ASC_ISSUER_ID`. The action makes read requests to App Store Connect and refreshes its authorization on each attempt. Keep distribution, beta groups and release credentials in the caller. Run the processing tests with `node --test tests/*.test.mjs`.
