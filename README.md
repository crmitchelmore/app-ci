# App CI

Reusable GitHub Actions for application repositories. Pin consumers to a reviewed full commit SHA. Keep event filters, runner selection for native jobs, signing and publication approvals in the consuming repository.

| Entry point | Inputs | Behaviour |
| --- | --- | --- |
| `actions/verify-ios-sdk` | `archive`, optional `minimum-major` (default 27) | Read the main app's binary or XML Info.plist from an existing device xcarchive. Fail if its SDK is missing, ambiguous or below the configured floor. Run immediately after archiving, before export or upload. |
| `actions/verify-macos-toolchain` | `architecture` (e.g. `arm64`) | Verify macOS, the requested architecture, Xcode and Git on the current runner. No checkout required. |
| `.github/workflows/npm-ci.yml` | `node-version` | On hosted Ubuntu, install from the root lockfile, build, then run lint and tests when the package defines them. Needs only contents read permission. |

The SDK check reads the toolchain stamp produced by the build. Deployment targets, signing entitlements, embedded component checks and App Store Connect processing remain the responsibility of the release pipeline.

Run the archive checker locally with `python3 actions/verify-ios-sdk/verify.py MyApp.xcarchive 27`. Run its regression tests with `python3 -m unittest discover -s tests -v`.
