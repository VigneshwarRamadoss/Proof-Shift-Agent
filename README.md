# ProofShift

**Can a test repair make CI green while hiding a real defect?** ProofShift investigates an order-dependent failure, requests a small repair and checks whether the repaired tests still catch the same defects. It produces a report for human review, not a merge.

## Supplemental validation (December 23, 2026)

[Supplemental evidence and reproduction instructions](supplemental/rapid-prototype/README.md) record the follow-up experiments separately from the original six-hour run:

- ENV-001: the exact verified candidate received a passing SonarQube quality gate on [review-only draft PR #2](https://github.com/VigneshwarRamadoss/Proof-Shift-Agent/pull/2). A read-only prototype verifies the candidate bytes, commit, trusted app and PR identity before returning `READY_FOR_HUMAN_REVIEW`.
- FS-002: a separate controlled fixture reproduces file-state contamination across distinct child processes. The revised bounded live configuration completed three planned trials: two functionally accepted, one rejected. Both accepted normalized candidates have the same SHA-256 and retained all four original defect detections. Earlier development failures are retained separately.
- The supplement includes 29 passing offline tests and independent replay of both accepted live FS-002 candidates. FS-002 candidate-level SonarQube analysis is not evaluated; the six-hour result applies only to ENV-001.

No automatic merge is authorized. These are two controlled fixtures, not arbitrary-repository support.

## The experiment

The application defaults to two workers. Test A sets `PROOFSHIFT_MAX_WORKERS` to `3` and forgets to restore it. Test B expects exactly `2`. Both tests pass alone, but B fails after A. Changing B to accept any value of at least two would hide both the leak and a wrong default of three.

- [Reproduction](experiments/env-001/summary.md): 20 fresh processes per order, 80/80 expected outcomes. A then B produced the only 20 failures.
- [Manual repair comparison](experiments/verification/comparison.md): a conditional bypass passed the first three defect tests. Adding an incorrect default of four exposed the skipped assertion.
- [Live repair](runs/repair-live-2026-12-19T13-48-31.644Z.json): the proposed cleanup passed the expanded campaign. An offline replay confirmed all 25 observations. The [mock report](runs/repair-mock-2026-12-18T22-02-47.613Z.json) is a separate test of the integration.

## How it works

1. **Investigate.** Future AGI Omega runs two sequential agent steps. The investigator receives a checked summary of the recorded ENV-001 trials. Its diagnosis must agree with the observed failure before the handoff.
2. **Propose.** The local Nightshift runner uses Ollama for investigation; the earlier cloud runner uses Gemini. A tool-disabled Tirion CLI receives the evidence and Test A over standard input. It can propose only a replacement body, not commands or target paths.
3. **Restrict.** An independent allowlist checks the exact save, assertion and cleanup structure. A child process checks it again before loading the candidate in memory. The original files stay unchanged.
4. **Verify.** Fresh Node processes check both orders, an absent or pre-existing override, exceptional cleanup and four deliberately defective implementations. Each defect is tested in isolation against the original and repaired tests. A crash or missing observation is not a detection.
5. **Report.** Timestamped JSON under `runs/` distinguishes `mock` from `live`. `ACCEPT_FUNCTIONALLY` means the measured checks passed. Unsupported edits, lost detections or bad restoration cause rejection. Insufficient evidence is `INCONCLUSIVE`.

## Local endurance and recovery results

On December 22, 2026, ProofShift completed 392 unattended repair experiments using Qwen3 4B Instruct through Ollama, Omega and Tirion.

| Metric | Result |
|---|---:|
| Duration | 6h 00m 45.168s |
| Functional acceptance | 388/392 (98.98%) |
| Rejected | 0 |
| Inconclusive | 4 |
| Historical report hashes verified locally | 392/392 |
| Full regression suite | 43/43 passed |

Three inconclusive runs were Tirion subprocess timeouts. The fourth failed during investigation for an undetermined reason. No unresolved candidate was accepted.

The [latest live crash recovery](runs/local-repair-a0565280-f44c-4012-8167-a3b0fbc691fa-417bd437-24c6-4626-877f-8c5c19e6295d.json) completed in **2.248 seconds** on December 23. The resumed run completed 25 verification trials. Both request and response hashes were unchanged for investigation and proposal.

**Review the evidence:** [Morning report](runs/morning-report.md) · [Endurance log](runs/night-local-f8f0c745-6f88-43a5-a8fc-6021feb26a7c.jsonl) · [SHA-256 manifest](runs/endurance-manifest.json)

The morning report reflects the complete evidence stored locally. The public repository contains only selected individual reports. Regenerating the summary from a public checkout may therefore produce `INCOMPLETE` and exit code `1`. An unavailable file is not a hash mismatch.

These results measure repeatability on ENV-001, not correctness across arbitrary defects. **Functional acceptance does not authorize a merge.**

## Reproduce offline

Tested on Windows with Node.js 24.24.0 and npm 11.21.3. Use a clean checkout and run these PowerShell commands from the repository root. The portable `.tools/` runtime is not committed. Use Node 24.24.0 on PATH, or activate an existing portable copy as described in [PROJECT.md](PROJECT.md).

```powershell
node.exe --version
npm.cmd ci --ignore-scripts --no-audit --no-fund --engine-strict
node.exe --test
node.exe repair/run.js --mock
```

The install needs npm registry access unless packages are cached. After installation the tests and mock workflow need no API keys or inference. The mock run uses real Omega orchestration and real child processes, but substitutes the model responses. It writes a new timestamped report. The repair workflow checks the original Phase 1 file hashes, so run it **before** regenerating baseline data.

To repeat the underlying experiments, use a separate disposable checkout. These commands replace the tracked experiment summaries and evidence with new timestamps and process IDs:

```powershell
node.exe experiments/env-001/run.js
node.exe experiments/verification/run.js
```

The first command succeeds only when the intended B assertion fails in exactly the expected order. The second compares manual fixtures before and after the fourth defect is added. Expected rejections are valid experimental results.

## Review the night without running repairs

From the repository root, print Markdown to standard output with Node.js alone. The defaults select the December 22 log and manifest; both paths can also be supplied explicitly.

```powershell
node.exe repair/morning-report.mjs
node.exe repair/morning-report.mjs runs/night-local-f8f0c745-6f88-43a5-a8fc-6021feb26a7c.jsonl runs/endurance-manifest.json
```

## Run locally with Ollama (Windows)

For live experiments, install the project dependencies and run Ollama with `qwen3:4b-instruct` available at `http://127.0.0.1:11434/v1`. Configure Tirion's `ollama` profile for the local service. The proposal adapter launches **`M:\Tirion\tirion.exe`** directly. Installing Tirion elsewhere on `PATH` is not sufficient. The mock workflow and morning report do not need this executable.

Set these variables in PowerShell, then choose **one** command for the intended operation:

```powershell
$env:OLLAMA_NUM_CTX = "16384"
$env:TIRION_OFFLINE = '1'
$env:TIRION_BUILD_PROVIDER_PROFILE = 'ollama'
$env:TIRION_BUILD_BASE_MODEL = 'qwen3:4b-instruct'
```

```powershell
# Start one new experiment
node.exe repair/local-run.mjs --once

# Start a new six-hour batch
node.exe repair/local-run.mjs --night

# Resume an interrupted experiment on the original machine
$runId = Read-Host 'Interrupted experiment UUID'
node.exe repair/local-run.mjs --resume $runId
```

Resume only after the original process exits. Use the individual run ID, not the night ID. Recovery needs the original private state; a public JSON report cannot replace it. See [project notes](PROJECT.md#local-nightshift-runner) for stop conditions and recovery limits.

## Scope and safety

The local Ollama runner does not need a Gemini key. The separate `repair/run.js --live` cloud workflow requires authorization, a Gemini credential and configured Tirion, and may incur charges. Never commit `.env` or unreviewed provider output.

The verifier supports a narrow synchronous test fixture, not arbitrary repositories or hostile code. It cannot prove correctness for untested defects. Durable recovery and six-hour unattended execution are verified for ENV-001. The original submission main branch and the separate ENV-001 review-only PR #2 were observed passing SonarQube. See the supplemental evidence for scope and current candidate limitations. Nothing merges automatically.
