# FS-002 - Repeatability conclusion (December 23, 2026)

## Question

Does the revised bounded Ollama-Omega-Tirion workflow independently reproduce the accepted filesystem cleanup, without bypassing the verifier or retrying failed proposals until success?

## Protocol

One initial acceptance on the revised configuration, followed by exactly two additional runs of the same configuration. Local model: Qwen3 4B Instruct. Fixed FS-002 reproduction evidence, one investigation request and one Tirion proposal per run, fixed allowlist and independent verifier; no automatic retry. The final two runs were user-executed. Each generated report's SHA-256 was checked against terminal output, and each accepted candidate's source bytes were checked against its recorded SHA-256.

## Results (revised configuration only)

| Trial | Run ID | Verdict | Functionally accepted candidate SHA-256 |
|---|---|---|---|
| 1 | `3166641c-3ed6-4712-8716-c63f37a45895` | ACCEPT_FUNCTIONALLY | `bd9cc93542cebe7c00ccdadcd2694816a845f68e96db280b8f28537dfccbe26a` |
| 2 | `642940c7-badf-4892-a9d6-d49bd35858f5` | REJECT: OUTSIDE_REVIEWED_GRAMMAR | Not executed |
| 3 | `50af7520-a0c0-4ed1-b918-b80b6428edf4` | ACCEPT_FUNCTIONALLY | `bd9cc93542cebe7c00ccdadcd2694816a845f68e96db280b8f28537dfccbe26a` |

- **2/3 accepted (66.7% observed)** and **1/3 rejected**. All three diagnoses agreed with the measured A-to-B failure. Neither accepted result authorizes a merge.
- The two accepted **raw** proposal SHA-256 values differ, but the reviewed normalized candidate SHA-256 is identical. Both accepted candidates passed four healthy orders, four restoration cases, and retained all four mutant detections.
- The rejected proposal was tokenizable but outside the reviewed grammar. The raw response was not persisted; it is not evidence of a semantically incorrect or malicious repair. It was never executed.
- Earlier, before the revised configuration, there was one inconclusive Tirion exit and one rejected proposal. Preserve these as development history, do not combine them with the fixed-configuration rate. Across all five recorded FS-002 live attempts: two acceptances, two rejections, one inconclusive.
- The original ENV-001 six-hour log, report, manifest, baseline fixture and reviewed live report were all hash-verified unchanged.

## Report hashes

| Trial | SHA-256 |
|---|---|
| 1 | `ac7303ab27314e7b131956e47193196f937b8058d337fc38e81ef6ff84af4635` |
| 2 | `29b6d44944f54b3f9669ecdde032c71d8cb07994a38eb6f1507161d88dd97031` |
| 3 | `4b9903afab6cb81a1a5d0172317e0c93fbc1ae42e6a039de7e8cc08e10f5467b` |

## Conclusion

The bounded repair capability repeated on a second controlled fixture, but generation is not deterministic or guaranteed. The safety gate correctly withheld approval for unsupported output. Three trials are too few to estimate production reliability. FS-002 has no candidate-level SonarQube gate yet, no separate six-hour endurance run, no proof of generalization across arbitrary repositories, and no automatic merge authority.
