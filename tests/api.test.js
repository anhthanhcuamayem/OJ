'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { openDatabase } = require('../db');
const { createApp, readConfig } = require('../server');

async function withApi(callback, {
  allowUnsandboxedJudge = false,
  testcaseDir = 'data/testcases'
} = {}) {
  const database = openDatabase(':memory:');
  database.ensureStarterProblem(0);
  const queued = [];
  const worker = { queueState: { pending: 0, running: false }, enqueue: (id) => queued.push(id) };
  const config = {
    adminPassword: 'a-strong-password-for-test',
    adminSessionSecret: '0123456789abcdef0123456789abcdef',
    nodeEnv: 'test',
    testcaseDir,
    archiveBytes: 1024 * 1024,
    totalTestcaseBytes: 4 * 1024 * 1024,
    maxSourceBytes: 100000,
    allowUnsandboxedJudge
  };
  const server = createApp({ database, worker, config }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await callback({ base, database, queued });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    database.close();
  }
}

test('health and public problem routes return documented response envelopes', async () => {
  await withApi(async ({ base }) => {
    const health = await fetch(`${base}/api/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), {
      status: 'healthy',
      judgeEnabled: false,
      queue: { pending: 0, running: false }
    });
    const problems = await fetch(`${base}/api/problems`);
    assert.equal(problems.status, 200);
    assert.equal((await problems.json()).problems[0].id, '1000');
  });
});

test('problem details expose the starter examples but never uploaded hidden testcases', async () => {
  const testcaseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oj-mini-public-cases-'));
  const hiddenDir = path.join(testcaseDir, '1001');
  await fs.mkdir(hiddenDir);
  await fs.writeFile(path.join(hiddenDir, '1.in'), 'private hidden input');
  await fs.writeFile(path.join(hiddenDir, '1.out'), 'private hidden output');
  try {
    await withApi(async ({ base, database }) => {
      database.createProblem({
        id: '1001',
        title: 'Hidden Tests',
        statement: 'Solve the problem without seeing its private testcases.',
        difficulty: 'Easy',
        timeLimitMs: 1000,
        memoryLimitMb: 256,
        published: true
      });
      database.setProblemTestCount('1001', 1);

      const hiddenResponse = await fetch(`${base}/api/problems/1001`);
      assert.equal(hiddenResponse.status, 200);
      assert.deepEqual((await hiddenResponse.json()).problem.samples, []);

      const starterResponse = await fetch(`${base}/api/problems/1000`);
      const starter = await starterResponse.json();
      assert.equal(starterResponse.status, 200);
      assert.deepEqual(starter.problem.samples, [
        { input: '2 3\n', output: '5\n' },
        { input: '-7 12\n', output: '5\n' },
        { input: '1000000000 1000000000\n', output: '2000000000\n' }
      ]);
    }, { testcaseDir });
  } finally {
    await fs.rm(testcaseDir, { recursive: true, force: true });
  }
});

test('submission validation rejects unknown languages and queues source only when explicitly enabled', async () => {
  await withApi(async ({ base, queued }) => {
    const invalid = await fetch(`${base}/api/submissions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ problemId: '1000', language: 'ruby', source: 'puts 1' })
    });
    assert.equal(invalid.status, 422);
    assert.equal((await invalid.json()).error.code, 'VALIDATION_ERROR');
    const valid = await fetch(`${base}/api/submissions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ problemId: '1000', language: 'python3', source: 'print(1)', handle: 'api_user' })
    });
    assert.equal(valid.status, 201);
    assert.equal((await valid.json()).submission.status, 'Pending');
    assert.equal(queued.length, 1);
  }, { allowUnsandboxedJudge: true });
});

test('judge execution is disabled by default and rejected submissions are not persisted or enqueued', async () => {
  await withApi(async ({ base, queued, database }) => {
    const response = await fetch(`${base}/api/submissions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ problemId: '1000', language: 'python3', source: 'print(1)' })
    });
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.error.code, 'JUDGE_DISABLED');
    assert.match(body.error.message, /not a sandbox/);
    assert.equal(queued.length, 0);
    assert.deepEqual(database.listSubmissions({ limit: 10 }), []);
  });
});

test('execution opt-in requires the exact trusted-only environment value', () => {
  const baseEnvironment = {
    ADMIN_PASSWORD: 'a-strong-password-for-test',
    ADMIN_SESSION_SECRET: '0123456789abcdef0123456789abcdef'
  };
  assert.equal(readConfig(baseEnvironment).allowUnsandboxedJudge, false);
  assert.equal(readConfig({ ...baseEnvironment, ALLOW_UNSANDBOXED_JUDGE: 'True' }).allowUnsandboxedJudge, false);
  assert.equal(readConfig({ ...baseEnvironment, ALLOW_UNSANDBOXED_JUDGE: 'true' }).allowUnsandboxedJudge, true);
});

test('admin endpoints require password session; successful login unlocks mutation', async () => {
  await withApi(async ({ base }) => {
    const locked = await fetch(`${base}/api/admin/problems`);
    assert.equal(locked.status, 401);
    const login = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'a-strong-password-for-test' })
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const authorized = await fetch(`${base}/api/admin/problems`, { headers: { cookie } });
    assert.equal(authorized.status, 200);
    assert.equal((await authorized.json()).problems.length, 1);
  });
});
