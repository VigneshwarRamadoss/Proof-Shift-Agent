// Preserve both independent failures; throwing from a finally block can mask the primary failure.
export function checkWithCleanup(check, restore) {
  let checkFailed = false, restoreFailed = false, checkError, restoreError;
  try { check(); } catch (error) { checkFailed = true; checkError = error; }
  try { restore(); } catch (error) { restoreFailed = true; restoreError = error; }
  if (checkFailed && restoreFailed) throw new AggregateError([checkError, restoreError], 'Test and cleanup both failed');
  if (checkFailed) throw checkError;
  if (restoreFailed) throw restoreError;
}
