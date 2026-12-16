'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ALLOWED_LANGUAGES = Object.freeze({
  cpp17: Object.freeze({ label: 'C++17', compiler: 'cpp' }),
  python3: Object.freeze({ label: 'Python 3', compiler: 'python' })
});

const LIMIT_WRAPPER = 'ulimit -v "$1" || exit 125; ulimit -f "$2" || exit 125; shift 2; exec "$@"';
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const COMPILE_TIMEOUT_MS = 30_000;
const JUDGE_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';

function minimalExecutionEnvironment(cwd) {
  return {
    PATH: JUDGE_PATH,
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    HOME: cwd,
    TMPDIR: cwd
  };
}

function normalizeOutput(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n').map((line) => line.replace(/[ \t]+$/g, ''));
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}

function classifyProcessResult(result) {
  if (result.timedOut || result.exitCode === 124) return 'TLE';
  if (result.signal === 'SIGKILL' || result.exitCode === 137) return 'MLE';
  if (/\b(?:MemoryError|bad_alloc|std::bad_alloc|Cannot allocate memory)\b/i.test(result.stderr || '')) {
    return 'MLE';
  }
  if (result.exitCode !== 0 || result.signal || result.outputLimitExceeded) return 'RTE';
  return 'AC';
}

async function runLimitedCommand({
  command,
  args,
  cwd,
  stdinPath,
  stdoutPath,
  stderrPath,
  timeoutMs,
  memoryLimitMb
}) {
  const stdinFd = stdinPath ? fs.openSync(stdinPath, 'r') : fs.openSync(os.devNull, 'r');
  const stdoutFd = fs.openSync(stdoutPath, 'w', 0o600);
  const stderrFd = fs.openSync(stderrPath, 'w', 0o600);
  const startedAt = Date.now();
  const timeoutSeconds = `${Math.max(1, timeoutMs) / 1000}s`;
  const memoryKb = String(Math.max(16, memoryLimitMb) * 1024);
  const outputBlocks = String(Math.ceil(MAX_OUTPUT_BYTES / 1024));
  const childArgs = [
    '--signal=TERM', '--kill-after=500ms', timeoutSeconds,
    'bash', '-c', LIMIT_WRAPPER, 'oj-runner',
    memoryKb, outputBlocks, command, ...args
  ];

  let child;
  let watchdog;
  let forceKill;
  let timedOut = false;
  try {
    const processResult = await new Promise((resolve, reject) => {
      child = spawn('timeout', childArgs, {
        cwd,
        env: minimalExecutionEnvironment(cwd),
        detached: process.platform !== 'win32',
        stdio: [stdinFd, stdoutFd, stderrFd],
        windowsHide: true
      });
      const killGroup = (signal) => {
        if (!child || !child.pid || process.platform === 'win32') return;
        try { process.kill(-child.pid, signal); } catch {}
      };
      watchdog = setTimeout(() => {
        timedOut = true;
        killGroup('SIGTERM');
        forceKill = setTimeout(() => killGroup('SIGKILL'), 500);
      }, Math.max(1000, timeoutMs + 1500));
      child.once('error', (error) => reject(error));
      child.once('close', (exitCode, signal) => {
        clearTimeout(watchdog);
        clearTimeout(forceKill);
        resolve({ exitCode, signal });
      });
    });
    const [stdout, stderr] = await Promise.all([
      fsp.readFile(stdoutPath).then((value) => value.toString('utf8')),
      fsp.readFile(stderrPath).then((value) => value.toString('utf8'))
    ]);
    const outputStat = await fsp.stat(stdoutPath);
    const stderrStat = await fsp.stat(stderrPath);
    return {
      ...processResult,
      timedOut: timedOut || processResult.exitCode === 124,
      elapsedMs: Date.now() - startedAt,
      stdout,
      stderr,
      outputLimitExceeded: outputStat.size >= MAX_OUTPUT_BYTES || stderrStat.size >= MAX_OUTPUT_BYTES
    };
  } finally {
    clearTimeout(watchdog);
    clearTimeout(forceKill);
    if (child && child.pid && process.platform !== 'win32') {
      try { process.kill(-child.pid, 'SIGKILL'); } catch {}
    }
    for (const fd of [stdinFd, stdoutFd, stderrFd]) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

async function listTestcases(testcaseDir, problemId) {
  if (!/^\d{1,8}$/.test(String(problemId))) throw new Error('Invalid problem id');
  const directory = path.resolve(testcaseDir, String(problemId));
  const directoryStat = await fsp.lstat(directory);
  if (directoryStat.isSymbolicLink() || !directoryStat.isDirectory()) {
    throw new Error('Testcase folder must be a regular directory');
  }
  const entries = await fsp.readdir(directory, { withFileTypes: true });
  const indices = entries
    .filter((entry) => entry.isFile() && /^\d+\.in$/.test(entry.name))
    .map((entry) => Number(entry.name.slice(0, -3)))
    .sort((a, b) => a - b);
  if (indices.length === 0) throw new Error('Problem has no testcases');
  const cases = [];
  for (let offset = 0; offset < indices.length; offset += 1) {
    const index = indices[offset];
    if (index !== offset + 1) throw new Error('Testcases must be consecutively numbered');
    const inputPath = path.join(directory, `${index}.in`);
    const outputPath = path.join(directory, `${index}.out`);
    const [inputStat, outputStat] = await Promise.all([
      fsp.lstat(inputPath),
      fsp.lstat(outputPath)
    ]);
    if (inputStat.isSymbolicLink() || !inputStat.isFile() ||
        outputStat.isSymbolicLink() || !outputStat.isFile()) {
      throw new Error(`Test ${index} input and output must be regular files`);
    }
    cases.push({ index, inputPath, outputPath });
  }
  return cases;
}

class JudgeWorker {
  constructor({ database, testcaseDir = 'data/testcases', workDir = os.tmpdir() }) {
    this.database = database;
    this.testcaseDir = path.resolve(testcaseDir);
    this.workDir = path.resolve(workDir);
    this.pending = [];
    this.running = false;
    this.accepting = true;
    this.started = false;
    this.stopWaiters = [];
  }

  get queueState() {
    return { pending: this.pending.length, running: this.running };
  }

  enqueue(submissionId) {
    if (!this.accepting) throw new Error('Judge queue is shutting down');
    if (!this.pending.includes(Number(submissionId))) this.pending.push(Number(submissionId));
    this.pump();
  }

  start() {
    if (this.started) return;
    this.started = true;
    const recovered = this.database.resetInterruptedSubmissions();
    this.pending.push(...recovered);
    this.pump();
  }

  async pump() {
    if (this.running || this.pending.length === 0 || !this.accepting) return;
    this.running = true;
    const id = this.pending.shift();
    try {
      await this.runSubmission(id);
    } catch (error) {
      console.error(JSON.stringify({ level: 'error', event: 'judge_submission_failed', submissionId: id, error: error.message }));
      try {
        this.database.finishSubmission(id, 'RTE', 0, error.message);
      } catch {}
    } finally {
      this.running = false;
      if (this.pending.length > 0 && this.accepting) queueMicrotask(() => this.pump());
      if (!this.accepting) {
        for (const resolve of this.stopWaiters.splice(0)) resolve();
      }
    }
  }

  async runSubmission(id) {
    const submission = this.database.getSubmission(id);
    if (!submission || submission.status !== 'Pending') return;
    const problem = this.database.getProblem(submission.problemId);
    if (!problem) {
      this.database.finishSubmission(id, 'RTE', 0, 'Problem no longer exists');
      return;
    }
    const language = ALLOWED_LANGUAGES[submission.language];
    if (!language) {
      this.database.finishSubmission(id, 'RTE', 0, 'Unsupported language');
      return;
    }

    this.database.markRunning(id);
    await fsp.mkdir(this.workDir, { recursive: true });
    const runDirectory = await fsp.mkdtemp(path.join(this.workDir, `oj_run_${id}_`));
    let totalRuntimeMs = 0;
    try {
      const sourcePath = path.join(runDirectory, language.compiler === 'cpp' ? 'main.cpp' : 'main.py');
      const stdoutPath = path.join(runDirectory, 'stdout.txt');
      const stderrPath = path.join(runDirectory, 'stderr.txt');
      await fsp.writeFile(sourcePath, submission.source, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      let command;
      let args;
      if (language.compiler === 'cpp') {
        const binaryPath = path.join(runDirectory, 'program');
        const compile = await runLimitedCommand({
          command: 'g++',
          args: ['-O2', '-std=c++17', sourcePath, '-o', binaryPath],
          cwd: runDirectory,
          stdoutPath,
          stderrPath,
          timeoutMs: COMPILE_TIMEOUT_MS,
          memoryLimitMb: Math.min(1024, problem.memoryLimitMb * 2)
        });
        if (compile.exitCode !== 0 || compile.signal || compile.timedOut) {
          const diagnostics = compile.timedOut
            ? 'Compilation timed out'
            : `${compile.stderr}${compile.stdout}`.slice(0, 65536) || `Compiler exited with ${compile.exitCode}`;
          this.database.finishSubmission(id, 'CE', 0, diagnostics);
          return;
        }
        command = binaryPath;
        args = [];
      } else {
        command = 'python3';
        args = ['-I', sourcePath];
      }

      const cases = await listTestcases(this.testcaseDir, submission.problemId);
      for (const testCase of cases) {
        const result = await runLimitedCommand({
          command,
          args,
          cwd: runDirectory,
          stdinPath: testCase.inputPath,
          stdoutPath,
          stderrPath,
          timeoutMs: problem.timeLimitMs,
          memoryLimitMb: problem.memoryLimitMb
        });
        totalRuntimeMs += result.elapsedMs;
        let verdict = classifyProcessResult(result);
        if (verdict === 'AC') {
          const expected = await fsp.readFile(testCase.outputPath, 'utf8');
          if (normalizeOutput(result.stdout) !== normalizeOutput(expected)) verdict = 'WA';
        }
        this.database.transaction(() => {
          this.database.addTestResult(
            id, testCase.index, verdict, result.elapsedMs,
            result.stderr || result.stdout
          );
        });
        if (verdict !== 'AC') {
          this.database.finishSubmission(id, verdict, totalRuntimeMs);
          return;
        }
      }
      this.database.finishSubmission(id, 'AC', totalRuntimeMs);
    } finally {
      await fsp.rm(runDirectory, { recursive: true, force: true });
    }
  }

  stop() {
    this.accepting = false;
    if (!this.running) return Promise.resolve();
    return new Promise((resolve) => this.stopWaiters.push(resolve));
  }
}

module.exports = {
  ALLOWED_LANGUAGES,
  JudgeWorker,
  classifyProcessResult,
  listTestcases,
  minimalExecutionEnvironment,
  normalizeOutput,
  runLimitedCommand
};
