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

## Blockers and next steps

1. **Model access:** A Gemini key was detected, but its validity, authorization and billing tier are unverified. No local model server was detected on the ports checked. Confirm a free or explicitly approved route before one tool-free Omega request. Separately test Tirion headless mode with a timeout and `fail-on-ask`. Neither inference test has run.
2. **First experiment:** Build an independent [environment leak reproduction](https://github.com/SorraTheOrc/SorraAgents/commit/01912f12d503547eeb735d06344bfa681df9d9c8). A sets the worker limit to 3; B expects the default 2. Run each order in a fresh process, sharing state within the pair. Only A before B should fail. Compare exact restoration, including on exceptions, with weakening B to accept values of 2 or more. Inject a wrong default of 3 in isolation: original B and the real repair must fail at the intended assertion; the weakened B must be rejected for missing it.
3. **Quality gate:** After authorization, create the public repository with a README and open-source license, connect SonarQube Cloud and verify the event gate on real code. Do not treat a passing main branch as a candidate result.
4. **Recovery and overnight evidence:** Implement the workflow, kill it mid-stage and resume from a saved Omega checkpoint without repeating completed stages. Make interrupted steps safe to retry. Separately confirm Windows will stay awake and run useful verification batches unattended for at least six consecutive hours. Preserve sanitized logs and the morning report.

Only setup and module loading are verified. No application workflow, repair, quality gate result, recovery demonstration or unattended run exists yet.
