'use strict';
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS projects(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, prefix TEXT NOT NULL, folder TEXT NOT NULL UNIQUE,
  main_branch TEXT NOT NULL DEFAULT 'main', allowed_commands TEXT NOT NULL DEFAULT '[]',
  regression_command TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
  paused INTEGER NOT NULL DEFAULT 0, next_no INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS requirements(
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  content TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'interviewing', error TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tasks(
  id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  requirement_id INTEGER NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
  title TEXT NOT NULL, col TEXT NOT NULL DEFAULT 'todo' CHECK(col IN('todo','doing','finished','done')),
  spec_version INTEGER NOT NULL DEFAULT 1, on_hold INTEGER NOT NULL DEFAULT 0,
  review_version INTEGER NOT NULL DEFAULT 0, review_rounds INTEGER NOT NULL DEFAULT 0, need_refine TEXT,
  branch TEXT, worktree TEXT, pr TEXT, head_sha TEXT, summary TEXT, fail_count INTEGER NOT NULL DEFAULT 0,
  error TEXT, merge_error TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS task_dependencies(
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  depends_on_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, PRIMARY KEY(task_id, depends_on_id));
CREATE TABLE IF NOT EXISTS task_specs(
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  spec TEXT NOT NULL, locked_at TEXT, PRIMARY KEY(task_id, version));
CREATE TABLE IF NOT EXISTS test_runs(
  id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  tc_id TEXT NOT NULL, spec_version INTEGER NOT NULL, commit_sha TEXT NOT NULL, passed INTEGER NOT NULL,
  actual TEXT NOT NULL, exit_code INTEGER, log_path TEXT, source TEXT NOT NULL,
  confirmed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS evidence(
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
  path TEXT NOT NULL, sha256 TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
  id INTEGER PRIMARY KEY, claude_id TEXT NOT NULL, token TEXT NOT NULL UNIQUE, kind TEXT NOT NULL,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  requirement_id INTEGER REFERENCES requirements(id) ON DELETE CASCADE,
  task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE, status TEXT NOT NULL,
  prompt TEXT, started INTEGER NOT NULL DEFAULT 0, start_version INTEGER NOT NULL DEFAULT 0,
  submitted INTEGER NOT NULL DEFAULT 0, nudges INTEGER NOT NULL DEFAULT 0, error TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS questions(
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  requirement_id INTEGER REFERENCES requirements(id) ON DELETE CASCADE,
  task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE, session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, content TEXT NOT NULL, options TEXT NOT NULL DEFAULT '[]', payload TEXT,
  status TEXT NOT NULL DEFAULT 'open', answer TEXT, delivered INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS attachments(
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL, path TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chat_messages(
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  role TEXT NOT NULL, text TEXT NOT NULL, delivered INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY, task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  actor TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL);
`;

function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  for (const [t, c] of [['questions', 'recommended TEXT'], ['questions', 'reason TEXT'], ['requirements', "images TEXT NOT NULL DEFAULT '[]'"], ['chat_messages', "images TEXT NOT NULL DEFAULT '[]'"], ['tasks', 'closed_at TEXT'], ['requirements', 'closed_at TEXT']]) try { db.exec(`ALTER TABLE ${t} ADD COLUMN ${c}`); } catch { /* already there */ }
  const cache = new Map();
  const st = (q) => { if (!cache.has(q)) cache.set(q, db.prepare(q)); return cache.get(q); };
  const api = {
    run: (q, ...a) => st(q).run(...a),
    get: (q, ...a) => st(q).get(...a),
    all: (q, ...a) => st(q).all(...a),
    insert(table, row) {
      const k = Object.keys(row);
      return Number(api.run(`INSERT INTO ${table}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`, ...Object.values(row)).lastInsertRowid);
    },
    update(table, id, row) {
      const k = Object.keys(row);
      api.run(`UPDATE ${table} SET ${k.map((x) => x + '=?').join(',')} WHERE id=?`, ...Object.values(row), id);
    },
    tx(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    close: () => db.close(),
  };
  return api;
}
module.exports = { openDb };
