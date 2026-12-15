import {
  DELTA_CODEC,
  DELTA_PROTOCOL_VERSION,
  decideDeltaSubmission,
  decodeAuthorizedSnapshot,
  type CanonicalSnapshot,
  type DeltaReceipt,
  type DeltaStreamIdentity
} from '@worknerve/contracts/delta';

// Narrow persistence owner for the rc.2/C08 nine-collection Delta stream.
// The database handle is private to this module and never exposed to callers
// or capabilities. Every write runs in a short BEGIN IMMEDIATE transaction.

export interface DeltaDatabase {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...parameters: readonly unknown[]): unknown;
    all(...parameters: readonly unknown[]): unknown[];
    run(...parameters: readonly unknown[]): { changes: number | bigint };
  };
  readonly isTransaction: boolean;
  close(): void;
}

export type DeltaHandle = Readonly<{
  handleId: string;
  subject: string;
  authGeneration: number;
  streamGeneration: number;
  streamId: string;
  accessEpoch: string;
}>;

export type DeltaStoreState = Readonly<{
  stream: DeltaStreamIdentity;
  snapshot: CanonicalSnapshot;
  revision: number;
  baselineGeneratedAt: string;
  receipts: readonly DeltaReceipt[];
}>;

export type DeltaInitializeResult =
  | Readonly<{ status: 'ok'; revision: number; baselineGeneratedAt: string }>
  | Readonly<{ status: 'already-initialized' | 'epoch-reused' | 'unavailable' }>
  | Readonly<{ status: 'invalid'; reason: string }>;

export type DeltaResetResult =
  | Readonly<{ status: 'ok'; revision: number; baselineGeneratedAt: string }>
  | Readonly<{ status: 'epoch-reused' | 'unavailable' }>
  | Readonly<{ status: 'invalid'; reason: string }>;

export type DeltaGrantResult = Readonly<{ status: 'ok'; generation: number }> | Readonly<{ status: 'invalid' }>;
export type DeltaRevokeResult = Readonly<{ status: 'ok' }>;
export type DeltaOpenHandleResult =
  | Readonly<{ status: 'ok'; handle: DeltaHandle }>
  | Readonly<{ status: 'unavailable' }>;
export type DeltaReadResult = Readonly<{ status: 'ok' } & DeltaStoreState> | Readonly<{ status: 'unauthorized' | 'unavailable' }>;
export type DeltaAuthorizationState =
  | Readonly<{ status: 'active'; generation: number }>
  | Readonly<{ status: 'inactive' | 'no-stream' | 'unavailable' }>;

export type DeltaApplyResult =
  | Readonly<{ status: 'applied' | 'replayed'; receipt: DeltaReceipt; currentRevision: number; baselineGeneratedAt: string }>
  | Readonly<{ status: 'unauthorized' | 'unavailable' }>
  | Readonly<{ status: 'conflict'; reason: 'commit-id-reuse' | 'receipt-integrity'; commitId: string }>
  | Readonly<{ status: 'resnapshot'; reason: string }>
  | Readonly<{ status: 'rejected'; reason: string }>;

type Row = Readonly<Record<string, unknown>>;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function rollback(database: DeltaDatabase) {
  if (database.isTransaction) database.exec('ROLLBACK');
}

function streamFields(stream: DeltaStreamIdentity): readonly string[] {
  return [
    stream.streamId, stream.viewId, stream.lineageId, stream.namespaceId,
    stream.workspaceId, stream.accessEpoch, stream.protocolVersion, stream.codec
  ];
}

function validStream(stream: DeltaStreamIdentity): boolean {
  return !!stream && streamFields(stream).every(isNonEmptyString) &&
    stream.protocolVersion === DELTA_PROTOCOL_VERSION && stream.codec === DELTA_CODEC;
}

function streamFromRow(row: Row): DeltaStreamIdentity {
  return {
    streamId: String(row.stream_id),
    viewId: String(row.view_id),
    lineageId: String(row.lineage_id),
    namespaceId: String(row.namespace_id),
    workspaceId: String(row.workspace_id),
    accessEpoch: String(row.access_epoch),
    protocolVersion: String(row.protocol_version),
    codec: String(row.codec)
  };
}

export function createDeltaStore(database: DeltaDatabase) {
  let closed = false;

  database.exec(`
    CREATE TABLE IF NOT EXISTS delta_stream (
      slot INTEGER PRIMARY KEY CHECK (slot = 1),
      stream_id TEXT NOT NULL CHECK (length(stream_id) > 0),
      view_id TEXT NOT NULL CHECK (length(view_id) > 0),
      lineage_id TEXT NOT NULL CHECK (length(lineage_id) > 0),
      namespace_id TEXT NOT NULL CHECK (length(namespace_id) > 0),
      workspace_id TEXT NOT NULL CHECK (length(workspace_id) > 0),
      access_epoch TEXT NOT NULL CHECK (length(access_epoch) > 0),
      protocol_version TEXT NOT NULL CHECK (protocol_version = '1.0.0-rc.2'),
      codec TEXT NOT NULL CHECK (codec = 'c08-json-tuple/v1'),
      revision INTEGER NOT NULL CHECK (revision >= 0),
      generated_at TEXT NOT NULL CHECK (length(generated_at) > 0),
      snapshot_json TEXT NOT NULL CHECK (json_valid(snapshot_json)),
      stream_generation INTEGER NOT NULL CHECK (stream_generation >= 1)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS delta_seen_epoch (
      access_epoch TEXT PRIMARY KEY CHECK (length(access_epoch) > 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS delta_receipt (
      receipt_id TEXT PRIMARY KEY CHECK (length(receipt_id) > 0),
      stream_id TEXT NOT NULL,
      view_id TEXT NOT NULL,
      lineage_id TEXT NOT NULL,
      namespace_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      access_epoch TEXT NOT NULL,
      protocol_version TEXT NOT NULL,
      codec TEXT NOT NULL,
      commit_id TEXT NOT NULL CHECK (length(commit_id) > 0),
      digest TEXT NOT NULL CHECK (length(digest) > 0),
      base_revision INTEGER NOT NULL CHECK (base_revision >= 0),
      revision INTEGER NOT NULL CHECK (revision >= 0),
      receipt_json TEXT NOT NULL CHECK (json_valid(receipt_json)),
      UNIQUE (stream_id, view_id, lineage_id, namespace_id, workspace_id, access_epoch, protocol_version, codec, commit_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS delta_grant (
      subject TEXT PRIMARY KEY CHECK (length(subject) > 0),
      generation INTEGER NOT NULL CHECK (generation >= 1),
      active INTEGER NOT NULL CHECK (active IN (0, 1))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS delta_handle (
      handle_id TEXT PRIMARY KEY CHECK (length(handle_id) > 0),
      subject TEXT NOT NULL CHECK (length(subject) > 0),
      auth_generation INTEGER NOT NULL CHECK (auth_generation >= 1),
      stream_generation INTEGER NOT NULL CHECK (stream_generation >= 1),
      revoked INTEGER NOT NULL CHECK (revoked IN (0, 1))
    ) STRICT;
  `);

  const selectStream = database.prepare('SELECT * FROM delta_stream WHERE slot = 1');
  const selectSeenEpoch = database.prepare('SELECT 1 AS present FROM delta_seen_epoch WHERE access_epoch = ?');
  const insertSeenEpoch = database.prepare('INSERT INTO delta_seen_epoch(access_epoch) VALUES (?)');
  const insertStream = database.prepare(
    'INSERT INTO delta_stream(slot, stream_id, view_id, lineage_id, namespace_id, workspace_id, access_epoch, ' +
    'protocol_version, codec, revision, generated_at, snapshot_json, stream_generation) ' +
    "VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)"
  );
  const replaceStream = database.prepare(
    'UPDATE delta_stream SET stream_id = ?, view_id = ?, lineage_id = ?, namespace_id = ?, workspace_id = ?, ' +
    'access_epoch = ?, protocol_version = ?, codec = ?, revision = ?, generated_at = ?, snapshot_json = ?, ' +
    'stream_generation = stream_generation + 1 WHERE slot = 1 AND stream_generation = ?'
  );
  const updateStreamSnapshot = database.prepare(
    'UPDATE delta_stream SET revision = ?, snapshot_json = ? WHERE slot = 1 AND stream_generation = ? AND revision = ?'
  );
  const selectReceipts = database.prepare(
    'SELECT receipt_json FROM delta_receipt WHERE stream_id = ? AND view_id = ? AND lineage_id = ? AND ' +
    'namespace_id = ? AND workspace_id = ? AND access_epoch = ? AND protocol_version = ? AND codec = ? ORDER BY rowid'
  );
  const insertReceipt = database.prepare(
    'INSERT INTO delta_receipt(receipt_id, stream_id, view_id, lineage_id, namespace_id, workspace_id, access_epoch, ' +
    'protocol_version, codec, commit_id, digest, base_revision, revision, receipt_json) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const selectGrant = database.prepare('SELECT generation, active FROM delta_grant WHERE subject = ?');
  const insertGrant = database.prepare('INSERT INTO delta_grant(subject, generation, active) VALUES (?, 1, 1)');
  const updateGrant = database.prepare(
    'UPDATE delta_grant SET generation = ?, active = ? WHERE subject = ?'
  );
  const insertHandle = database.prepare(
    'INSERT INTO delta_handle(handle_id, subject, auth_generation, stream_generation, revoked) VALUES (?, ?, ?, ?, 0)'
  );
  const selectHandle = database.prepare(
    'SELECT subject, auth_generation, stream_generation, revoked FROM delta_handle WHERE handle_id = ?'
  );
  const revokeHandles = database.prepare('UPDATE delta_handle SET revoked = 1 WHERE subject = ?');
  const revokeAllHandles = database.prepare('UPDATE delta_handle SET revoked = 1');

  function receiptsFor(stream: DeltaStreamIdentity): DeltaReceipt[] {
    const rows = selectReceipts.all(
      stream.streamId, stream.viewId, stream.lineageId, stream.namespaceId,
      stream.workspaceId, stream.accessEpoch, stream.protocolVersion, stream.codec
    ) as Row[];
    return rows.map(row => JSON.parse(String(row.receipt_json)) as DeltaReceipt);
  }

  function verifyHandle(handle: DeltaHandle): Row | undefined {
    if (closed || !handle || typeof handle !== 'object') return undefined;
    if (!isNonEmptyString(handle.handleId) || !isNonEmptyString(handle.subject) ||
        !Number.isSafeInteger(handle.authGeneration) || !Number.isSafeInteger(handle.streamGeneration)) return undefined;
    const row = selectHandle.get(handle.handleId) as Row | undefined;
    if (!row || Number(row.revoked) !== 0 || row.subject !== handle.subject ||
        Number(row.auth_generation) !== handle.authGeneration ||
        Number(row.stream_generation) !== handle.streamGeneration) return undefined;
    const grant = selectGrant.get(handle.subject) as Row | undefined;
    if (!grant || Number(grant.active) !== 1 || Number(grant.generation) !== Number(row.auth_generation)) return undefined;
    const stream = selectStream.get() as Row | undefined;
    if (!stream || Number(stream.stream_generation) !== Number(row.stream_generation)) return undefined;
    if (String(stream.stream_id) !== handle.streamId || String(stream.access_epoch) !== handle.accessEpoch) return undefined;
    return stream;
  }

  function loadState(streamRow: Row): DeltaStoreState {
    const stream = streamFromRow(streamRow);
    const snapshot = JSON.parse(String(streamRow.snapshot_json)) as CanonicalSnapshot;
    return {
      stream,
      snapshot,
      revision: Number(streamRow.revision),
      baselineGeneratedAt: String(streamRow.generated_at),
      receipts: receiptsFor(stream)
    };
  }

  return {
    initialize(stream: DeltaStreamIdentity, wire: string | Uint8Array): DeltaInitializeResult {
      if (closed) return { status: 'unavailable' };
      if (!validStream(stream)) return { status: 'invalid', reason: 'invalid-stream' };
      database.exec('BEGIN IMMEDIATE');
      try {
        if (selectStream.get()) { database.exec('ROLLBACK'); return { status: 'already-initialized' }; }
        if (selectSeenEpoch.get(stream.accessEpoch)) { database.exec('ROLLBACK'); return { status: 'epoch-reused' }; }
        const decoded = decodeAuthorizedSnapshot(wire, stream);
        if (!decoded.ok) { database.exec('ROLLBACK'); return { status: 'invalid', reason: decoded.failure }; }
        const snapshot = decoded.value;
        insertStream.run(
          stream.streamId, stream.viewId, stream.lineageId, stream.namespaceId,
          stream.workspaceId, stream.accessEpoch, stream.protocolVersion, stream.codec,
          snapshot.revision, snapshot.generatedAt, JSON.stringify(snapshot)
        );
        insertSeenEpoch.run(stream.accessEpoch);
        database.exec('COMMIT');
        return { status: 'ok', revision: snapshot.revision, baselineGeneratedAt: snapshot.generatedAt };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    reset(stream: DeltaStreamIdentity, wire: string | Uint8Array): DeltaResetResult {
      if (closed) return { status: 'unavailable' };
      if (!validStream(stream)) return { status: 'invalid', reason: 'invalid-stream' };
      database.exec('BEGIN IMMEDIATE');
      try {
        const current = selectStream.get() as Row | undefined;
        if (!current) { database.exec('ROLLBACK'); return { status: 'unavailable' }; }
        if (stream.accessEpoch === String(current.access_epoch) || selectSeenEpoch.get(stream.accessEpoch)) {
          database.exec('ROLLBACK');
          return { status: 'epoch-reused' };
        }
        const decoded = decodeAuthorizedSnapshot(wire, stream);
        if (!decoded.ok) { database.exec('ROLLBACK'); return { status: 'invalid', reason: decoded.failure }; }
        const snapshot = decoded.value;
        const changed = replaceStream.run(
          stream.streamId, stream.viewId, stream.lineageId, stream.namespaceId,
          stream.workspaceId, stream.accessEpoch, stream.protocolVersion, stream.codec,
          snapshot.revision, snapshot.generatedAt, JSON.stringify(snapshot), Number(current.stream_generation)
        );
        if (Number(changed.changes) !== 1) {
          rollback(database);
          return { status: 'invalid', reason: 'stream-generation-changed' };
        }
        insertSeenEpoch.run(stream.accessEpoch);
        revokeAllHandles.run();
        database.exec('COMMIT');
        return { status: 'ok', revision: snapshot.revision, baselineGeneratedAt: snapshot.generatedAt };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    grant(subject: string): DeltaGrantResult {
      if (closed) return { status: 'invalid' };
      if (!isNonEmptyString(subject)) return { status: 'invalid' };
      database.exec('BEGIN IMMEDIATE');
      try {
        const existing = selectGrant.get(subject) as Row | undefined;
        const generation = existing ? Number(existing.generation) + 1 : 1;
        if (existing) updateGrant.run(generation, 1, subject);
        else insertGrant.run(subject);
        revokeHandles.run(subject);
        database.exec('COMMIT');
        return { status: 'ok', generation };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    revoke(subject: string): DeltaRevokeResult {
      if (closed) return { status: 'ok' };
      if (!isNonEmptyString(subject)) return { status: 'ok' };
      database.exec('BEGIN IMMEDIATE');
      try {
        const existing = selectGrant.get(subject) as Row | undefined;
        if (existing) updateGrant.run(Number(existing.generation) + 1, 0, subject);
        revokeHandles.run(subject);
        database.exec('COMMIT');
        return { status: 'ok' };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    openHandle(subject: string): DeltaOpenHandleResult {
      if (closed) return { status: 'unavailable' };
      if (!isNonEmptyString(subject)) return { status: 'unavailable' };
      database.exec('BEGIN IMMEDIATE');
      try {
        const grant = selectGrant.get(subject) as Row | undefined;
        const stream = selectStream.get() as Row | undefined;
        if (!grant || Number(grant.active) !== 1 || !stream) {
          database.exec('ROLLBACK');
          return { status: 'unavailable' };
        }
        const handle: DeltaHandle = {
          handleId: globalThis.crypto.randomUUID(),
          subject,
          authGeneration: Number(grant.generation),
          streamGeneration: Number(stream.stream_generation),
          streamId: String(stream.stream_id),
          accessEpoch: String(stream.access_epoch)
        };
        insertHandle.run(handle.handleId, handle.subject, handle.authGeneration, handle.streamGeneration);
        database.exec('COMMIT');
        return { status: 'ok', handle };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    apply(handle: DeltaHandle, wire: string | Uint8Array): DeltaApplyResult {
      if (closed) return { status: 'unavailable' };
      database.exec('BEGIN IMMEDIATE');
      try {
        // Authorization/fence is verified before the wire is decoded, before
        // any receipt is consulted and before any state is read for output.
        const streamRow = verifyHandle(handle);
        if (!streamRow) { database.exec('ROLLBACK'); return { status: 'unauthorized' }; }
        const state = loadState(streamRow);
        const decision = decideDeltaSubmission({
          stream: state.stream,
          current: state.snapshot,
          receipts: state.receipts,
          wire,
          authorize: () => true
        });
        if (decision.status === 'accepted') {
          const next = decision.snapshot;
          const changed = updateStreamSnapshot.run(
            next.revision, JSON.stringify(next), Number(streamRow.stream_generation), state.revision
          );
          if (Number(changed.changes) !== 1) {
            rollback(database);
            return { status: 'rejected', reason: 'stream-generation-changed' };
          }
          const receipt = decision.receipt;
          insertReceipt.run(
            receipt.receiptId, receipt.streamId, receipt.viewId, receipt.lineageId, receipt.namespaceId,
            receipt.workspaceId, receipt.accessEpoch, receipt.protocolVersion, receipt.codec,
            receipt.commitId, receipt.digest, receipt.baseRevision, receipt.revision, JSON.stringify(receipt)
          );
          database.exec('COMMIT');
          return {
            status: 'applied',
            receipt,
            currentRevision: next.revision,
            baselineGeneratedAt: next.generatedAt
          };
        }
        database.exec('ROLLBACK');
        if (decision.status === 'replayed') {
          return {
            status: 'replayed',
            receipt: decision.receipt,
            currentRevision: state.revision,
            baselineGeneratedAt: state.snapshot.generatedAt
          };
        }
        return decision;
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    read(handle: DeltaHandle): DeltaReadResult {
      if (closed) return { status: 'unavailable' };
      database.exec('BEGIN');
      try {
        const streamRow = verifyHandle(handle);
        if (!streamRow) { database.exec('ROLLBACK'); return { status: 'unauthorized' }; }
        const state = loadState(streamRow);
        database.exec('COMMIT');
        return { status: 'ok', ...state };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    // Narrow read-only authorization state used by the ViewClient assembly
    // to distinguish a revoked/missing subject grant from a genuinely
    // unavailable Delta stream (e.g. before initialize). It exposes no
    // handle, SQL row or snapshot bytes and never grants access by itself.
    authorizationState(subject: string): DeltaAuthorizationState {
      if (closed) return { status: 'unavailable' };
      if (!isNonEmptyString(subject)) return { status: 'inactive' };
      try {
        const stream = selectStream.get() as Row | undefined;
        if (!stream) return { status: 'no-stream' };
        const grant = selectGrant.get(subject) as Row | undefined;
        if (!grant || Number(grant.active) !== 1) return { status: 'inactive' };
        return { status: 'active', generation: Number(grant.generation) };
      } catch {
        return { status: 'unavailable' };
      }
    },

    close() {
      if (closed) return;
      closed = true;
      database.close();
    }
  };
}

export type DeltaStore = ReturnType<typeof createDeltaStore>;
