# Web Alpha evidence and production promotion

## Automatic verification

The web action reads existing GitHub push runs and optionally an existing Vercel preview. It executes no code from the candidate. The reviewed caller selects the repository, branch, workflow filenames, job names, project, team and device checklist. Pin Shared App CI to a reviewed full SHA. Use the triggering run's head SHA. A pull request merge ref, a different branch or a successful sibling job cannot supply a required job result.

For Tally web, call the action after either `CI` or `E2E Tests` completes on main. Use a `workflow_run` trigger with `types: [completed]` and `branches: [main]`, guard for a same-repository push, and group by the source SHA. Grant only read access to Actions and contents. The [pilot](../.github/workflows/web-evidence-pilot.yml) contains the exact web and Playwright job names. Its PR trigger reads existing records for a fixed Tally commit. The hourly pilot resolves Tally main once and observes that exact SHA; intermediate commits between observations can be missed. Dispatch can verify an explicit SHA. All three paths read existing jobs. Retire the hourly pilot when the application owner installs the per-commit caller. Use code from the trusted default branch for the verifier and never check out or execute the triggering run's source in a privileged `workflow_run` job.

The `receipt` output and job log contain a JSON object with schema `web-alpha/v1`:

| Field | Evidence |
| --- | --- |
| `repository`, `branch`, `commit` | Exact candidate identity |
| `ci` | GitHub workflow path, run ID, attempt, repository ID, and successful required job IDs and links; a pending peer is recorded explicitly |
| `artifact` | Immutable Vercel deployment ID when a matching preview is verified; otherwise null |
| `signing` | Web deployment signing is inapplicable. Native applications need a separate signed-binary, identity and store-processing receipt |
| `publisher` | Vercel team, project, immutable deployment ID, preview target and READY state returned by the provider; otherwise null |
| `remainingDeviceTests` | Checks the caller still needs to perform on physical devices. A browser test run cannot complete these entries |
| `status` | `pending-ci`, `ci-verified` or `preview-verified` |

Missing peer runs and running jobs produce a pending receipt. Failed, skipped, ambiguous or mismatched jobs cause an error. When another workflow completes, re-read the same candidate. For publisher readback, supply its existing deployment ID and an independently configured team and project ID. Scope `VERCEL_READ_TOKEN` to the readback step. Only Vercel Git-source metadata bound to the numeric GitHub repository and exact SHA can verify a preview. CLI-only metadata, a test-report archive and a production deployment cannot fill that field. The action reports the provider's immutable deployment ID; it does not produce a byte digest or prove that browser tests ran against that deployment.

## Production activation

The reviewed application owner configures a separate, explicitly dispatched promotion workflow and a native GitHub `web-production` environment. A required human reviewer must approve the GitHub environment job before it can access production credentials. An eligible reviewer account must be independent of all automation identities. Reviewers must control their own credentials. Separate operator and reviewer accounts are needed when self-review prevention applies.

1. Inventory every publishing path, including Vercel Git integration, Convex deploy keys, bots, reusable workflows and external operators. Coordinate the cutover with their owners. Move production-only credentials into the protected environment and revoke equivalent repository/organization/bot credentials. Alternate paths must enforce the same promotion policy or be disabled.
2. Configure required independent human reviewers, prevent self-review, disable administrator bypass and allow only the literal `main` branch. Protect main and the release workflow against changes outside the vetted review path. Configure vetted numeric reviewer IDs in reviewed code independently of dispatch inputs. A missing setting, unknown reviewer, 404 or unsupported plan must block activation.
3. Remove automatic production publication. The explicit dispatch binds a full candidate SHA, immutable staged artifact identity and the release target. Re-read exact CI, staged production artifact provenance, test receipts and any required real-device results. A Vercel preview can rebuild with production settings when promoted. Bind approval and testing to the actual staged production deployment ID and corresponding Convex backend before domain assignment.
4. Run `actions/check-production-environment` in a read-only preflight job before declaring an environment job. This avoids implicitly creating an unprotected environment. The publish job must depend on successful preflight and must itself declare the literal `environment: web-production`. Inside that job, recheck candidate, environment policy and staged artifact immediately before privileged operations. Keep production credentials step-scoped. The preflight verifies settings and never approves a deployment.
5. Rehearse with an empty credential-free job under that same environment. Observe GitHub hold it for approval, reject an unauthorized attempt, and exercise the native rejection or approval path without publishing. Verify both providers' alternate release paths before enabling live jobs.

Existing Apple preflight, store review, submission and exact-build readback continue to apply to native callers. The web receipt conveys no Apple review decision.

The [automatic Tally caller](../examples/tally-web/alpha-verification.yml) and [credential-free promotion rehearsal](../examples/tally-web/production-rehearsal.yml) are installable examples outside the workflow directory. The rehearsal starts closed with an empty reviewer list. The application owner reviews the immutable action pins, replaces the empty list with vetted reviewer IDs and installs the examples through their normal PR process. Keep publisher credentials out of the rehearsal.

Tally’s release owner tracks the application-side workflow, reviewer and credential cutover in [Tally PR #266](https://github.com/crmitchelmore/tally/pull/266). The shared preflight and credential-free rehearsal use its literal `web-production` environment name. Keep the application’s run-approval readback in its publishing job.
