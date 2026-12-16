'use strict';

require('dotenv').config();
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const { STARTER_PROBLEM, createDatabase } = require('./db');
const { ALLOWED_LANGUAGES, JudgeWorker } = require('./judge');
const { DEFAULT_LIMITS, extractTestcaseArchive } = require('./archive');

const DIFFICULTIES = new Set(['Easy', 'Medium', 'Hard']);
const LANGUAGE_KEYS = new Set(Object.keys(ALLOWED_LANGUAGES));
const STARTER_SAMPLES = Object.freeze([
  Object.freeze({ input: '2 3\n', output: '5\n' }),
  Object.freeze({ input: '-7 12\n', output: '5\n' }),
  Object.freeze({ input: '1000000000 1000000000\n', output: '2000000000\n' })
]);

function appError(status, code, message, details) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  if (details) error.details = details;
  return error;
}

function safeEqual(left, right) {
  const leftHash = crypto.createHash('sha256').update(String(left)).digest();
  const rightHash = crypto.createHash('sha256').update(String(right)).digest();
  return crypto.timingSafeEqual(leftHash, rightHash);
}

function createSessionToken(secret, now = Date.now()) {
  const expires = now + 8 * 60 * 60 * 1000;
  const nonce = crypto.randomBytes(16).toString('hex');
  const payload = `${expires}.${nonce}`;
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${payload}.${signature}`;
}

function isValidSessionToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3 || !/^\d{13}$/.test(parts[0]) || !/^[a-f0-9]{32}$/.test(parts[1])) return false;
  if (Number(parts[0]) <= now) return false;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest();
  let actual;
  try { actual = Buffer.from(parts[2], 'hex'); } catch { return false; }
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function getCookie(request, name) {
  const cookieHeader = request.headers.cookie || '';
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) {
      try { return decodeURIComponent(part.slice(separator + 1).trim()); } catch { return ''; }
    }
  }
  return '';
}

function requireAdmin(secret) {
  return (request, _response, next) => {
    if (!isValidSessionToken(getCookie(request, 'oj_admin'), secret)) {
      return next(appError(401, 'UNAUTHORIZED', 'Admin sign-in is required'));
    }
    next();
  };
}

function validateProblemInput(body, { creating = false } = {}) {
  const errors = [];
  const result = {};
  if (creating) {
    if (typeof body.id !== 'string' || !/^\d{1,8}$/.test(body.id)) errors.push({ field: 'id', message: 'Use a numeric problem code' });
    else result.id = body.id;
  }
  if (typeof body.title !== 'string' || body.title.trim().length < 1 || body.title.trim().length > 120) {
    errors.push({ field: 'title', message: 'Title must be 1–120 characters' });
  } else result.title = body.title.trim();
  if (typeof body.statement !== 'string' || body.statement.trim().length < 1 || body.statement.length > 20000) {
    errors.push({ field: 'statement', message: 'Statement must be 1–20,000 characters' });
  } else result.statement = body.statement.trim();
  if (!DIFFICULTIES.has(body.difficulty)) errors.push({ field: 'difficulty', message: 'Difficulty must be Easy, Medium, or Hard' });
  else result.difficulty = body.difficulty;
  if (!Number.isInteger(body.timeLimitMs) || body.timeLimitMs < 50 || body.timeLimitMs > 10000) {
    errors.push({ field: 'timeLimitMs', message: 'Time limit must be 50–10,000 ms' });
  } else result.timeLimitMs = body.timeLimitMs;
  if (!Number.isInteger(body.memoryLimitMb) || body.memoryLimitMb < 16 || body.memoryLimitMb > 1024) {
    errors.push({ field: 'memoryLimitMb', message: 'Memory limit must be 16–1,024 MB' });
  } else result.memoryLimitMb = body.memoryLimitMb;
  if (body.published !== undefined) {
    if (typeof body.published !== 'boolean') errors.push({ field: 'published', message: 'Published must be true or false' });
    else result.published = body.published;
  } else if (creating) {
    result.published = true;
  }
  if (errors.length) throw appError(422, 'VALIDATION_ERROR', 'Please correct the problem fields', errors);
  return result;
}

function serializeSubmission(submission) {
  if (!submission) return null;
  const { source: _source, ...publicSubmission } = submission;
  return publicSubmission;
}

function createApp({ database, worker, config }) {
  const app = express();
  const secret = config.adminSessionSecret;
  const staticRoot = path.resolve(__dirname, 'public');
  const testcaseDir = path.resolve(config.testcaseDir);
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.archiveBytes, files: 1, fields: 0 }
  });
  const loginAttempts = new Map();
  const adminOnly = requireAdmin(secret);

  app.disable('x-powered-by');
  app.use((request, response, next) => {
    const started = Date.now();
    response.on('finish', () => {
      console.log(JSON.stringify({
        level: 'info',
        event: 'http_request',
        method: request.method,
        path: request.path,
        status: response.statusCode,
        durationMs: Date.now() - started
      }));
    });
    next();
  });
  app.use((request, response, next) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    response.setHeader('Content-Security-Policy', [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://cdn.jsdelivr.net https://cdnjs.cloudflare.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net",
      "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net data:",
      "img-src 'self' data: https://images.unsplash.com https://picsum.photos https://i.pravatar.cc",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'"
    ].join('; '));
    next();
  });
  app.use(express.json({ limit: '256kb', strict: true }));

  app.get('/api/health', (_request, response) => {
    const healthy = database.healthCheck();
    response.status(healthy ? 200 : 503).json({
      status: healthy ? 'healthy' : 'unhealthy',
      judgeEnabled: config.allowUnsandboxedJudge === true,
      queue: worker.queueState
    });
  });

  app.get('/api/openapi.json', (_request, response) => {
    response.json({
      openapi: '3.0.3',
      info: { title: 'OJ Mini API', version: '1.0.0' },
      paths: {
        '/api/health': { get: { responses: { 200: { description: 'Queue and health status' } } } },
        '/api/problems': { get: { responses: { 200: { description: 'Published problems' } } } },
        '/api/problems/{id}': { get: { parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Problem and samples' }, 404: { description: 'Not found' } } } },
        '/api/submissions': {
          get: { responses: { 200: { description: 'Recent submissions' } } },
          post: { responses: { 201: { description: 'Queued submission' }, 422: { description: 'Invalid source or language' } } }
        },
        '/api/submissions/{id}': { get: { responses: { 200: { description: 'Submission and per-test results' } } } },
        '/api/ranklist': { get: { responses: { 200: { description: 'Ranked accepted submissions' } } } },
        '/api/admin/login': {
          post: { responses: { 200: { description: 'Admin session' }, 401: { description: 'Invalid credentials' } } },
          delete: { responses: { 200: { description: 'Admin session cleared' } } }
        },
        '/api/admin/problems': {
          get: { responses: { 200: { description: 'All problem records' } } },
          post: { responses: { 201: { description: 'Created problem' } } }
        },
        '/api/admin/problems/{id}': {
          put: { responses: { 200: { description: 'Updated problem' } } },
          delete: { responses: { 200: { description: 'Deleted problem and tests' } } }
        },
        '/api/admin/problems/{id}/testcases': { post: { responses: { 200: { description: 'Validated testcase ZIP' }, 413: { description: 'Archive too large' } } } }
      }
    });
  });

  app.get('/api/problems', (_request, response) => {
    response.json({ problems: database.listProblems() });
  });

  app.get('/api/problems/:id', async (request, response, next) => {
    try {
      const problem = database.getProblem(request.params.id);
      if (!problem || !problem.published) throw appError(404, 'NOT_FOUND', 'Problem not found');
      const isStarterProblem = problem.id === STARTER_PROBLEM.id &&
        problem.title === STARTER_PROBLEM.title;
      const samples = isStarterProblem ? STARTER_SAMPLES : [];
      response.json({ problem: { ...problem, samples } });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/submissions', (request, response, next) => {
    try {
      if (config.allowUnsandboxedJudge !== true) {
        throw appError(
          503,
          'JUDGE_DISABLED',
          'Code execution is disabled. Set ALLOW_UNSANDBOXED_JUDGE=true only for trusted submissions; this runner is not a sandbox.'
        );
      }
      const { problemId, language, source, handle } = request.body || {};
      if (typeof problemId !== 'string' || !/^\d{1,8}$/.test(problemId)) {
        throw appError(422, 'VALIDATION_ERROR', 'problemId must be a numeric problem code');
      }
      if (!LANGUAGE_KEYS.has(language)) {
        throw appError(422, 'VALIDATION_ERROR', 'Language must be cpp17 or python3');
      }
      if (typeof source !== 'string' || source.length === 0 || Buffer.byteLength(source, 'utf8') > config.maxSourceBytes) {
        throw appError(422, 'VALIDATION_ERROR', `Source must be 1–${config.maxSourceBytes} bytes`);
      }
      const normalizedHandle = handle === undefined ? 'guest' : handle;
      if (typeof normalizedHandle !== 'string' || !/^[A-Za-z0-9_]{2,24}$/.test(normalizedHandle)) {
        throw appError(422, 'VALIDATION_ERROR', 'Handle must be 2–24 letters, numbers, or underscores');
      }
      const problem = database.getProblem(problemId);
      if (!problem || !problem.published) throw appError(404, 'NOT_FOUND', 'Problem not found');
      const submission = database.createSubmission({ problemId, language, source, handle: normalizedHandle });
      worker.enqueue(submission.id);
      response.status(201).json({ submission: serializeSubmission(submission) });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/submissions', (request, response, next) => {
    try {
      const limitText = request.query.limit === undefined ? '50' : String(request.query.limit);
      if (!/^\d{1,3}$/.test(limitText) || Number(limitText) < 1 || Number(limitText) > 100) {
        throw appError(422, 'VALIDATION_ERROR', 'limit must be an integer from 1 to 100');
      }
      const problemId = request.query.problemId === undefined ? undefined : String(request.query.problemId);
      if (problemId !== undefined && !/^\d{1,8}$/.test(problemId)) {
        throw appError(422, 'VALIDATION_ERROR', 'problemId must be a numeric problem code');
      }
      response.json({
        submissions: database.listSubmissions({ limit: Number(limitText), problemId })
          .map(serializeSubmission)
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/submissions/:id', (request, response, next) => {
    try {
      if (!/^\d+$/.test(request.params.id)) throw appError(404, 'NOT_FOUND', 'Submission not found');
      const submission = database.getSubmission(Number(request.params.id));
      if (!submission) throw appError(404, 'NOT_FOUND', 'Submission not found');
      const tests = database.listTestResults(submission.id);
      response.json({ submission: serializeSubmission(submission), tests });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/ranklist', (_request, response) => {
    response.json({ entries: database.ranklist() });
  });

  app.post('/api/admin/login', (request, response, next) => {
    try {
      const address = request.ip || request.socket.remoteAddress || 'unknown';
      const now = Date.now();
      const previous = loginAttempts.get(address);
      if (previous && now - previous.firstAt < 15 * 60 * 1000 && previous.count >= 5) {
        throw appError(429, 'RATE_LIMITED', 'Too many sign-in attempts; try again in 15 minutes');
      }
      const password = request.body && request.body.password;
      if (typeof password !== 'string' || !safeEqual(password, config.adminPassword)) {
        const attempt = previous && now - previous.firstAt < 15 * 60 * 1000
          ? { firstAt: previous.firstAt, count: previous.count + 1 }
          : { firstAt: now, count: 1 };
        loginAttempts.set(address, attempt);
        throw appError(401, 'UNAUTHORIZED', 'Incorrect admin password');
      }
      loginAttempts.delete(address);
      const token = createSessionToken(secret, now);
      const secure = config.nodeEnv === 'production' ? '; Secure' : '';
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('Set-Cookie', `oj_admin=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secure}`);
      response.json({ authenticated: true });
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/admin/login', (_request, response) => {
    const secure = config.nodeEnv === 'production' ? '; Secure' : '';
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Set-Cookie', `oj_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`);
    response.json({ authenticated: false });
  });

  app.use('/api/admin', adminOnly);

  app.get('/api/admin/problems', (_request, response) => {
    response.json({ problems: database.listAllProblems() });
  });

  app.post('/api/admin/problems', (request, response, next) => {
    try {
      const problem = database.createProblem(validateProblemInput(request.body || {}, { creating: true }));
      response.status(201).json({ problem });
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_PRIMARYKEY' || error.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
          /UNIQUE constraint failed/.test(error.message || '')) {
        return next(appError(409, 'CONFLICT', 'Problem code already exists'));
      }
      next(error);
    }
  });

  app.put('/api/admin/problems/:id', (request, response, next) => {
    try {
      if (!/^\d{1,8}$/.test(request.params.id)) throw appError(422, 'VALIDATION_ERROR', 'Invalid problem code');
      const fields = validateProblemInput(request.body || {});
      const problem = database.updateProblem(request.params.id, fields);
      if (!problem) throw appError(404, 'NOT_FOUND', 'Problem not found');
      response.json({ problem });
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/admin/problems/:id', async (request, response, next) => {
    try {
      if (!/^\d{1,8}$/.test(request.params.id)) throw appError(422, 'VALIDATION_ERROR', 'Invalid problem code');
      const deleted = database.deleteProblem(request.params.id);
      if (!deleted) throw appError(404, 'NOT_FOUND', 'Problem not found');
      await fs.rm(path.join(testcaseDir, request.params.id), { recursive: true, force: true });
      response.json({ deleted: true });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/problems/:id/testcases', (request, response, next) => {
    upload.single('file')(request, response, async (uploadError) => {
      if (uploadError) {
        const status = uploadError.code === 'LIMIT_FILE_SIZE' ? 413 : 422;
        return next(appError(status, status === 413 ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR', uploadError.message));
      }
      try {
        const id = request.params.id;
        if (!/^\d{1,8}$/.test(id)) throw appError(422, 'VALIDATION_ERROR', 'Invalid problem code');
        if (!database.getProblem(id)) throw appError(404, 'NOT_FOUND', 'Problem not found');
        if (!request.file) throw appError(422, 'VALIDATION_ERROR', 'Upload one ZIP file in the file field');
        const result = await extractTestcaseArchive(request.file.buffer, testcaseDir, id, {
          ...DEFAULT_LIMITS,
          archiveBytes: config.archiveBytes,
          totalBytes: config.totalTestcaseBytes
        });
        database.setProblemTestCount(id, result.testCount);
        response.json({ problemId: id, testCount: result.testCount });
      } catch (error) {
        if (error.message && /ZIP|archive|testcase|Test \d|\.in|\.out|file|size|consecutively|encrypted|duplicate|unsupported/i.test(error.message)) {
          return next(appError(422, 'VALIDATION_ERROR', error.message));
        }
        next(error);
      }
    });
  });

  app.use(express.static(staticRoot, { index: 'index.html', fallthrough: true }));
  app.get('/problems/:id', (_request, response) => response.sendFile(path.join(staticRoot, 'problem.html')));
  app.get('/submissions', (_request, response) => response.sendFile(path.join(staticRoot, 'submissions.html')));
  app.get('/ranklist', (_request, response) => response.sendFile(path.join(staticRoot, 'ranklist.html')));
  app.get('/admin', (_request, response) => response.sendFile(path.join(staticRoot, 'admin.html')));

  app.use('/api', (_request, _response, next) => next(appError(404, 'NOT_FOUND', 'API route not found')));
  app.use((error, _request, response, _next) => {
    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) {
      console.error(JSON.stringify({ level: 'error', event: 'request_failed', message: error.message }));
    }
    response.status(status).json({
      error: {
        code: error.code || 'INTERNAL_ERROR',
        message: status >= 500 ? 'An unexpected server error occurred' : error.message,
        ...(error.details ? { details: error.details } : {})
      }
    });
  });
  return app;
}

function readConfig(environment = process.env) {
  const numberSetting = (key, fallback, min, max) => {
    const value = environment[key] === undefined ? fallback : Number(environment[key]);
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${key} must be ${min}–${max}`);
    return value;
  };
  const adminPassword = environment.ADMIN_PASSWORD;
  const adminSessionSecret = environment.ADMIN_SESSION_SECRET;
  if (!adminPassword || adminPassword.length < 16 || adminPassword.startsWith('replace-with-')) {
    throw new Error('ADMIN_PASSWORD must be set to a strong password of at least 16 characters');
  }
  if (!adminSessionSecret || Buffer.byteLength(adminSessionSecret) < 32 || adminSessionSecret.startsWith('replace-with-')) {
    throw new Error('ADMIN_SESSION_SECRET must be set to at least 32 bytes of random data');
  }
  return {
    host: environment.HOST || '127.0.0.1',
    port: numberSetting('PORT', 3000, 1, 65535),
    databasePath: environment.DATABASE_PATH || 'data/oj.db',
    testcaseDir: environment.TESTCASE_DIR || 'data/testcases',
    workDir: environment.JUDGE_WORK_DIR || '/tmp',
    adminPassword,
    adminSessionSecret,
    allowUnsandboxedJudge: environment.ALLOW_UNSANDBOXED_JUDGE === 'true',
    nodeEnv: environment.NODE_ENV || 'development',
    maxSourceBytes: numberSetting('MAX_SOURCE_BYTES', 100000, 1024, 500000),
    archiveBytes: numberSetting('MAX_TESTCASE_ARCHIVE_BYTES', 10 * 1024 * 1024, 1024, 50 * 1024 * 1024),
    totalTestcaseBytes: numberSetting('MAX_TESTCASE_TOTAL_BYTES', 64 * 1024 * 1024, 1024, 256 * 1024 * 1024)
  };
}

function verifyToolchain() {
  if (process.platform !== 'linux') throw new Error('OJ Mini judging requires Linux');
  if (!/^24\./.test(process.versions.node)) throw new Error('Node.js 24.x is required');
  const checks = [
    { command: 'g++', args: ['--version'], pattern: /\b10\.2\.1\b/, label: 'g++ 10.2.1' },
    { command: 'python3', args: ['--version'], pattern: /\bPython 3\.9\.2\b/, label: 'Python 3.9.2' },
    { command: 'timeout', args: ['--version'], pattern: /timeout \(GNU coreutils\)/, label: 'GNU timeout' },
    { command: 'bash', args: ['--version'], pattern: /GNU bash, version/, label: 'GNU Bash' }
  ];
  for (const check of checks) {
    const result = spawnSync(check.command, check.args, { encoding: 'utf8', timeout: 5000, windowsHide: true });
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    if (result.error || result.status !== 0 || !check.pattern.test(output)) {
      throw new Error(`${check.label} is required; run ${check.command} --version on the Linux host`);
    }
  }
}

function startServer(config = readConfig()) {
  verifyToolchain();
  const testcaseDir = path.resolve(config.testcaseDir);
  const database = createDatabase(config.databasePath, testcaseDir);
  const worker = new JudgeWorker({
    database,
    testcaseDir,
    workDir: config.workDir
  });
  if (config.allowUnsandboxedJudge === true) worker.start();
  const app = createApp({ database, worker, config });
  const server = app.listen(config.port, config.host, () => {
    console.log(JSON.stringify({
      level: 'info',
      event: 'server_started',
      host: config.host,
      port: config.port,
      judgeEnabled: config.allowUnsandboxedJudge === true,
      warning: 'The judge is not sandboxed; trusted submissions only even when execution is enabled'
    }));
  });
  const shutdown = () => {
    const workerStopped = worker.stop();
    server.close(() => {
      workerStopped.then(() => {
        database.close();
        process.exit(0);
      });
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return { app, server, worker, database };
}

if (require.main === module) {
  try {
    startServer();
  } catch (error) {
    console.error(JSON.stringify({ level: 'fatal', event: 'startup_failed', message: error.message }));
    process.exitCode = 1;
  }
}

module.exports = {
  createApp,
  createSessionToken,
  isValidSessionToken,
  readConfig,
  startServer,
  verifyToolchain
};
