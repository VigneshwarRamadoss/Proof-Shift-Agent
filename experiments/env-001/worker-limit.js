export function workerLimit() {
  return Number(process.env.PROOFSHIFT_MAX_WORKERS ?? 2);
}
