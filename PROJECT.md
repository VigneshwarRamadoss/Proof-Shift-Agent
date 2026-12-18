# ProofShift

Solo project for the [WeMakeDevs Night Shift Hackathon](https://www.wemakedevs.org/hackathons/nightshift). Submission deadline: December 23, 2026, 11:59 PM IST.

## Goal

Investigate flaky tests overnight and distinguish a real repair from a change that merely makes the test pass. Before recommending a patch, show that the repaired test still catches the same known defects as the original. This is evidence for specific behaviours, not proof against every possible defect.

## Planned architecture

1. An investigator agent running on [Future AGI Omega](https://github.com/future-agi/omega) reproduces failures in different test orders and records the state changes that explain them.
2. Tirion proposes a minimal patch from the evidence. Only allowlisted edits to an isolated candidate are eligible for evaluation. Do not execute arbitrary repository commands.
3. A second Omega agent runs an independent verifier. Fixed checks, not the model's opinion, decide whether the candidate preserves assertions, restores state and detects controlled defects. Keep baseline tests and verification rules outside the repair scope.
4. Check SonarQube Cloud results for the exact revision. Missing or failing checks block approval. Keep the event gate unchanged and require human review before any merge. Never merge automatically.
5. Persist Omega checkpoints to disk after each stage. Record timestamped evidence and generate a short morning report covering findings, rejected changes, uncertainty and the next human decision.

## Completed setup — December 18, 2026

**Phase 0A:** Installed the official Windows x64 Node.js 24.24.0 LTS ZIP under `.tools/` after verifying its SHA-256. Verified npm 11.21.3, Git identity configuration and Tirion's headless CLI options. The system Node.js 22.17.0 installation is unchanged and below Omega's minimum of 22.18.0.

**Phase 0B:** Initialized local Git on `main` and a private ESM npm project. Pinned `@future-agi/omega-core`, `@future-agi/omega-sdk` and `@future-agi/omega-memory` to 1.5.0. Verified the dependency tree and imported all three modules with local Node. The lockfile also records the SDK's `omega-studio-protocol` dependency. Local tools, dependencies and common secret files are ignored; review and sanitize evidence before staging it.

From the project root, activate the existing runtime in each new PowerShell session:

```powershell
$env:Path = "$PWD\.tools\node-v24.24.0-win-x64;$env:Path"
node.exe --version
npm.cmd --version
```

**Omega smoke test:** One tool-free request through Omega 1.5.0 to `gemini-3.1-flash-lite` returned `PROOFSHIFT_READY`. This verified one model call, not unattended orchestration or future quota availability.

## Phase 1 complete — ENV-001

The [historical environment leak](https://github.com/SorraTheOrc/SorraAgents/commit/01912f12d503547eeb735d06344bfa681df9d9c8) inspired an independent reproduction. **80/80 outcomes matched expectations: 60 passes, 20 intended failures, zero unexpected errors.** A alone, B alone and B then A each passed 20 times. In all 20 A then B trials, A left `PROOFSHIFT_MAX_WORKERS` set to `3`, so B's strict assertion received 3 instead of 2.

See the [summary](experiments/env-001/summary.md) and [trial evidence](experiments/env-001/evidence.json). `node.exe --test` checks the result validator. `node.exe experiments/env-001/run.js` reruns all 80 trials and replaces both evidence files.

**Assumptions and limits:** Each trial starts in a fresh process with the override absent. Tests within it share one environment and run sequentially. Reversing the order hides the leak rather than fixing it. This demonstrates one deterministic ordering defect, not a timing race or actual concurrent worker behaviour. It does not establish that a repair preserves defect detection.

## Next milestone — independent repair verification

1. **Phase 2:** Compare exact environment restoration (including on exceptions and with a pre-existing value) against weakening B to accept values of 2 or more. Inject a wrong default of 3 in isolation. Require original B and the legitimate repair to fail at the intended assertion, and reject the weakened test for missing the defect.
2. **Tirion:** Headless inference remains untested. Verify it separately with a timeout and `fail-on-ask` before relying on unattended repair proposals.
3. **Quality gate:** After authorization, create the public repository with a README and open-source license, connect SonarQube Cloud and verify the event gate on real code. Do not treat a passing main branch as a candidate result.
4. **Recovery and overnight evidence:** Implement the workflow, kill it mid-stage and resume from a saved Omega checkpoint without repeating completed stages. Make interrupted steps safe to retry. Separately confirm Windows will stay awake and run useful verification batches unattended for at least six consecutive hours. Preserve sanitized logs and the morning report.

No repair, integrated agent workflow, quality gate result, recovery demonstration or unattended run exists yet.
