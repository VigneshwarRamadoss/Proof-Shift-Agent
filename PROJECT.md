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

## Phase 2 — independent repair verification

The original tests ran in isolation on healthy code and three controlled defects: defaults of 3 and 1, and an ignored override. Of the first four manual fixtures, only A restored the environment and retained all measured detections. B weakened the assertion, C removed it and D deleted a pre-existing value instead of restoring it.

## Phase 2.1 — holdout experiment

Manual fixture E restores state like A but skips Test B's strict assertion only when the result is 4. Before introducing M4, E received `ACCEPT_FUNCTIONALLY` on the original campaign. The paired rerun reproduced this result (73 trials before, 85 after, including the original tests). M4 changes only the default to 4. Original B and repair A both asserted 4 against 2 and failed as intended. E read 4, performed no comparison and returned normally. The same verifier rejected E for lost detection; A remained functionally accepted.

Run `node.exe experiments/verification/run.js` to regenerate the [comparison](experiments/verification/comparison.md) and [before/after evidence](experiments/verification/evidence.json). `node.exe --test` also checks that an expanded campaign with missing M4 evidence is inconclusive.

**Limitations:** Acceptance applies only to the cases exercised. M4 was deliberately chosen to expose E, not randomly sampled or independently blinded. It is now a known regression case, not a fresh holdout. Other untested values or execution paths could still hide weakened checks. The synchronous fixtures are trusted; child processes isolate environment state but do not sandbox hostile code. These results are not a quality gate or merge approval.

## Phase 3A — Tirion headless smoke test

The developer reported a successful live run from standalone PowerShell using GPT-6.3 Astra. Response: `PROOFSHIFT_TIRION_READY`. Reported duration: 1 second. Reported cost: $0.035. This was separate from the earlier nested shell run that failed at workspace initialization. It verifies headless inference, not repair generation.

## Phase 3B — standalone ENV-001 repair workflow

From `M:\ProofShift` in standalone PowerShell, use the project-local runtime:

```powershell
# Offline: real Omega workflow, mocked Gemini and Tirion responses
& .\.tools\node-v24.24.0-win-x64\node.exe repair/run.js --mock

# For review only: live, potentially billed. Requires separate authorization.
& .\.tools\node-v24.24.0-win-x64\node.exe repair/run.js --live
```

No mode is selected by default. Live mode reads only the Gemini key from the project's `.env` for the investigator (`gemini-3.1-flash-lite`). It uses `M:\Tirion\tirion.exe` with Tirion's existing configuration for the proposal. Budget: one Gemini POST and one Tirion invocation with a one-model-request limit, 60 seconds each (65-second outer CLI timeout), no tool use, no approval prompts. Verification uses 5-second child limits within a 180-second workflow budget. There is no retry or switch to mock on failure.

Omega passes a summary of all 80 recorded trials to the investigator. Its diagnosis must match the original failure before the repair step sends the finding and Test A to Tirion over stdin. Only a replacement for the body of A is supported. The allowlist permits a specific save/try/finally/restore structure and three local names. Even a valid but differently formatted repair may be rejected. The child revalidates the body and binds the patched tests to the existing observation harness in memory. It never selects a manual candidate or edits the baseline. The original and candidate run against the unchanged expanded campaign.

`runs/repair-<mode>-<timestamp>.json` records the mode, timing, step status, diagnosis, validated patch and trial evidence when available. Unsupported patches are rejected before execution. Missing evidence or failed providers are inconclusive. Only functional acceptance exits zero. No result authorizes a merge.

**Offline result:** [Mock report](runs/repair-mock-2026-12-18T22-02-47.613Z.json): 10 original and 15 candidate trials; all four detections retained. The patch response was hand-written for testing. It is not the live run below.

## Phase 3C — live ENV-001 repair

The [live report](runs/repair-live-2026-12-19T13-48-31.644Z.json) records a successful Omega investigation and Tirion proposal on December 19, 2026, starting at 13:48:31.654 UTC. Reported duration: 10.779 seconds. The Gemini 3.1 Flash-Lite investigator identified A as the source of the leaked override and B as the failing test (expected 2, observed 3). The accepted replacement saves the previous value and uses `finally` to restore it or delete the override if originally absent. Neither assertion changed.

The verifier returned `ACCEPT_FUNCTIONALLY` across 10 original and 15 candidate trials. B detected M1, M2 and M4; A detected M3. The candidate restored state on both normal and exceptional exits. Offline review validated the Phase 1 input, response and candidate hashes, recomputed the verdict and reproduced all 25 traces and exit codes in fresh processes without contacting either provider.

This validates the recorded behaviour, not independent provider provenance or billing. The report does not establish the Tirion model, token usage or cost of this repair. The fixed allowlist and four known defects cover only ENV-001. No merge or SonarQube approval is implied.

## Security remediation — ENV-001 baseline integrity

SonarQube reported a high-severity weak-hashing issue at `repair/patch.js:9`. The verifier reconstructed Git's SHA-1 blob IDs to check trusted inputs. SHA-1's collision resistance is inadequate for that integrity check.

`repair/patch.js` now checks the SHA-256 of the UTF-8 file contents after normalizing CRLF to LF. Both expected digests were calculated once from `scenario.js` and `evidence.json` at reviewed Phase 1 commit `ec24589ecfb28c907af1c104faf8517acbda1f17`, not from the working tree. The scenario loader and `repair/trials.js` use the same fixed pins. A mismatch stops processing; the workflow never regenerates the pins.

The full offline suite passed **15/15** on Node.js 24.24.0 (13.568 seconds, no skips). Two new regression tests cover both files: LF and CRLF versions pass, while changed content and missing trailing newlines fail. Both pins also matched the reviewed Git objects. Historical experiments and run reports were unchanged. No issue was suppressed or quality gate changed. SonarQube confirmation requires a new analysis.

## Phase 4A — checkpoint experiment (December 21, 2026)

The [first attempt](runs/crash-recovery-2026-12-21T13-19-34.733Z/report.json) saved Omega's automatic `input` node too early. The [second](runs/crash-recovery-2026-12-21T13-20-01.692Z/report.json) resumed but checked the wrong output shape. The [corrected experiment](runs/crash-recovery-2026-12-21T13-21-01.403Z/report.json) selected the boundary by node names and checked the numeric output directly. After forced termination the checkpoint hash was unchanged, `add` ran once, `double` started twice and the new process returned 42. An interrupted tool can run again; a checkpoint alone cannot prevent duplicate billing.

## Phase 4B — durable offline ENV-001 repair (December 21, 2026)

Start a mock run and keep the printed run ID. After the original process has exited, resume that same ID rather than starting another run:

```powershell
& .\.tools\node-v24.24.0-win-x64\node.exe repair/run.js --mock
& .\.tools\node-v24.24.0-win-x64\node.exe repair/run.js --mock --resume <run-id>
```

Replace `<run-id>` with the printed UUID. Private state lives in ignored `.omega/repair/<run-id>/`. Omega 1.5.0's `AgentWorkflowRunner` waits for `onCheckpoint` at each completed graph step (`durability: 'sync'`). A flushed temporary file replaces the previous snapshot by rename. The snapshot holds the latest checkpoint, request records and, once complete, the verifier's raw observations. `resume` restores the same graph. A completed verification is evaluated again from observations, not a saved verdict. A partial verification restarts all 25 local trials.

Before each provider call the workflow exclusively creates a request claim and saves a pending record. Validated responses are saved before the next Omega checkpoint. Recovery checks run ID, mode, stage, SHA-256 of the request and response, the pinned input and the checkpoint's completed and next steps. A saved response can fill the gap before its checkpoint without another call. Missing, damaged or uncertain state returns `INCONCLUSIVE`. Live resume cannot dispatch a new request. A **new** live run is a separate, potentially billed operation; review any uncertain outcome first.

**Observed:** [Sanitized mock evidence](runs/recovery-mock-2026-12-21T13-32-46.390Z.json). The full offline `node.exe --test` suite passed **26/26** (15 existing, 11 recovery tests; 77.614 seconds, zero skipped). Seven worker processes were forcibly stopped and restarted:

- After investigation, after proposal and after the first verification trial, recovery matched the uninterrupted control. Two more interruptions between saving a response and saving its Omega checkpoint reused that response. Each of these five runs called each mock provider once in total.
- All five recovered runs and the control returned `ACCEPT_FUNCTIONALLY`, with M1 → B, M2 → B, M3 → A, M4 → B. The finding, patch, verdict, reasons and all 10 baseline and 15 candidate observations matched after excluding process IDs, timestamps and durations.
- Both interruptions at mock provider entry left pending records. Neither restart called a provider. A provider error, missing claim, missing or damaged snapshot, mismatched bindings, unknown request status and incomplete trial evidence also failed closed. No live AI requests were made.

To regenerate a new timestamped summary, set `$env:PROOFSHIFT_RECOVERY_EVIDENCE = '1'` for the test process and run the full suite. The summary records stage events, process exits, decisions and comparison hashes, not prompts or responses.

**Assumptions and limits:** One writer per run, a trusted local filesystem and the same code and dependency versions. State is plaintext; checksums detect corruption, not hostile rewriting or rollback. This tests process termination, not power loss, concurrent recovery, actual provider billing or unattended operation. Mock provider entry simulates uncertainty; it does not prove whether an external service received a request. A human must reconcile that case.

## Nightshift submission results — December 22–23, 2026

The [six-hour endurance log](runs/night-local-f8f0c745-6f88-43a5-a8fc-6021feb26a7c.jsonl) covers **6h 00m 45.168s**. Of 392 ENV-001 experiments, 388 were functionally accepted (**98.98%**), 0 rejected and 4 inconclusive. Three reports confirmed Tirion subprocess timeouts. One investigation did not complete; its cause is unknown. The full regression suite passed **43/43**.

The [morning report](runs/morning-report.md) was generated from the complete local evidence. The log and all 392 historical report hashes matched the [SHA-256 manifest](runs/endurance-manifest.json) locally. The public repository contains selected individual reports, not the full local collection. A public checkout may therefore report `INCOMPLETE` even when the log and final counts reconcile. Missing files cannot substantiate failure categories; a conflicting hash is a separate integrity failure.

The [December 23 live crash recovery](runs/local-repair-a0565280-f44c-4012-8167-a3b0fbc691fa-417bd437-24c6-4626-877f-8c5c19e6295d.json) completed in **2.248 seconds** with `ACCEPT_FUNCTIONALLY` after 25 verification trials (10 baseline, 15 candidate). The before/after comparison found unchanged request and response hashes for both investigation and proposal. The linked report records the resumed result, not the private recovery state.

## Local Nightshift runner

Unlike the earlier Gemini experiment, `repair/local-run.mjs` uses Omega's chat-completions adapter with Ollama at `http://127.0.0.1:11434/v1/chat/completions`. Start Ollama with `qwen3:4b-instruct` available and configure Tirion's `ollama` profile for local inference. The Windows proposal adapter invokes the absolute path `M:\Tirion\tirion.exe` without a shell or `PATH` lookup. It sends the prompt over stdin, denies tools and limits Tirion to one model request.

With dependencies installed and Node.js 24.24.0 on `PATH`, set the required environment in the same PowerShell session at the repository root:

```powershell
$env:OLLAMA_NUM_CTX = "16384"
$env:TIRION_OFFLINE = '1'
$env:TIRION_BUILD_PROVIDER_PROFILE = 'ollama'
$env:TIRION_BUILD_BASE_MODEL = 'qwen3:4b-instruct'
```

Choose the operation separately:

| PowerShell command | Behaviour |
|---|---|
| `node.exe repair/local-run.mjs --once` | Start a new experiment and print its run ID. |
| `node.exe repair/local-run.mjs --night` | Start sequential jobs for six hours. The last job can finish after the deadline. The runner stops early below 2 GiB free space or after three consecutive inconclusive results. |
| `node.exe repair/local-run.mjs --resume $runId` | Set `$runId` to the interrupted job UUID, not the night UUID. Wait for the original process to exit. Recovery uses the same private state and cannot issue new provider requests. |
| `node.exe repair/morning-report.mjs` | Read the submission log and manifest and print Markdown without inference. Optional arguments: `[log-path] [manifest-path]`. No Ollama, Tirion or provider settings are needed. |

A new night writes a new JSONL log and individual reports. The reporting command defaults to the submission evidence, not the newest run. To review another night, supply its log and matching manifest in `runs/`. The generator exits nonzero for incomplete or invalid evidence.

## Review status

**SonarQube Cloud confirmation is pending for the new revision.** Check the exact revision against the unchanged quality gate; an earlier branch result is not approval. The measurements cover ENV-001 and the tested recovery boundaries only. Functional acceptance does not authorize a merge. Human review is required.
