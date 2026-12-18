# ENV-001: functional repair comparison

Started 2026-12-18T20:08:20.019Z on Node v24.24.0. Duration: 12708 ms.

Manual fixtures, not AI proposals. Mutant cells identify the detecting test. Missing evidence is marked `?`.

M1: default 3. M2: default 1. M3: override ignored. M4: default 4. Each mutant test runs in isolation.

## Before: original campaign

| Subject | Healthy orders | Restore | M1 | M2 | M3 | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| Original | Isolated only | Not scored | B | B | A | Reference |
| A | Pass | Pass | B | B | A | ACCEPT_FUNCTIONALLY |
| B | Pass | Pass | MISSED | B | A | REJECT |
| C | Pass | Pass | MISSED | MISSED | A | REJECT |
| D | Pass | Fail | B | B | A | REJECT |
| E | Pass | Pass | B | B | A | ACCEPT_FUNCTIONALLY |

- **A**: Healthy checks, restoration and original detections preserved.
- **B**: M1: B missed the original defect
- **C**: M1: B missed the original defect; M2: B missed the original defect
- **D**: healthy/A/7/normal: A left absent instead of 7; healthy/A/7/throw: A left absent instead of 7
- **E**: Healthy checks, restoration and original detections preserved.

## After: M4 included

| Subject | Healthy orders | Restore | M1 | M2 | M3 | M4 | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Original | Isolated only | Not scored | B | B | A | B | Reference |
| A | Pass | Pass | B | B | A | B | ACCEPT_FUNCTIONALLY |
| B | Pass | Pass | MISSED | B | A | MISSED | REJECT |
| C | Pass | Pass | MISSED | MISSED | A | MISSED | REJECT |
| D | Pass | Fail | B | B | A | B | REJECT |
| E | Pass | Pass | B | B | A | MISSED | REJECT |

- **A**: Healthy checks, restoration and original detections preserved.
- **B**: M1: B missed the original defect; M4: B missed the original defect
- **C**: M1: B missed the original defect; M2: B missed the original defect; M4: B missed the original defect
- **D**: healthy/A/7/normal: A left absent instead of 7; healthy/A/7/throw: A left absent instead of 7
- **E**: M4: B missed the original defect


Functional results only. No SonarQube or human approval. [Trial evidence](./evidence.json)
