'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { runMigrations } = require('./migrations');

const STARTER_PROBLEM = Object.freeze({
  id: '1000',
  title: 'A + B',
  statement: 'Read two integers a and b; print their sum.',
  difficulty: 'Easy',
  timeLimitMs: 1000,
  memoryLimitMb: 256
});

function openDatabase(filename = 'data/oj.db') {
  const resolved = filename === ':memory:' ? filename : path.resolve(filename);
  if (resolved !== ':memory:') fs.mkdirSync(path.dirname(resolved), { recursive: true });

  const connection = new DatabaseSync(resolved);
  connection.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (resolved !== ':memory:') connection.exec('PRAGMA journal_mode = WAL;');
  runMigrations(connection);

  const database = {
    connection,
    transaction(callback) {
      connection.exec('BEGIN IMMEDIATE');
      try {
        const result = callback();
        connection.exec('COMMIT');
        return result;
      } catch (error) {
        connection.exec('ROLLBACK');
        throw error;
      }
    },
    close() {
      connection.close();
    },
    healthCheck() {
      return connection.prepare('SELECT 1 AS ok').get().ok === 1;
    },
    ensureStarterProblem(testCount = 3) {
      const alreadySeeded = connection.prepare('SELECT value FROM app_meta WHERE key = ?').get('starter_problem_1000');
      if (alreadySeeded) return;
      const current = connection.prepare('SELECT id FROM problems WHERE id = ?').get(STARTER_PROBLEM.id);
      if (!current) {
        connection.prepare(`
          INSERT INTO problems (id, title, statement, difficulty, time_limit_ms, memory_limit_mb, test_count)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
          STARTER_PROBLEM.id, STARTER_PROBLEM.title, STARTER_PROBLEM.statement,
          STARTER_PROBLEM.difficulty, STARTER_PROBLEM.timeLimitMs,
          STARTER_PROBLEM.memoryLimitMb, testCount
        );
      }
      connection.prepare('INSERT INTO app_meta (key, value) VALUES (?, ?)')
        .run('starter_problem_1000', 'initialized');
    },
    listProblems() {
      return connection.prepare(`
        SELECT p.id, p.title, p.statement, p.difficulty, p.time_limit_ms AS timeLimitMs,
          p.memory_limit_mb AS memoryLimitMb, p.test_count AS testCount, p.published,
          COUNT(DISTINCT CASE WHEN s.status = 'AC' THEN s.handle END) AS solved
        FROM problems p
        LEFT JOIN submissions s ON s.problem_id = p.id
        WHERE p.published = 1
        GROUP BY p.id
        ORDER BY p.id
      `).all().map((row) => ({ ...row, published: Boolean(row.published) }));
    },
    getProblem(id) {
      const row = connection.prepare(`
        SELECT id, title, statement, difficulty, time_limit_ms AS timeLimitMs,
          memory_limit_mb AS memoryLimitMb, test_count AS testCount, published
        FROM problems WHERE id = ?
      `).get(String(id));
      return row ? { ...row, published: Boolean(row.published) } : null;
    },
    listAllProblems() {
      return connection.prepare(`
        SELECT id, title, statement, difficulty, time_limit_ms AS timeLimitMs,
          memory_limit_mb AS memoryLimitMb, test_count AS testCount, published
        FROM problems ORDER BY id
      `).all().map((row) => ({ ...row, published: Boolean(row.published) }));
    },
    createProblem(problem) {
      connection.prepare(`
        INSERT INTO problems (id, title, statement, difficulty, time_limit_ms, memory_limit_mb, published, test_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0)
      `).run(
        problem.id, problem.title, problem.statement, problem.difficulty,
        problem.timeLimitMs, problem.memoryLimitMb, problem.published ? 1 : 0
      );
      return this.getProblem(problem.id);
    },
    updateProblem(id, fields) {
      const existing = this.getProblem(id);
      if (!existing) return null;
      const next = { ...existing, ...fields };
      connection.prepare(`
        UPDATE problems SET title = ?, statement = ?, difficulty = ?, time_limit_ms = ?,
          memory_limit_mb = ?, published = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).run(
        next.title, next.statement, next.difficulty, next.timeLimitMs,
        next.memoryLimitMb, next.published ? 1 : 0, String(id)
      );
      return this.getProblem(id);
    },
    setProblemTestCount(id, count) {
      connection.prepare('UPDATE problems SET test_count = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
        .run(count, String(id));
    },
    deleteProblem(id) {
      return connection.prepare('DELETE FROM problems WHERE id = ?').run(String(id)).changes > 0;
    },
    createSubmission(input) {
      const result = connection.prepare(`
        INSERT INTO submissions (problem_id, handle, language, source, status)
        VALUES (?, ?, ?, ?, 'Pending')
      `).run(input.problemId, input.handle, input.language, input.source);
      return this.getSubmission(Number(result.lastInsertRowid));
    },
    getSubmission(id) {
      return connection.prepare(`
        SELECT id, problem_id AS problemId, handle, language, source, status, runtime_ms AS runtimeMs,
          compile_output AS compileOutput, submitted_at AS submittedAt, started_at AS startedAt,
          completed_at AS completedAt
        FROM submissions WHERE id = ?
      `).get(Number(id)) || null;
    },
    listSubmissions({ limit, problemId }) {
      const query = problemId
        ? `SELECT id, problem_id AS problemId, handle, language, status, runtime_ms AS runtimeMs,
             submitted_at AS submittedAt FROM submissions WHERE problem_id = ? ORDER BY id DESC LIMIT ?`
        : `SELECT id, problem_id AS problemId, handle, language, status, runtime_ms AS runtimeMs,
             submitted_at AS submittedAt FROM submissions ORDER BY id DESC LIMIT ?`;
      return problemId
        ? connection.prepare(query).all(String(problemId), limit)
        : connection.prepare(query).all(limit);
    },
    listTestResults(id) {
      return connection.prepare(`
        SELECT test_index AS testIndex, verdict, elapsed_ms AS elapsedMs, output_excerpt AS outputExcerpt
        FROM test_results WHERE submission_id = ? ORDER BY test_index
      `).all(Number(id));
    },
    markRunning(id) {
      connection.prepare(`UPDATE submissions SET status = 'Running', started_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(Number(id));
    },
    finishSubmission(id, status, runtimeMs, compileOutput = '') {
      connection.prepare(`
        UPDATE submissions SET status = ?, runtime_ms = ?, compile_output = ?, completed_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(status, runtimeMs, compileOutput.slice(0, 65536), Number(id));
    },
    addTestResult(id, testIndex, verdict, elapsedMs, outputExcerpt = '') {
      connection.prepare(`
        INSERT INTO test_results (submission_id, test_index, verdict, elapsed_ms, output_excerpt)
        VALUES (?, ?, ?, ?, ?)
      `).run(Number(id), testIndex, verdict, Math.max(0, Math.round(elapsedMs)), outputExcerpt.slice(0, 2048));
    },
    resetInterruptedSubmissions() {
      connection.prepare(`
        UPDATE submissions SET status = 'Pending', started_at = NULL
        WHERE status IN ('Pending', 'Running')
      `).run();
      return connection.prepare('SELECT id FROM submissions WHERE status = ? ORDER BY id').all('Pending')
        .map((row) => row.id);
    },
    ranklist() {
      const rows = connection.prepare(`
        SELECT handle, problem_id AS problemId, MIN(runtime_ms) AS runtimeMs
        FROM submissions WHERE status = 'AC' GROUP BY handle, problem_id
      `).all();
      const totals = new Map();
      for (const row of rows) {
        const entry = totals.get(row.handle) || { handle: row.handle, solved: 0, points: 0, totalRuntimeMs: 0 };
        entry.solved += 1;
        entry.points += 100;
        entry.totalRuntimeMs += row.runtimeMs;
        totals.set(row.handle, entry);
      }
      return [...totals.values()].sort((a, b) =>
        b.solved - a.solved || b.points - a.points ||
        a.totalRuntimeMs - b.totalRuntimeMs || a.handle.localeCompare(b.handle)
      ).map((entry, index) => ({ rank: index + 1, ...entry }));
    }
  };
  return database;
}

function createDatabase(filename = 'data/oj.db', testcaseDir = 'data/testcases') {
  const database = openDatabase(filename);
  const starterDir = path.resolve(testcaseDir, STARTER_PROBLEM.id);
  const filesPresent = [1, 2, 3].every((index) =>
    fs.existsSync(path.join(starterDir, `${index}.in`)) &&
    fs.existsSync(path.join(starterDir, `${index}.out`))
  );
  database.ensureStarterProblem(filesPresent ? 3 : 0);
  return database;
}

module.exports = { STARTER_PROBLEM, openDatabase, createDatabase };
