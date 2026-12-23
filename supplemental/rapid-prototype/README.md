# ProofShift - supplemental validation (Dec 23, 2026)

This additive supplement extends the original ENV-001 evidence, which stays unchanged. It does **not** retroactively change the six-hour run, prove arbitrary-repository support, or authorize merging generated code.

## Evidence at a glance

| Check | Result |
|---|---|
| Original ENV-001 endurance | 388 functionally accepted / 392 controlled experiments; 4 inconclusive |
| ENV-001 exact-candidate SonarQube | [Draft PR #2](https://github.com/VigneshwarRamadoss/Proof-Shift-Agent/pull/2), check [158628307951](https://github.com/VigneshwarRamadoss/Proof-Shift-Agent/runs/158628307951), passed; 0% reported new-code coverage |
| Read-only Sonar feedback prototype | 25 checks passed across staging and feedback tests; user-executed live read returned READY_FOR_HUMAN_REVIEW |
| FS-002 reproduction | 40 trials; 10 failures exclusively A then B, across different child processes |
| FS-002 manual comparator | 4/4 healthy orders and 4/4 restoration cases; all four original defect detections retained; weakened comparator misses two |
| FS-002 revised live trial series | 2/3 functionally accepted, 1 rejected; both accepted normalized candidates identical |
| FS-002 earlier development attempts | 1 rejected, 1 inconclusive; retained separately from the revised series |

## Why it matters

A repair that makes CI green can still hide a defect. The verifier checks both restoration and preserved original defect detection, and refuses to execute unsupported output. FS-002 addresses persistent file contamination between two separate processes; ENV-001 addresses an environment-variable leak inside one process. These two controlled examples are stronger evidence of the verification principle, not evidence of universal agent reliability.

## Reproduce without models

From the repo root, using Node 24.24.0 (the supplement references the original pinned ENV-001 fixture in this repo):

```powershell
cd supplemental/rapid-prototype
node --test stage-review.test.mjs sonar-feedback.test.mjs experiments/fs-002/candidate.test.mjs experiments/fs-002/cleanup.test.mjs
node stage-review.mjs
node sonar-feedback.mjs --replay
node experiments/fs-002/replay-live.mjs
node experiments/fs-002/run.mjs
```

The replay reconstructs the two accepted candidates from reviewed bodies in the original live reports and checks their exact full-source SHA-256 before executing them. No API keys or inference. A replay of the Sonar result does NOT authorize live review; it uses an observed public response snapshot.

## Optional live checks

For read-only feedback on the original ENV-001 candidate, direct HTTPS access to GitHub is required:

```powershell
node sonar-feedback.mjs --live
```

For a new FS-002 live experiment, install the root dependencies, have Ollama running with `qwen3:4b-instruct` and configure Tirion's Ollama profile. Set `PROOFSHIFT_TIRION_EXE` to the installed executable if it is not available on PATH. The packaging update resolves Omega from the root repository and Tirion from PATH or that explicit environment variable, rather than the original workstation's M: drive. This portability adjustment was not part of the historical live runs; their reports are retained byte for byte. From this supplement's directory run `node experiments/fs-002/live.mjs`. One model request per agent; no automatic retry. New results go under `fs-002-output/` and are ignored by default so they can be reviewed before publication.

## Read the evidence

- [Repeatability protocol and outcomes](fs-002-repeatability-summary.md)
- [Original controlled filesystem experiment](fs-002-output/fs-002-2026-12-23T13-45-59.802Z.json)
- [Revised trial 1 - accepted](fs-002-output/live-fs-002-3166641c-3ed6-4712-8716-c63f37a45895.json)
- [Revised trial 2 - rejected](fs-002-output/live-fs-002-642940c7-badf-4892-a9d6-d49bd35858f5.json)
- [Revised trial 3 - accepted](fs-002-output/live-fs-002-50af7520-a0c0-4ed1-b918-b80b6428edf4.json)
- [Earlier subprocess failure](fs-002-output/live-fs-002-51e9efec-5326-423d-95fb-6302adf6e9eb.json)
- [Earlier rejected proposal](fs-002-output/live-fs-002-c7fd29bf-ff8c-44d4-9a48-278e1499f0fb.json)
- [Independent fresh replay](fs-002-output/replay-fs-002-3166641c-3ed6-4712-8716-c63f37a45895.json)
- [ENV-001 live Sonar feedback output](input/sonar-live-user-result.json)
- [Exact candidate scan record](sonar-review-evidence.json)

FS-002's candidate-level SonarQube gate is not evaluated. The ENV-001 review-only PR is intentionally unmerged: replacing the original failing fixture would invalidate the pinned reproduction. Neither a static analysis pass nor functional acceptance authorizes merge. No unreviewed raw model output, private checkpoints or credentials are included.

## Reliability follow-up

All 33 offline tests passed, including deterministic proposal parsing and cleanup error preservation. Both historical accepted candidates were independently replayed with unchanged candidate SHA-256.

The historical fixture is archived separately for reproducibility. The active manual comparator preserves simultaneous test and cleanup failures. No additional live model runs or candidate-level SonarQube approval are claimed.