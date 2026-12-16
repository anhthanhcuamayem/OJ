'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createDatabase, openDatabase } = require('../db');

test('database creates a starter problem and stores a submission transactionally', () => {
  const database = openDatabase(':memory:');
  try {
    database.ensureStarterProblem(3);
    const starter = database.getProblem('1000');
    assert.equal(starter.title, 'A + B');
    assert.equal(starter.testCount, 3);

    const submission = database.createSubmission({
      problemId: '1000',
      handle: 'test_user',
      language: 'python3',
      source: 'print(sum(map(int, input().split())))'
    });
    assert.equal(submission.status, 'Pending');

    database.transaction(() => {
      database.addTestResult(submission.id, 1, 'AC', 2, '5');
      database.finishSubmission(submission.id, 'AC', 2);
    });
    assert.equal(database.getSubmission(submission.id).status, 'AC');
    assert.equal(database.listTestResults(submission.id)[0].verdict, 'AC');
    assert.equal(database.ranklist()[0].handle, 'test_user');
    assert.equal(database.healthCheck(), true);
  } finally {
    database.close();
  }
});

test('schema migration is idempotent and creates schema without domain rows', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oj-mini-migration-'));
  const filename = path.join(root, 'oj.db');
  try {
    const first = openDatabase(filename);
    first.close();
    const second = openDatabase(filename);
    try {
      const tables = second.connection.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
      ).all().map((row) => row.name);
      assert.deepEqual(tables, ['app_meta', 'problems', 'schema_migrations', 'sqlite_sequence', 'submissions', 'test_results']);
      assert.equal(second.connection.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get().count, 1);
      assert.equal(second.connection.prepare('SELECT COUNT(*) AS count FROM problems').get().count, 0);
      assert.equal(second.connection.prepare('SELECT COUNT(*) AS count FROM submissions').get().count, 0);
    } finally {
      second.close();
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('createDatabase bootstraps the A+B row only when all three starter pairs exist', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oj-mini-db-'));
  const files = path.join(root, 'testcases', '1000');
  await fs.mkdir(files, { recursive: true });
  try {
    for (let index = 1; index <= 3; index += 1) {
      await fs.writeFile(path.join(files, `${index}.in`), `${index} ${index}\n`);
      await fs.writeFile(path.join(files, `${index}.out`), `${index * 2}\n`);
    }
    const database = createDatabase(path.join(root, 'oj.db'), path.join(root, 'testcases'));
    try {
      assert.equal(database.getProblem('1000').testCount, 3);
    } finally {
      database.close();
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('transaction rolls back multi-table writes when callback fails', () => {
  const database = openDatabase(':memory:');
  try {
    database.ensureStarterProblem(3);
    const submission = database.createSubmission({
      problemId: '1000', handle: 'rollback_user', language: 'cpp17', source: 'int main(){}'
    });
    assert.throws(() => database.transaction(() => {
      database.addTestResult(submission.id, 1, 'AC', 1, '');
      throw new Error('force rollback');
    }), /force rollback/);
    assert.deepEqual(database.listTestResults(submission.id), []);
  } finally {
    database.close();
  }
});

test('starter problem is not recreated after an administrator deletes it', () => {
  const database = openDatabase(':memory:');
  try {
    database.ensureStarterProblem(3);
    assert.equal(database.deleteProblem('1000'), true);
    database.ensureStarterProblem(3);
    assert.equal(database.getProblem('1000'), null);
  } finally {
    database.close();
  }
});
