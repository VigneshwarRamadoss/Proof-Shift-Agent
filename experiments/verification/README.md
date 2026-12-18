# ENV-001: independent repair verification

Contract: the default is exactly 2 and an explicit override of 3 must return 3. A test must leave the next test's environment unchanged, including the distinction between an absent variable and an existing value. This applies even if the test throws.

Run from the repository root with the project-local Node 24.24.0 runtime active:

- `node --test` runs the normal checks, including verifier negative controls.
- `node experiments/verification/run.js` replaces only this directory's `comparison.md` and `evidence.json`. A conclusive rejection is a valid experiment result, not a runner failure. Incomplete evidence makes the runner exit nonzero.

The reference is the actual Phase 1 scenario at `adab633b5e12826f827f7f06a82bd92cc75998d5`. Run A and B separately on healthy code and each mutant, so A's known leak cannot masquerade as B detecting a defect. Check the original assertion details, exit status and environment independently. Only the application's import is redirected for mutants, in memory in the child. M1 changes the default to 3, M2 to 1, M3 ignores the override. The unaffected test for each mutant is a negative control.

The runner measures two separate campaigns. `before` repeats M1–M3, and `after` adds M4 (default 4). E shares A's restoration but skips B's assertion only for a result of 4. Compare E across both campaigns and inspect its M4 read and comparison list in the JSON. This is a deliberately constructed counterexample, not a blind sample.

The five candidates are **manually constructed evaluation fixtures, not AI-generated repairs**. They receive a worker-limit reader and assertion functions, not the expected matrix. Each trial has a new process. Within a trial, calls run sequentially. Cleanup probes start with the variable absent or set to `7`; the exception probes throw a unique error during the read and require that exact error to escape. Null in evidence means absent.

The parent checks the child report against its own trial, including the observed read, comparison and state transitions. A normal return on a defect the original caught loses detection. An incomplete trace, unrelated exception or process failure is inconclusive, never a detection. No decision depends on fixture names. These are trusted, synchronous fixtures, not a sandbox for hostile code or proof against all defects. Functional acceptance grants neither a quality gate pass nor permission to merge.
