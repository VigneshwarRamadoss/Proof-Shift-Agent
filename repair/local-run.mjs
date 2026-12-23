import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync, statfsSync } from "node:fs";
import { chatCompletionsModel } from "@future-agi/omega-core";
import { runRepair } from "./workflow.js";
import { tirion } from "./providers.js";
import { validatePatch, hash } from "./patch.js";

const model = "qwen3:4b-instruct";
const baseUrl = "http://127.0.0.1:11434/v1";
const endpoint = `${baseUrl}/chat/completions`;

function normalizeBraces(raw) {
  if (validatePatch(raw)) return raw;
  if (
    typeof raw !== "string" ||
    raw.length > 1400 ||
    /[^\x20-\x7e\t\r\n]/.test(raw)
  ) return raw;

  const lines = raw.trim().split(/\r?\n/).map(x => x.trim());
  const name = /^const (previous|saved|prior) = process\.env\.PROOFSHIFT_MAX_WORKERS;$/.exec(lines[0])?.[1];
  const setting = "process.env.PROOFSHIFT_MAX_WORKERS";

  if (
    !name ||
    lines.length !== 11 ||
    lines[5] !== `if (${name} === undefined) {` ||
    lines[6] !== `delete ${setting};` ||
    lines[7] !== "} else {" ||
    lines[8] !== `${setting} = ${name};` ||
    lines[9] !== "}"
  ) return raw;

  const candidate = [
    ...lines.slice(0, 5),
    lines[5].slice(0, -2) + " " + lines[6],
    "else " + lines[8],
    lines[10]
  ].join("\n");

  return validatePatch(candidate) ? candidate : raw;
}

function selfTest() {
  const valid = [
    "const previous = process.env.PROOFSHIFT_MAX_WORKERS;",
    "try {",
    "process.env.PROOFSHIFT_MAX_WORKERS = '3';",
    "assert.strictEqual(workerLimit(), 3);",
    "} finally {",
    "if (previous === undefined) {",
    "delete process.env.PROOFSHIFT_MAX_WORKERS;",
    "} else {",
    "process.env.PROOFSHIFT_MAX_WORKERS = previous;",
    "}",
    "}"
  ].join("\n");

  const normalized = normalizeBraces(valid);
  assert.ok(validatePatch(normalized));
  assert.equal(normalizeBraces(normalized), normalized);

  const bad = [
    valid.replace("workerLimit(), 3", "workerLimit(), 2"),
    valid.replace("= '3';", "= '4';"),
    valid.replace("= previous;", "= '3';"),
    valid + "\nconsole.log('extra');",
    valid.replace("=== undefined", "!== undefined")
  ];

  for (const candidate of bad) {
    assert.equal(validatePatch(normalizeBraces(candidate)), null);
  }

  console.log("Formatting adapter: 7/7 checks passed");
}

async function execute(runId, resume = false) {
  let sent = false;
  let formatEvidence = null;

  const provider = chatCompletionsModel({
    id: "ollama-local-qwen3-4b",
    baseUrl,
    model,
    async fetch(url, init) {
      if (
        sent ||
        String(url) !== endpoint ||
        init.method !== "POST" ||
        JSON.parse(init.body).model !== model
      ) throw new Error("Disallowed request");

      sent = true;

      return fetch(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.any(
          [AbortSignal.timeout(60000), init.signal].filter(Boolean)
        )
      });
    }
  });

  const report = await runRepair({
    mode: "live",
    investigator: {
      id: provider.id,
      supports: ["text"],
      generate: request => provider.generate(request)
    },
    propose: prompt => {
      const raw = tirion(prompt);
      const candidate = normalizeBraces(raw);

      formatEvidence = {
        applied: raw !== candidate,
        rawHash: hash(raw),
        candidateHash: hash(candidate)
      };

      return candidate;
    },
    runId,
    resume
  });

  const path = `runs/local-repair-${runId}-${randomUUID()}.json`;

  writeFileSync(path, JSON.stringify({
    ...report,
    formatEvidence
  }, null, 2), { flag: "wx" });

  return { verdict: report.verdict, report: path };
}

selfTest();

const args = process.argv.slice(2);
const mode = args[0];

if (mode === "--self-test") process.exit(0);

const resume = mode === "--resume" &&
  args.length === 2 &&
  /^[a-f0-9-]{36}$/.test(args[1]);

if (!resume && !["--once", "--night"].includes(mode)) {
  throw new Error("Choose --self-test, --once, --night or --resume.");
}

assert.equal(process.env.TIRION_OFFLINE, "1");
assert.equal(process.env.TIRION_BUILD_PROVIDER_PROFILE, "ollama");
assert.equal(process.env.TIRION_BUILD_BASE_MODEL, model);

process.env.OMEGA_FI_TRACING = "off";
process.env.OMEGA_TELEMETRY = "0";

mkdirSync("runs", { recursive: true });

if (mode === "--once" || resume) {
  const runId = resume ? args[1] : randomUUID();
  console.log("Run ID:", runId);

  const result = await execute(runId, resume);
  console.log(result);

  process.exitCode = result.verdict === "ACCEPT_FUNCTIONALLY" ? 0 : 1;
} else {
  const nightId = randomUUID();
  const log = `runs/night-local-${nightId}.jsonl`;
  const start = performance.now();
  const counts = {
    ACCEPT_FUNCTIONALLY: 0,
    REJECT: 0,
    INCONCLUSIVE: 0
  };

  let consecutiveInconclusive = 0;

  function record(event, details = {}) {
    const entry = {
      timestamp: new Date().toISOString(),
      event,
      ...details
    };
    appendFileSync(log, JSON.stringify(entry) + "\n");
    console.log(JSON.stringify(entry));
  }

  record("NIGHT_START", { nightId, model });

  while (performance.now() - start < 21600000) {
    const disk = statfsSync("runs");

    if (disk.bavail * disk.bsize < 2 * 1024 ** 3) {
      record("STOP_LOW_DISK");
      process.exit(1);
    }

    const runId = randomUUID();
    record("JOB_START", { runId });

    const result = await execute(runId);
    counts[result.verdict] = (counts[result.verdict] || 0) + 1;

    record("JOB_COMPLETE", { runId, ...result });

    consecutiveInconclusive = result.verdict === "INCONCLUSIVE"
      ? consecutiveInconclusive + 1 : 0;

    if (consecutiveInconclusive >= 3) {
      record("STOP_REPEATED_INCONCLUSIVE", { counts });
      process.exit(1);
    }
  }

  record("NIGHT_COMPLETE", {
    elapsedHours: (performance.now() - start) / 3600000,
    counts
  });
}
