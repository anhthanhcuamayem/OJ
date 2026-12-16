CREATE TABLE IF NOT EXISTS problems (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  statement TEXT NOT NULL,
  difficulty TEXT NOT NULL CHECK (difficulty IN ('Easy', 'Medium', 'Hard')),
  time_limit_ms INTEGER NOT NULL CHECK (time_limit_ms BETWEEN 50 AND 10000),
  memory_limit_mb INTEGER NOT NULL CHECK (memory_limit_mb BETWEEN 16 AND 1024),
  published INTEGER NOT NULL DEFAULT 1 CHECK (published IN (0, 1)),
  test_count INTEGER NOT NULL DEFAULT 0 CHECK (test_count >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  problem_id TEXT NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
  handle TEXT NOT NULL,
  language TEXT NOT NULL CHECK (language IN ('cpp17', 'python3')),
  source TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Pending', 'Running', 'AC', 'WA', 'TLE', 'MLE', 'RTE', 'CE')),
  runtime_ms INTEGER NOT NULL DEFAULT 0,
  compile_output TEXT NOT NULL DEFAULT '',
  submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at TEXT,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS submissions_recent_idx ON submissions(id DESC);
CREATE INDEX IF NOT EXISTS submissions_problem_idx ON submissions(problem_id, id DESC);

CREATE TABLE IF NOT EXISTS test_results (
  submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  test_index INTEGER NOT NULL CHECK (test_index > 0),
  verdict TEXT NOT NULL CHECK (verdict IN ('AC', 'WA', 'TLE', 'MLE', 'RTE')),
  elapsed_ms INTEGER NOT NULL CHECK (elapsed_ms >= 0),
  output_excerpt TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (submission_id, test_index)
);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
