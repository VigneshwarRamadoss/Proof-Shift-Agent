# ENV-001: worker limit by test order

Started 2026-12-18T16:13:47.950Z on Node v24.24.0. Each trial starts a new process without PROOFSHIFT_MAX_WORKERS.

| Order | Expected | Pass | Fail | Error | Matched |
| --- | --- | ---: | ---: | ---: | ---: |
| A alone | PASS | 20 | 0 | 0 | 20/20 |
| B alone | PASS | 20 | 0 | 0 | 20/20 |
| A then B | FAIL | 0 | 20 | 0 | 20/20 |
| B then A | PASS | 20 | 0 | 0 | 20/20 |

Reproduced: A left the override at 3. Only B after A failed strict equality (expected 2, received 3) and exited with code 1.

Total: 80 fresh processes in 8454 ms. [JSON evidence](./evidence.json)
