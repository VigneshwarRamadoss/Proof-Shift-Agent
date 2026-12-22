# ProofShift

**Can a test repair make CI green while hiding a real defect?** ProofShift investigates an order-dependent failure, requests a small repair and checks whether the repaired tests still catch the same defects. It produces a report for human review, not a merge.

## The experiment

The application defaults to two workers. Test A sets `PROOFSHIFT_MAX_WORKERS` to `3` and forgets to restore it. Test B expects exactly `2`. Both tests pass alone, but B fails after A. Changing B to accept any value of at least two would hide both the leak and a wrong default of three.

- [Reproduction](experiments/env-001/summary.md): 20 fresh processes per order, 80/80 expected outcomes. A then B produced the only 20 failures.
- [Manual repair comparison](experiments/verification/comparison.md): a conditional bypass passed the first three defect tests. Adding an incorrect default of four exposed the skipped assertion.
- [Live repair](runs/repair-live-2026-12-19T13-48-31.644Z.json): the proposed cleanup passed the expanded campaign. An offline replay confirmed all 25 observations. The [mock report](runs/repair-mock-2026-12-18T22-02-47.613Z.json) is a separate test of the integration.

## How it works

1. **Investigate.** Future AGI Omega runs two sequential agent steps. The investigator receives a checked summary of the recorded ENV-001 trials. Its diagnosis must agree with the observed failure before the handoff.
2. **Propose.** In live mode Gemini investigates and a tool-disabled Tirion CLI receives the evidence and Test A over standard input. It can propose only a replacement body, not commands or target paths.
3. **Restrict.** An independent allowlist checks the exact save, assertion and cleanup structure. A child process checks it again before loading the candidate in memory. The original files stay unchanged.
4. **Verify.** Fresh Node processes check both orders, an absent or pre-existing override, exceptional cleanup and four deliberately defective implementations. Each defect is tested in isolation against the original and repaired tests. A crash or missing observation is not a detection.
5. **Report.** Timestamped JSON under `runs/` distinguishes `mock` from `live`. `ACCEPT_FUNCTIONALLY` means the measured checks passed. Unsupported edits, lost detections or bad restoration cause rejection. Insufficient evidence is `INCONCLUSIVE`.

## Local endurance and recovery results

On December 22, 2026, ProofShift completed 392 unattended repair experiments using Qwen3 4B Instruct through Ollama, Omega and Tirion.

| Metric | Result |
|---|---:|
| Duration | 6h 45s |
| Functional acceptance | 388/392 (98.98%) |
| Rejected | 0 |
| Inconclusive | 4 |
| Regression tests | 28/28 |

Three inconclusive runs were Tirion subprocess timeouts. The fourth failed during investigation for an undetermined reason. No unresolved candidate was accepted.

A forced process termination after both validated responses were saved was followed by successful recovery in 1.824 seconds. Both request claims and response hashes matched before and after recovery. Verification completed all 25 observations and retained M1-M4 detection.

Evidence: [Endurance log](runs/night-local-f8f0c745-6f88-43a5-a8fc-6021feb26a7c.jsonl) and [SHA-256 manifest](runs/endurance-manifest.json).

Individual reports not included in the repository remain preserved locally. These experiments demonstrate repeatability for ENV-001, not correctness across arbitrary defects.

Functional acceptance does not authorize a merge.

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

## Scope and safety

Live inference is optional, may cost money and requires separate authorization, a local Gemini credential and an authenticated Tirion installation. See [project notes](PROJECT.md) for the Windows-specific setup and limits. Never commit `.env` or unreviewed provider output.

The verifier supports a narrow synchronous test fixture, not arbitrary repositories or hostile code. It cannot prove correctness for untested defects. Durable recovery and six-hour unattended execution are verified for ENV-001. SonarQube quality-gate confirmation for the new revision remains pending. Nothing merges automatically.
