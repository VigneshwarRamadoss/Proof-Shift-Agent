import { workerLimit as original } from '../env-001/worker-limit.js';

// Only the child selects a variant, before any fixture runs.
const variants = {
  healthy: original,
  M1: () => Number(process.env.PROOFSHIFT_MAX_WORKERS ?? 3),
  M2: () => Number(process.env.PROOFSHIFT_MAX_WORKERS ?? 1),
  M3: () => 2,
  M4: () => Number(process.env.PROOFSHIFT_MAX_WORKERS ?? 4),
};
export const workerLimit = variants[process.argv[2]];
