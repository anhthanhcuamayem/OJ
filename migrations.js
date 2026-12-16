'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const MIGRATIONS_DIRECTORY = path.join(__dirname, 'migrations');

function runMigrations(connection, directory = MIGRATIONS_DIRECTORY) {
  connection.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const files = fs.readdirSync(directory)
    .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/i.test(name))
    .sort();
  for (const filename of files) {
    const applied = connection.prepare('SELECT version FROM schema_migrations WHERE version = ?').get(filename);
    if (applied) continue;

    const sql = fs.readFileSync(path.join(directory, filename), 'utf8');
    connection.exec('BEGIN IMMEDIATE');
    try {
      connection.exec(sql);
      connection.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(filename);
      connection.exec('COMMIT');
    } catch (error) {
      connection.exec('ROLLBACK');
      throw error;
    }
  }
}

module.exports = { MIGRATIONS_DIRECTORY, runMigrations };

if (require.main === module) {
  const filename = process.env.DATABASE_PATH || 'data/oj.db';
  const resolved = path.resolve(filename);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const connection = new DatabaseSync(resolved);
  try {
    connection.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    runMigrations(connection);
    console.log(`Applied schema migrations to ${resolved}`);
  } finally {
    connection.close();
  }
}
