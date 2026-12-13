import { mkdtempSync, readdirSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Database } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import { createFoundationScope } from '../../packages/worknerve/src/runtime/foundation-scope.ts';
import { openFoundationDatabase } from '../../packages/worknerve/src/infrastructure/sqlite-foundation.ts';
import { publicFixture } from '../fixtures/requirements.mjs';

const scratch = new Set<string>();
afterEach(() => {
  for (const dir of scratch) {
    scratch.delete(dir);
    for (const name of readdirSync(dir)) unlinkSync(join(dir, name));
    rmdirSync(dir);
  }
});

function databasePath() {
  const temp = realpathSync(tmpdir());
  const directory = realpathSync(mkdtempSync(join(temp, 'worknerve-foundation-')));
  expect(dirname(directory)).toBe(temp);
  scratch.add(directory);
  return join(directory, 'foundation.sqlite');
}

describe('managed foundation', () => {
  it('shares one resource, interrupts an active fiber and finalizes its layer', async () => {
    const events: string[] = [];
    const scope = createFoundationScope(() => { events.push('open'); return {}; }, () => { events.push('close'); });
    const [a, b] = await Promise.all([scope.ready(), scope.ready()]);
    expect(a).toBe(b);
    let begin!: () => void;
    const started = new Promise<void>(resolve => { begin = resolve; });
    const operation = scope.run((_, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        events.push('abort');
        reject(signal.reason);
      }, { once: true });
      begin();
    })).catch(error => error);
    await started;
    await scope.close();
    await operation;
    expect(events).toEqual(['open', 'abort', 'close']);
  });

  it('recovers a partial startup, owns SQLite, cancels queries and closes the view once', async () => {
    const events: string[] = [];
    let fail = true;
    const runtime = createManagedBackendRuntime({ databasePath: databasePath(), ports: {
      ...publicFixture(),
      resources: [
        () => { events.push('acquire'); return () => { events.push('release'); }; },
        () => { if (fail) throw Error('fixture acquisition failed'); return () => {}; }
      ]
    } });
    const read = { capability: 'requirements.read' };
    expect(await runtime.openView('A').query(read)).toEqual({ status: 'unavailable' });
    expect(await runtime.start()).toBe('unavailable');
    expect(events).toEqual(['acquire', 'release']);
    fail = false;
    try {
      expect(await Promise.all([runtime.start(), runtime.start()])).toEqual(['started', 'started']);
      expect(runtime.storageInfo()).toMatchObject({ version: expect.any(String), sourceId: expect.any(String), journalMode: 'wal' });
      const view = runtime.openView('A');
      const unsubscribe = view.onClose(() => { events.push('unsubscribed'); });
      unsubscribe();
      view.onClose(() => { events.push('view-close'); });
      const controller = new AbortController();
      const pending = view.query(read, controller.signal);
      controller.abort();
      expect(await pending).toEqual({ status: 'cancelled' });
      expect(await view.query(read)).toMatchObject({ status: 'ok', requirements: [{ id: 'R-101' }] });
      expect(await view.query({ ...read, requirementId: 'R-102' })).toEqual({ status: 'unavailable' });
      expect(await Promise.all([runtime.close(), runtime.close()])).toEqual(['closed', 'closed']);
      expect(await view.query(read)).toEqual({ status: 'unavailable' });
      expect(await runtime.start()).toBe('started');
      expect(await view.query(read)).toEqual({ status: 'unavailable' });
    } finally {
      expect(await runtime.close()).toBe('closed');
    }
    expect(events).toEqual(['acquire', 'release', 'acquire', 'release', 'view-close', 'acquire', 'release']);
  });

  it('commits and rolls back through the managed repository, fencing handles across restarts', async () => {
    const runtime = createManagedBackendRuntime({ databasePath: databasePath() });
    expect(runtime.foundationChecks()).toBeUndefined();
    try {
      expect(await runtime.start()).toBe('started');
      const first = runtime.foundationChecks()!;
      first.record('a', [{ name: 'boot', outcome: 'pass' }, { name: 'probe', outcome: 'fail' }]);
      expect(() => first.record('a', [
        { name: 'rollback', outcome: 'pass' }, { name: 'boot', outcome: 'fail' }
      ])).toThrow();
      expect(first.lookup('a', 'rollback')).toBeUndefined();
      expect(first.lookup('a', 'boot')).toBe('pass');
      const closing = runtime.close();
      expect(() => first.lookup('a', 'boot')).toThrow();
      expect(await closing).toBe('closed');
      expect(await runtime.start()).toBe('started');
      expect(() => first.record('b', [{ name: 'boot', outcome: 'fail' }])).toThrow();
      const reopened = runtime.foundationChecks()!;
      expect(reopened.lookup('a', 'boot')).toBe('pass');
      expect(reopened.lookup('a', 'probe')).toBe('fail');
      expect(reopened.lookup('a', 'rollback')).toBeUndefined();
      expect(reopened.lookup('b', 'boot')).toBeUndefined();
    } finally {
      expect(await runtime.close()).toBe('closed');
    }
  });

  it('rolls back and reopens a real WAL database after a process exits before COMMIT', () => {
    const path = databasePath();
    const owner = openFoundationDatabase(path);
    expect(owner.info.journalMode).toBe('wal');
    owner.close();
    const first = new Database(path);
    try {
      first.exec('CREATE TABLE fixture(id TEXT PRIMARY KEY) STRICT; BEGIN IMMEDIATE');
      first.prepare('INSERT INTO fixture VALUES (?)').run('rolled-back');
      expect(() => first.prepare('INSERT INTO fixture VALUES (?)').run('rolled-back')).toThrow();
      first.exec('ROLLBACK');
      first.prepare('INSERT INTO fixture VALUES (?)').run('durable');
    } finally {
      first.close();
    }
    const script = "import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync(process.argv[1]); db.exec(\"BEGIN IMMEDIATE; INSERT INTO fixture VALUES ('uncommitted')\"); console.log('pending'); process.exit(23);";
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script, path], { encoding: 'utf8', timeout: 5000, windowsHide: true });
    expect(child.status).toBe(23);
    expect(child.stdout).toContain('pending');
    const reopened = new Database(path);
    try {
      expect(reopened.prepare('SELECT id FROM fixture ORDER BY id').all()).toEqual([{ id: 'durable' }]);
    } finally {
      reopened.close();
    }
  });
});
