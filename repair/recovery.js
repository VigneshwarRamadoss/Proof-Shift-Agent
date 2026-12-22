import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash } from './patch.js';

const defaultRoot = fileURLToPath(new URL('../.omega/repair/', import.meta.url));
const stages = ['input', 'investigate', 'propose', 'final'];
const digest = value => hash(JSON.stringify(value));

// One local writer per run. A flushed sibling replaces the entire snapshot, so
// a process exit cannot mix a new checkpoint with old request records.
export function openRun({ root = defaultRoot, runId, mode, resume, input, observe }) {
  assert.match(runId, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
  const directory = join(root, runId);
  const file = join(directory, 'state.json');
  const claim = stage => join(directory, `${stage}.json`);
  const identity = { version: 1, runId, mode, inputHash: hash(input) };
  let state = { identity, requests: {} };
  function save() {
    const temp = join(directory, `${randomUUID()}.tmp`);
    writeFileSync(temp, JSON.stringify({ state, sha256: digest(state) }), { flag: 'wx', flush: true });
    renameSync(temp, file);
  }
  if (resume) {
    const snapshot = JSON.parse(readFileSync(file, 'utf8'));
    state = snapshot.state;
    assert.equal(snapshot.sha256, digest(state));
    assert.deepEqual(state.identity, identity);
    const cp = state.checkpoint;
    assert.equal(cp.phase, 'after_superstep');
    assert.equal(cp.state.input, input);
    assert.ok(Number.isInteger(cp.superstep) && stages[cp.superstep]);
    assert.deepEqual(cp.completedNodeIds, stages.slice(0, cp.superstep + 1));
    assert.deepEqual(cp.nextNodeIds, stages.slice(cp.superstep + 1, cp.superstep + 2));
    assert.deepEqual(cp.state.steps.map(s => [s.nodeId, s.status]), cp.completedNodeIds.map(id => [id, 'succeeded']));
    assert.ok(!state.verification || cp.completedNodeIds.includes('final'));
    assert.ok(Object.keys(state.requests).every(stage => ['investigate', 'propose'].includes(stage)));
    for (const stage of ['investigate', 'propose']) {
      const recorded = Object.hasOwn(state.requests, stage);
      assert.equal(existsSync(claim(stage)), recorded);
      if (recorded) assert.equal(state.requests[stage].status, 'complete');
    }
  } else {
    mkdirSync(root, { recursive: true });
    mkdirSync(directory);
  }

  function binding(stage, request) {
    return { runId, mode, stage, requestHash: typeof request === 'string' ? hash(request) : digest(request) };
  }
  function restored(stage, request) {
    const record = state.requests[stage];
    const expected = binding(stage, request);
    assert.deepEqual(record.binding, expected);
    assert.deepEqual(JSON.parse(readFileSync(claim(stage), 'utf8')), expected);
    assert.equal(record.status, 'complete');
    assert.equal(record.responseHash, hash(record.response));
    if (state.checkpoint.completedNodeIds.includes(stage)) {
      assert.equal(state.checkpoint.state.nodes[stage].content, record.response);
    }
    return record.response;
  }

  async function request(stage, payload, send, validate) {
    if (state.requests[stage]) {
      const response = restored(stage, payload);
      validate(response);
      observe(`reuse:${stage}`);
      return response;
    }
    // Even a stale snapshot cannot issue a second call: the claim is exclusive
    // and never removed. A crash before a validated response requires review.
    assert.ok(!resume || mode === 'mock');
    const key = binding(stage, payload);
    writeFileSync(claim(stage), JSON.stringify(key), { flag: 'wx', flush: true });
    state.requests[stage] = { binding: key, status: 'pending' };
    save();
    const response = await send();
    validate(response);
    state.requests[stage] = { binding: key, status: 'complete', response, responseHash: hash(response) };
    save();
    observe(`saved:${stage}`);
    return response;
  }

  return {
    state, request, restored,
    onCheckpoint(checkpoint) {
      if (checkpoint.phase !== 'after_superstep') return;
      state.checkpoint = checkpoint;
      save();
      observe(`checkpoint:${stages[checkpoint.superstep]}`);
    },
    finish({ baseline, trials }) {
      state.verification = { baseline, trials };
      save();
      observe('checkpoint:verify');
    },
  };
}
