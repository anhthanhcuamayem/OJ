'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  ALLOWED_LANGUAGES,
  JudgeWorker,
  classifyProcessResult,
  listTestcases,
  minimalExecutionEnvironment,
  normalizeOutput
} = require('../judge');

test('only the two planned judge languages are allowed', () => {
  assert.deepEqual(Object.keys(ALLOWED_LANGUAGES), ['cpp17', 'python3']);
});

test('judge child environment is minimal and excludes inherited application secrets', () => {
  const environment = minimalExecutionEnvironment('/tmp/oj_run_test');
  assert.deepEqual(Object.keys(environment).sort(), ['HOME', 'LANG', 'LC_ALL', 'PATH', 'TMPDIR']);
  assert.equal(environment.HOME, '/tmp/oj_run_test');
  assert.equal(environment.TMPDIR, '/tmp/oj_run_test');
  assert.equal(Object.hasOwn(environment, 'ADMIN_PASSWORD'), false);
  assert.equal(Object.hasOwn(environment, 'ADMIN_SESSION_SECRET'), false);
});

test('output comparison trims trailing whitespace and final blank lines only', () => {
  assert.equal(normalizeOutput('one  \r\ntwo\t\n\n'), 'one\ntwo');
  assert.notEqual(normalizeOutput('1 2'), normalizeOutput('12'));
});

test('process outcomes map to the documented verdicts', () => {
  assert.equal(classifyProcessResult({ timedOut: true, exitCode: 124 }), 'TLE');
  assert.equal(classifyProcessResult({ exitCode: 137, signal: 'SIGKILL' }), 'MLE');
  assert.equal(classifyProcessResult({ exitCode: 1, stderr: 'Traceback: ValueError' }), 'RTE');
  assert.equal(classifyProcessResult({ exitCode: 0, stdout: 'ok' }), 'AC');
  assert.equal(classifyProcessResult({ exitCode: 1, stderr: 'MemoryError' }), 'MLE');
});

test('testcase enumeration requires complete consecutive regular-file pairs', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oj-mini-cases-'));
  const directory = path.join(root, '1000');
  await fs.mkdir(directory);
  try {
    await fs.writeFile(path.join(directory, '1.in'), '1 2');
    await fs.writeFile(path.join(directory, '1.out'), '3');
    await fs.writeFile(path.join(directory, '2.in'), '2 3');
    await fs.writeFile(path.join(directory, '2.out'), '5');
    assert.equal((await listTestcases(root, '1000')).length, 2);
    await fs.rm(path.join(directory, '1.out'));
    await assert.rejects(listTestcases(root, '1000'));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('worker serializes queued submissions in FIFO order', async () => {
  const order = [];
  const worker = new JudgeWorker({ database: {}, testcaseDir: '.', workDir: os.tmpdir() });
  worker.runSubmission = async (id) => {
    order.push(id);
    await new Promise((resolve) => setTimeout(resolve, 2));
  };
  worker.enqueue(11);
  worker.enqueue(12);
  worker.enqueue(13);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(order, [11, 12, 13]);
  assert.deepEqual(worker.queueState, { pending: 0, running: false });
  worker.stop();
});
