import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../../reference/S1-RC02-05/schemas/protocol.json' with { type: 'json' };
import extensionRegistry from '../../../reference/S1-RC02-05/registry/extension-registry.json' with { type: 'json' };

// ---------------------------------------------------------------------------
// rc.2 / C08 / P01 Delta contract (shared by Context, ViewClient and the
// trusted SQLite owner). This module is pure TypeScript: no host, driver,
// network, clock or ambient authorization is read here. The caller supplies
// trusted stream identity, current state and the authorization check; scope
// and authorization are never taken from the candidate wire.
// ---------------------------------------------------------------------------

export const DELTA_COLLECTIONS = [
  'entities', 'relations', 'bindings', 'evidence', 'assertions',
  'resolutions', 'events', 'capabilities', 'coverage'
] as const;

export type DeltaCollection = typeof DELTA_COLLECTIONS[number];

export const DELTA_PROTOCOL_VERSION = '1.0.0-rc.2' as const;
export const DELTA_CODEC = 'c08-json-tuple/v1' as const;
export const DELTA_DIGEST_SCHEME = 'worknerve.delta.submission/v1' as const;
export const DELTA_RECEIPT_SCHEME = 'worknerve.delta.receipt/v1' as const;

const COLLECTION_ARITY: Readonly<Record<DeltaCollection, number>> = {
  entities: 3,
  relations: 1,
  bindings: 1,
  evidence: 1,
  assertions: 1,
  events: 1,
  resolutions: 4,
  capabilities: 1,
  coverage: 2
};

const COLLECTION_DEFINITION: Readonly<Record<DeltaCollection, string>> = {
  entities: 'Entity',
  relations: 'Relation',
  bindings: 'IdentityBinding',
  evidence: 'Evidence',
  assertions: 'Assertion',
  resolutions: 'Resolution',
  events: 'Event',
  capabilities: 'Capability',
  coverage: 'Coverage'
};

const REMOVAL_REASONS = new Set(['retire', 'retract', 'evict']);

function createDeltaAjv(): Ajv2020 {
  // The same frozen rc.2 schema/registry assets are validated by Ajv without
  // relaxation, coercion or field removal. This entry is Node-only.
  const instance = new Ajv2020({ strict: true, strictTypes: false, ownProperties: true });
  // The frozen schema uses only date and date-time formats. Register exact
  // calendar/precision-aware validators instead of ajv-formats' looser regex
  // checks (for example year 0000 or leap-second 60 must fail like Python's
  // fromisoformat used by the public validate.py reference).
  instance.addFormat('date', (value: string) => isValidProtocolDate(value));
  instance.addFormat('date-time', (value: string) => parseExactInstant(value) !== undefined);
  return instance;
}

type CompiledDeltaValidator = ReturnType<Ajv2020['compile']>;

let cachedAjv: Ajv2020 | undefined;
let cachedDefinitions: Record<string, unknown> | undefined;
let definitionValidators: Map<string, CompiledDeltaValidator> | undefined;
let fragmentValidators: WeakMap<object, CompiledDeltaValidator> | undefined;

function getAjv(): Ajv2020 {
  if (!cachedAjv) cachedAjv = createDeltaAjv();
  return cachedAjv;
}

function getDefinitions(): Record<string, unknown> {
  if (!cachedDefinitions) {
    cachedDefinitions = (schema as { $defs: Record<string, unknown> }).$defs;
  }
  return cachedDefinitions;
}

function hasProtocolDefinition(name: string): boolean {
  return Object.hasOwn(getDefinitions(), name);
}

function protocolDefinition(name: string): unknown {
  if (!hasProtocolDefinition(name)) throw new Error('Unknown rc.2 definition: ' + name);
  return getDefinitions()[name];
}

function validateProtocolDefinition(name: string, value: unknown): boolean {
  if (!hasProtocolDefinition(name)) return false;
  if (!definitionValidators) definitionValidators = new Map();
  let validator = definitionValidators.get(name);
  if (!validator) {
    validator = getAjv().compile({
      $schema: (schema as { $schema: string }).$schema,
      $defs: getDefinitions(),
      $ref: '#/$defs/' + name
    });
    definitionValidators.set(name, validator);
  }
  return validator(value) === true;
}

function validateProtocolFragment(fragment: unknown, value: unknown): boolean {
  if (!fragment || typeof fragment !== 'object' || Array.isArray(fragment)) return false;
  if (!fragmentValidators) fragmentValidators = new WeakMap();
  let validator = fragmentValidators.get(fragment);
  if (!validator) {
    try {
      validator = getAjv().compile({
        $schema: (schema as { $schema: string }).$schema,
        $defs: getDefinitions(),
        ...(fragment as Record<string, unknown>)
      });
    } catch {
      return false;
    }
    fragmentValidators.set(fragment as object, validator);
  }
  return validator(value) === true;
}

export type JsonPrimitive = null | boolean | number | string;
export type JsonValue = JsonPrimitive | readonly JsonValue[] | { readonly [key: string]: JsonValue };
export type JsonRecord = { readonly [key: string]: JsonValue };

export type DeltaMutation = Readonly<{
  op: 'put' | 'remove';
  collection: DeltaCollection;
  key: string;
  reason: 'upsert' | 'retire' | 'retract' | 'evict' | 'correct' | 'backfill' | 'invalidate';
  value?: JsonValue;
}>;

export type DeltaEnvelope = Readonly<{
  protocolVersion: typeof DELTA_PROTOCOL_VERSION;
  namespaceId: string;
  workspaceId: string;
  accessEpoch: string;
  baseRevision: number;
  revision: number;
  commitId: string;
  cause: 'business' | 'backfill' | 'knowledge' | 'operational' | 'scope' | 'migration';
  mutations: readonly DeltaMutation[];
}>;

export type DeltaSnapshotRecord = { readonly [key: string]: unknown };

export type CanonicalSnapshot = Readonly<{
  protocolVersion: typeof DELTA_PROTOCOL_VERSION;
  namespaceId: string;
  workspaceId: string;
  accessEpoch: string;
  revision: number;
  generatedAt: string;
  coverage: readonly unknown[];
  entities: readonly unknown[];
  relations: readonly unknown[];
  bindings: readonly unknown[];
  evidence: readonly unknown[];
  assertions: readonly unknown[];
  resolutions: readonly unknown[];
  events: readonly unknown[];
  capabilities: readonly unknown[];
}>;

// Trusted internal logic-stream identity. viewId/lineageId/streamId and codec
// are NOT rc.2 wire fields; they are supplied by the trusted caller/owner.
export type DeltaStreamIdentity = Readonly<{
  streamId: string;
  viewId: string;
  lineageId: string;
  namespaceId: string;
  workspaceId: string;
  accessEpoch: string;
  protocolVersion: string;
  codec: string;
}>;

export type DeltaReceipt = Readonly<{
  receiptId: string;
  streamId: string;
  viewId: string;
  lineageId: string;
  namespaceId: string;
  workspaceId: string;
  accessEpoch: string;
  protocolVersion: string;
  codec: string;
  commitId: string;
  digest: string;
  baseRevision: number;
  revision: number;
}>;

export type DeltaDecodeFailure =
  | 'invalid-encoding'
  | 'invalid-unicode'
  | 'duplicate-property'
  | 'invalid-number'
  | 'invalid-json'
  | 'invalid-schema'
  | 'invalid-record'
  | 'invalid-key'
  | 'key-record-mismatch'
  | 'invalid-revision'
  | 'invalid-mutation';

export type DeltaDecodeResult =
  | Readonly<{ ok: true; value: DeltaEnvelope; digest: string; bytes: Uint8Array }>
  | Readonly<{ ok: false; failure: DeltaDecodeFailure }>;

export type DeltaSnapshotDecodeResult =
  | Readonly<{ ok: true; value: CanonicalSnapshot; bytes: Uint8Array }>
  | Readonly<{ ok: false; failure: DeltaDecodeFailure | 'scope-mismatch' | 'invalid-snapshot' }>;

export type KeyDecodeFailure = 'unknown-collection' | 'invalid-key' | 'wrong-arity' | 'non-canonical' | 'invalid-unicode';
export type KeyDecodeResult =
  | Readonly<{ ok: true; collection: DeltaCollection; parts: readonly string[] }>
  | Readonly<{ ok: false; reason: KeyDecodeFailure }>;

export type StageFailureReason =
  | 'scope-mismatch'
  | 'base-mismatch'
  | 'revision-invalid'
  | 'duplicate-mutation-key'
  | 'key-record-mismatch'
  | 'missing-remove-target'
  | 'remove-reason'
  | 'event-arrival'
  | 'invalid-mutation'
  | 'invalid-result';
export type StageDeltaResult =
  | Readonly<{ ok: true; snapshot: CanonicalSnapshot }>
  | Readonly<{ ok: false; reason: StageFailureReason; detail?: string }>;

export type DeltaRejectReason =
  | 'invalid-encoding'
  | 'invalid-unicode'
  | 'duplicate-property'
  | 'invalid-number'
  | 'invalid-json'
  | 'invalid-schema'
  | 'invalid-record'
  | 'invalid-mutation'
  | 'invalid-revision'
  | 'key-record-mismatch'
  | 'duplicate-mutation-key'
  | 'missing-remove-target'
  | 'remove-reason'
  | 'event-arrival'
  | 'invalid-result';

export type DeltaResnapshotReason =
  | 'base-mismatch'
  | 'epoch-mismatch'
  | 'stream-mismatch'
  | 'protocol-mismatch'
  | 'codec-mismatch';

export type DeltaDecision =
  | Readonly<{ status: 'unauthorized' }>
  | Readonly<{ status: 'rejected'; reason: DeltaRejectReason }>
  | Readonly<{ status: 'resnapshot'; reason: DeltaResnapshotReason }>
  | Readonly<{ status: 'conflict'; reason: 'commit-id-reuse' | 'receipt-integrity'; commitId: string }>
  | Readonly<{ status: 'replayed'; receipt: DeltaReceipt }>
  | Readonly<{ status: 'accepted'; receipt: DeltaReceipt; snapshot: CanonicalSnapshot; delta: DeltaEnvelope }>;

export type DeltaDecisionInput = Readonly<{
  stream: DeltaStreamIdentity;
  current: CanonicalSnapshot;
  receipts: readonly DeltaReceipt[];
  wire: string | Uint8Array;
  // Trusted current authorization/fence check. It is called before the wire
  // is interpreted or any receipt/state is consulted. A throw fails closed.
  authorize: () => boolean;
}>;

// ---------------------------------------------------------------------------
// Unicode scalar validation and UTF-8 helpers
// ---------------------------------------------------------------------------

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function isScalarString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !hasUnpairedSurrogate(value);
}

function encodeUtf8(value: string): Uint8Array {
  if (hasUnpairedSurrogate(value)) throw new TypeError('Unpaired surrogate is not valid Unicode scalar text');
  return new TextEncoder().encode(value);
}

function concatBytes(prefix: string, bytes: Uint8Array): Uint8Array {
  const head = encodeUtf8(prefix);
  const joined = new Uint8Array(head.length + bytes.length);
  joined.set(head, 0);
  joined.set(bytes, head.length);
  return joined;
}

// ---------------------------------------------------------------------------
// Self-contained SHA-256 (FIPS 180-4) so shared contracts have no host import.
// ---------------------------------------------------------------------------

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

function rotr(value: number, shift: number): number {
  return (value >>> shift) | (value << (32 - shift));
}

function sha256Hex(bytes: Uint8Array): string {
  const length = bytes.length;
  const paddedLength = Math.ceil((length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes, 0);
  padded[length] = 0x80;
  const view = new DataView(padded.buffer);
  const bitLength = BigInt(length) * 8n;
  view.setUint32(paddedLength - 8, Number((bitLength >> 32n) & 0xffffffffn), false);
  view.setUint32(paddedLength - 4, Number(bitLength & 0xffffffffn), false);

  const hash = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ]);
  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) w[index] = view.getUint32(offset + index * 4, false);
    for (let index = 16; index < 64; index += 1) {
      const s0 = rotr(w[index - 15], 7) ^ rotr(w[index - 15], 18) ^ (w[index - 15] >>> 3);
      const s1 = rotr(w[index - 2], 17) ^ rotr(w[index - 2], 19) ^ (w[index - 2] >>> 10);
      w[index] = (w[index - 16] + s0 + w[index - 7] + s1) >>> 0;
    }
    let a = hash[0];
    let b = hash[1];
    let c = hash[2];
    let d = hash[3];
    let e = hash[4];
    let f = hash[5];
    let g = hash[6];
    let h = hash[7];
    for (let index = 0; index < 64; index += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[index] + w[index]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }
  return [...hash].map(word => word.toString(16).padStart(8, '0')).join('');
}

// ---------------------------------------------------------------------------
// Strict JSON parser: rejects duplicate properties, lone surrogates and
// unsafe/rounded numeric tokens; keeps exact UTF-8 bytes for digests.
// ---------------------------------------------------------------------------

class StrictJsonError extends Error {
  readonly code: 'invalid-unicode' | 'duplicate-property' | 'invalid-number' | 'invalid-json';
  constructor(code: StrictJsonError['code']) {
    super(code);
    this.code = code;
  }
}

// True when the mathematical value of a JSON number token is an integer.
function exactIntegerToken(token: string): boolean {
  const [mantissa, exponent = '0'] = token.split(/[eE]/);
  const [whole, fraction = ''] = mantissa.replace(/^-/, '').split('.');
  const digits = whole + fraction;
  let last = digits.length;
  while (last && digits[last - 1] === '0') last -= 1;
  if (!last) return true;
  return Number(exponent) >= fraction.length - (digits.length - last);
}

class StrictJsonParser {
  private index = 0;
  private readonly text: string;

  constructor(text: string) {
    if (hasUnpairedSurrogate(text)) throw new StrictJsonError('invalid-unicode');
    this.text = text;
  }

  parse(): unknown {
    this.skipWhitespace();
    const value = this.parseValue(0);
    this.skipWhitespace();
    if (this.index !== this.text.length) throw new StrictJsonError('invalid-json');
    return value;
  }

  private skipWhitespace() {
    while (this.index < this.text.length) {
      const code = this.text.charCodeAt(this.index);
      if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) this.index += 1;
      else break;
    }
  }

  private parseValue(depth: number): unknown {
    if (depth > 128) throw new StrictJsonError('invalid-json');
    if (this.index >= this.text.length) throw new StrictJsonError('invalid-json');
    const char = this.text[this.index];
    if (char === '{') return this.parseObject(depth);
    if (char === '[') return this.parseArray(depth);
    if (char === '"') return this.parseString();
    if (char === '-' || (char >= '0' && char <= '9')) return this.parseNumber();
    if (this.text.startsWith('true', this.index)) { this.index += 4; return true; }
    if (this.text.startsWith('false', this.index)) { this.index += 5; return false; }
    if (this.text.startsWith('null', this.index)) { this.index += 4; return null; }
    throw new StrictJsonError('invalid-json');
  }

  private parseObject(depth: number): Record<string, unknown> {
    this.index += 1;
    const object: Record<string, unknown> = {};
    const seen = new Set<string>();
    this.skipWhitespace();
    if (this.text[this.index] === '}') { this.index += 1; return object; }
    for (;;) {
      this.skipWhitespace();
      if (this.text[this.index] !== '"') throw new StrictJsonError('invalid-json');
      const key = this.parseString();
      if (seen.has(key)) throw new StrictJsonError('duplicate-property');
      seen.add(key);
      this.skipWhitespace();
      if (this.text[this.index] !== ':') throw new StrictJsonError('invalid-json');
      this.index += 1;
      this.skipWhitespace();
      const value = this.parseValue(depth + 1);
      Object.defineProperty(object, key, { value, writable: true, enumerable: true, configurable: true });
      this.skipWhitespace();
      const next = this.text[this.index];
      if (next === ',') { this.index += 1; continue; }
      if (next === '}') { this.index += 1; return object; }
      throw new StrictJsonError('invalid-json');
    }
  }

  private parseArray(depth: number): unknown[] {
    this.index += 1;
    const array: unknown[] = [];
    this.skipWhitespace();
    if (this.text[this.index] === ']') { this.index += 1; return array; }
    for (;;) {
      this.skipWhitespace();
      array.push(this.parseValue(depth + 1));
      this.skipWhitespace();
      const next = this.text[this.index];
      if (next === ',') { this.index += 1; continue; }
      if (next === ']') { this.index += 1; return array; }
      throw new StrictJsonError('invalid-json');
    }
  }

  private parseString(): string {
    this.index += 1;
    let result = '';
    for (;;) {
      if (this.index >= this.text.length) throw new StrictJsonError('invalid-json');
      const code = this.text.charCodeAt(this.index);
      if (code === 0x22) { this.index += 1; return result; }
      if (code < 0x20) throw new StrictJsonError('invalid-json');
      if (code === 0x5c) {
        this.index += 1;
        if (this.index >= this.text.length) throw new StrictJsonError('invalid-json');
        const escaped = this.text[this.index];
        this.index += 1;
        if (escaped === '"' || escaped === '\\' || escaped === '/') { result += escaped; continue; }
        if (escaped === 'b') { result += '\b'; continue; }
        if (escaped === 'f') { result += '\f'; continue; }
        if (escaped === 'n') { result += '\n'; continue; }
        if (escaped === 'r') { result += '\r'; continue; }
        if (escaped === 't') { result += '\t'; continue; }
        if (escaped === 'u') {
          const hex = this.text.slice(this.index, this.index + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new StrictJsonError('invalid-json');
          this.index += 4;
          const unit = parseInt(hex, 16);
          if (unit >= 0xd800 && unit <= 0xdbff) {
            if (this.text[this.index] !== '\\' || this.text[this.index + 1] !== 'u') {
              throw new StrictJsonError('invalid-unicode');
            }
            const lowHex = this.text.slice(this.index + 2, this.index + 6);
            if (!/^[0-9a-fA-F]{4}$/.test(lowHex)) throw new StrictJsonError('invalid-json');
            const low = parseInt(lowHex, 16);
            if (!(low >= 0xdc00 && low <= 0xdfff)) throw new StrictJsonError('invalid-unicode');
            this.index += 6;
            result += String.fromCodePoint(0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00));
            continue;
          }
          if (unit >= 0xdc00 && unit <= 0xdfff) throw new StrictJsonError('invalid-unicode');
          result += String.fromCharCode(unit);
          continue;
        }
        throw new StrictJsonError('invalid-json');
      }
      if (code >= 0xd800 && code <= 0xdbff) {
        const low = this.text.charCodeAt(this.index + 1);
        if (!(low >= 0xdc00 && low <= 0xdfff)) throw new StrictJsonError('invalid-unicode');
        result += this.text.slice(this.index, this.index + 2);
        this.index += 2;
        continue;
      }
      if (code >= 0xdc00 && code <= 0xdfff) throw new StrictJsonError('invalid-unicode');
      result += this.text[this.index];
      this.index += 1;
    }
  }

  private parseNumber(): number {
    const start = this.index;
    const text = this.text;
    if (text[this.index] === '-') this.index += 1;
    if (this.index >= text.length) throw new StrictJsonError('invalid-json');
    if (text[this.index] === '0') {
      this.index += 1;
      if (text[this.index] >= '0' && text[this.index] <= '9') throw new StrictJsonError('invalid-json');
    } else if (text[this.index] >= '1' && text[this.index] <= '9') {
      while (text[this.index] >= '0' && text[this.index] <= '9') this.index += 1;
    } else {
      throw new StrictJsonError('invalid-json');
    }
    if (text[this.index] === '.') {
      this.index += 1;
      if (!(text[this.index] >= '0' && text[this.index] <= '9')) throw new StrictJsonError('invalid-json');
      while (text[this.index] >= '0' && text[this.index] <= '9') this.index += 1;
    }
    if (text[this.index] === 'e' || text[this.index] === 'E') {
      this.index += 1;
      if (text[this.index] === '+' || text[this.index] === '-') this.index += 1;
      if (!(text[this.index] >= '0' && text[this.index] <= '9')) throw new StrictJsonError('invalid-json');
      while (text[this.index] >= '0' && text[this.index] <= '9') this.index += 1;
    }
    const token = text.slice(start, this.index);
    const value = Number(token);
    if (!Number.isFinite(value)) throw new StrictJsonError('invalid-number');
    if (exactIntegerToken(token)) {
      if (!Number.isSafeInteger(value)) throw new StrictJsonError('invalid-number');
    } else if (Number.isInteger(value)) {
      // A non-integer token rounded to an integer (loss of precision/underflow).
      throw new StrictJsonError('invalid-number');
    }
    return value;
  }
}

type StrictJsonResult =
  | Readonly<{ ok: true; value: unknown }>
  | Readonly<{ ok: false; failure: 'invalid-unicode' | 'duplicate-property' | 'invalid-number' | 'invalid-json' }>;

export function parseStrictJson(text: string): StrictJsonResult {
  try {
    return { ok: true, value: new StrictJsonParser(text).parse() };
  } catch (error) {
    if (error instanceof StrictJsonError) return { ok: false, failure: error.code };
    throw error;
  }
}

function decodeWireText(wire: string | Uint8Array): { ok: true; text: string; bytes: Uint8Array } | { ok: false; failure: 'invalid-encoding' | 'invalid-unicode' } {
  if (typeof wire === 'string') {
    if (hasUnpairedSurrogate(wire)) return { ok: false, failure: 'invalid-unicode' };
    return { ok: true, text: wire, bytes: encodeUtf8(wire) };
  }
  if (!(wire instanceof Uint8Array)) return { ok: false, failure: 'invalid-encoding' };
  let text: string;
  try {
    // ignoreBOM: true keeps a leading EF BB BF as U+FEFF in the text instead
    // of silently stripping it, so bytes follow the same parser path (and
    // fail with invalid-json) as a string beginning with that character.
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(wire);
  } catch {
    return { ok: false, failure: 'invalid-encoding' };
  }
  if (hasUnpairedSurrogate(text)) return { ok: false, failure: 'invalid-unicode' };
  return { ok: true, text, bytes: new Uint8Array(wire) };
}

// ---------------------------------------------------------------------------
// Canonical logical keys: compact JSON string tuples owned by C08 §4.
// ---------------------------------------------------------------------------

function isDeltaCollection(value: unknown): value is DeltaCollection {
  return typeof value === 'string' && Object.hasOwn(COLLECTION_ARITY, value);
}

function quoteCanonical(value: string): string {
  let out = '"';
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit === 0x22) out += '\\"';
    else if (unit === 0x5c) out += '\\\\';
    else if (unit === 0x08) out += '\\b';
    else if (unit === 0x09) out += '\\t';
    else if (unit === 0x0a) out += '\\n';
    else if (unit === 0x0c) out += '\\f';
    else if (unit === 0x0d) out += '\\r';
    else if (unit < 0x20) out += '\\u' + unit.toString(16).padStart(4, '0');
    else out += value[index];
  }
  return out + '"';
}

function assertKeyParts(collection: DeltaCollection, parts: readonly string[]): readonly string[] {
  if (!Array.isArray(parts) || parts.length !== COLLECTION_ARITY[collection]) {
    throw new TypeError('Invalid logical key arity for ' + collection);
  }
  for (const part of parts) {
    if (!isScalarString(part)) throw new TypeError('Logical key parts must be non-empty Unicode scalar strings');
  }
  return parts;
}

export function encodeLogicalKey(collection: DeltaCollection, parts: readonly string[]): string {
  if (!isDeltaCollection(collection)) throw new TypeError('Unknown Delta collection');
  const checked = assertKeyParts(collection, parts);
  return '[' + checked.map(quoteCanonical).join(',') + ']';
}

function recordParts(collection: DeltaCollection, record: unknown): readonly string[] {
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new TypeError('Record must be an object');
  const value = record as Record<string, unknown>;
  if (collection === 'entities') {
    const ref = value.ref as Record<string, unknown> | undefined;
    if (!ref || typeof ref !== 'object' || Array.isArray(ref)) throw new TypeError('Entity ref missing');
    return [ref.namespaceId, ref.type, ref.id] as readonly string[];
  }
  if (collection === 'resolutions') {
    const subject = value.subject as Record<string, unknown> | undefined;
    if (!subject || typeof subject !== 'object' || Array.isArray(subject)) throw new TypeError('Resolution subject missing');
    return [subject.namespaceId, subject.type, subject.id, value.property] as readonly string[];
  }
  if (collection === 'capabilities') return [value.key] as readonly string[];
  if (collection === 'coverage') return [value.sourceInstanceId, value.scope] as readonly string[];
  return [value.id] as readonly string[];
}

export function logicalKeyOf(collection: DeltaCollection, record: unknown): string {
  if (!isDeltaCollection(collection)) throw new TypeError('Unknown Delta collection');
  return encodeLogicalKey(collection, recordParts(collection, record));
}

export function decodeLogicalKey(collection: DeltaCollection, key: string): KeyDecodeResult {
  if (!isDeltaCollection(collection)) return { ok: false, reason: 'unknown-collection' };
  if (typeof key !== 'string' || key.length === 0) return { ok: false, reason: 'invalid-key' };
  if (hasUnpairedSurrogate(key)) return { ok: false, reason: 'invalid-unicode' };
  const parsed = parseStrictJson(key);
  if (!parsed.ok) {
    return { ok: false, reason: parsed.failure === 'invalid-unicode' ? 'invalid-unicode' : 'invalid-key' };
  }
  if (!Array.isArray(parsed.value)) return { ok: false, reason: 'invalid-key' };
  if (parsed.value.length !== COLLECTION_ARITY[collection]) return { ok: false, reason: 'wrong-arity' };
  const parts: string[] = [];
  for (const part of parsed.value) {
    if (!isScalarString(part)) return { ok: false, reason: 'invalid-key' };
    parts.push(part);
  }
  // Only the exact compact tuple bytes are this codec. Whitespace, escaped
  // letters, numeric/null coercion and historical nested/raw keys are rejected.
  if (encodeLogicalKey(collection, parts) !== key) return { ok: false, reason: 'non-canonical' };
  return { ok: true, collection, parts: Object.freeze(parts) };
}

// ---------------------------------------------------------------------------
// Digest and deterministic receipt identity
// ---------------------------------------------------------------------------

export function deltaDigest(wire: string | Uint8Array): string {
  const bytes = typeof wire === 'string' ? encodeUtf8(wire) : wire;
  return 'sha256:' + sha256Hex(concatBytes(DELTA_DIGEST_SCHEME + '\n', bytes));
}

export function buildDeltaReceipt(stream: DeltaStreamIdentity, delta: DeltaEnvelope, digest: string): DeltaReceipt {
  const identity = JSON.stringify([
    stream.streamId, stream.viewId, stream.lineageId,
    stream.namespaceId, stream.workspaceId, stream.accessEpoch,
    stream.protocolVersion, stream.codec,
    delta.commitId, digest, delta.baseRevision, delta.revision
  ]);
  const receiptId = 'dr1:' + sha256Hex(concatBytes(DELTA_RECEIPT_SCHEME + '\n', encodeUtf8(identity)));
  return Object.freeze({
    receiptId,
    streamId: stream.streamId,
    viewId: stream.viewId,
    lineageId: stream.lineageId,
    namespaceId: stream.namespaceId,
    workspaceId: stream.workspaceId,
    accessEpoch: stream.accessEpoch,
    protocolVersion: stream.protocolVersion,
    codec: stream.codec,
    commitId: delta.commitId,
    digest,
    baseRevision: delta.baseRevision,
    revision: delta.revision
  });
}

// ---------------------------------------------------------------------------
// Wire decoding: Delta and authorized Snapshot reset
// ---------------------------------------------------------------------------

export function decodeDelta(wire: string | Uint8Array): DeltaDecodeResult {
  const decoded = decodeWireText(wire);
  if (!decoded.ok) return decoded;
  const parsed = parseStrictJson(decoded.text);
  if (!parsed.ok) return { ok: false, failure: parsed.failure };
  const value = parsed.value;
  if (!validateProtocolDefinition('Delta', value)) return { ok: false, failure: 'invalid-schema' };
  const delta = value as DeltaEnvelope;
  if (!Number.isSafeInteger(delta.baseRevision) || !Number.isSafeInteger(delta.revision) ||
      delta.baseRevision < 0 || delta.revision < 0) {
    return { ok: false, failure: 'invalid-revision' };
  }
  if (delta.revision <= delta.baseRevision) return { ok: false, failure: 'invalid-revision' };
  for (const mutation of delta.mutations) {
    const collection = mutation.collection;
    if (!isDeltaCollection(collection)) return { ok: false, failure: 'invalid-schema' };
    const keyResult = decodeLogicalKey(collection, mutation.key);
    if (!keyResult.ok) {
      return { ok: false, failure: keyResult.reason === 'invalid-unicode' ? 'invalid-unicode' : 'invalid-key' };
    }
    if (mutation.op === 'put') {
      if (!Object.hasOwn(mutation, 'value')) return { ok: false, failure: 'invalid-mutation' };
      if (!validateProtocolDefinition(COLLECTION_DEFINITION[collection], mutation.value)) {
        return { ok: false, failure: 'invalid-record' };
      }
      let valueKey: string;
      try {
        valueKey = logicalKeyOf(collection, mutation.value);
      } catch {
        return { ok: false, failure: 'invalid-record' };
      }
      if (valueKey !== mutation.key) return { ok: false, failure: 'key-record-mismatch' };
    } else if (mutation.op === 'remove') {
      if (Object.hasOwn(mutation, 'value')) return { ok: false, failure: 'invalid-mutation' };
      if (!REMOVAL_REASONS.has(mutation.reason)) return { ok: false, failure: 'invalid-mutation' };
    } else {
      return { ok: false, failure: 'invalid-mutation' };
    }
  }
  const digest = 'sha256:' + sha256Hex(concatBytes(DELTA_DIGEST_SCHEME + '\n', decoded.bytes));
  return { ok: true, value: delta, digest, bytes: decoded.bytes };
}

export type SnapshotExpectation = Readonly<{
  namespaceId: string;
  workspaceId: string;
  accessEpoch: string;
  protocolVersion?: string;
}>;

export function decodeAuthorizedSnapshot(
  wire: string | Uint8Array,
  expected: SnapshotExpectation
): DeltaSnapshotDecodeResult {
  const decoded = decodeWireText(wire);
  if (!decoded.ok) return { ok: false, failure: decoded.failure };
  const parsed = parseStrictJson(decoded.text);
  if (!parsed.ok) return { ok: false, failure: parsed.failure };
  const value = parsed.value;
  if (!validateProtocolDefinition('Snapshot', value)) return { ok: false, failure: 'invalid-schema' };
  const snapshot = value as CanonicalSnapshot;
  if (!Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0) {
    return { ok: false, failure: 'invalid-revision' };
  }
  if (!expected || !isScalarString(expected.namespaceId) || !isScalarString(expected.workspaceId) ||
      !isScalarString(expected.accessEpoch) ||
      snapshot.namespaceId !== expected.namespaceId || snapshot.workspaceId !== expected.workspaceId ||
      snapshot.accessEpoch !== expected.accessEpoch ||
      (expected.protocolVersion !== undefined && snapshot.protocolVersion !== expected.protocolVersion)) {
    return { ok: false, failure: 'scope-mismatch' };
  }
  const semantic = validateSnapshotSemantics(snapshot);
  if (!semantic.ok) return { ok: false, failure: 'invalid-snapshot' };
  return { ok: true, value: snapshot, bytes: decoded.bytes };
}

// ---------------------------------------------------------------------------
// Snapshot semantic invariants ported from the public rc.2 validate.py (not
// the sealed oracle) plus Delta-specific event arrival rules from C08/P01.
// ---------------------------------------------------------------------------

class SnapshotInvalid extends Error {}

function requireInvariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new SnapshotInvalid(message);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function jsonEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => jsonEqual(item, right[index]));
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return leftKeys.length === rightKeys.length && leftKeys.every(key =>
      Object.hasOwn(right, key) && jsonEqual(left[key], right[key]));
  }
  return false;
}

function walkObjects(value: unknown, visit: (object: Record<string, unknown>) => void) {
  if (Array.isArray(value)) {
    for (const item of value) walkObjects(item, visit);
  } else if (isPlainObject(value)) {
    visit(value);
    for (const key of Object.keys(value)) walkObjects(value[key], visit);
  }
}

// The extension registry is the audited public frozen asset (admitted by
// architecture-inputs.json with a pinned SHA-256), never a hand-copied table.
export const RC02_EXTENSION_REGISTRY = extensionRegistry as Readonly<Record<string, Readonly<{
  baseType: string;
  version: string;
  semanticDefinition?: string;
  properties: Readonly<Record<string, unknown>>;
  required: readonly string[];
}>>>;

type SchemaObject = Record<string, unknown>;

function entitySchema(): { properties: Record<string, SchemaObject>; oneOf: unknown[] } {
  return protocolDefinition('Entity') as { properties: Record<string, SchemaObject>; oneOf: unknown[] };
}

let cachedBuiltInEntityTypes: ReadonlySet<string> | undefined;

function getBuiltInEntityTypes(): ReadonlySet<string> {
  if (!cachedBuiltInEntityTypes) {
    cachedBuiltInEntityTypes = new Set(
      entitySchema().oneOf.flatMap(branch => {
        if (!isPlainObject(branch)) return [];
        const properties = branch.properties as Record<string, unknown> | undefined;
        const ref = properties?.ref as Record<string, unknown> | undefined;
        const allOf = ref?.allOf as unknown[] | undefined;
        const narrowed = allOf?.[1] as Record<string, unknown> | undefined;
        const narrowedProperties = narrowed?.properties as Record<string, unknown> | undefined;
        const type = narrowedProperties?.type as Record<string, unknown> | undefined;
        return typeof type?.const === 'string' ? [type.const] : [];
      })
    );
  }
  return cachedBuiltInEntityTypes;
}

const extensionSchemas = new Map<string, SchemaObject>();

function entityTypeSchema(entity: Record<string, unknown>): SchemaObject {
  const ref = entity.ref as Record<string, unknown>;
  const type = ref.type as string;
  const builtIn = getBuiltInEntityTypes();
  if (builtIn.has(type)) {
    requireInvariant(!Object.hasOwn(entity, 'baseType') && !Object.hasOwn(entity, 'extensionVersion'),
      'core entity cannot carry extension fields');
    return protocolDefinition(type) as SchemaObject;
  }
  requireInvariant(type.startsWith('enterprise.'), 'unregistered entity type');
  const entry = RC02_EXTENSION_REGISTRY[type];
  requireInvariant(entry && builtIn.has(entry.baseType), 'unregistered entity type');
  requireInvariant(entity.baseType === entry.baseType && entity.extensionVersion === entry.version,
    'extension version/base mismatch');
  const base = protocolDefinition(entry.baseType) as SchemaObject;
  const baseProperties = (base.properties ?? {}) as Record<string, unknown>;
  requireInvariant(Object.keys(baseProperties).every(key => !Object.hasOwn(entry.properties, key)),
    'extension shadows standard property');
  let merged = extensionSchemas.get(type);
  if (!merged) {
    merged = {
      ...base,
      properties: { ...baseProperties, ...entry.properties },
      required: [...((base.required as string[] | undefined) ?? []), ...entry.required]
    };
    extensionSchemas.set(type, merged);
  }
  return merged;
}

function entityRefKey(ref: Record<string, unknown>): string {
  requireInvariant(typeof ref.namespaceId === 'string' && typeof ref.type === 'string' && typeof ref.id === 'string',
    'malformed entity reference');
  try {
    return encodeLogicalKey('entities', [ref.namespaceId, ref.type, ref.id]);
  } catch {
    throw new SnapshotInvalid('malformed entity reference');
  }
}

function entityKeyOf(entity: Record<string, unknown>): string {
  const ref = entity.ref as Record<string, unknown>;
  requireInvariant(isPlainObject(ref), 'malformed entity reference');
  return entityRefKey(ref);
}

function uniqueValues(values: readonly string[], message: string) {
  requireInvariant(new Set(values).size === values.length, message);
}

function propertySchema(subjectRef: Record<string, unknown>, property: string, entities: Map<string, Record<string, unknown>>): SchemaObject {
  const entity = entities.get(entityRefKey(subjectRef));
  requireInvariant(entity, 'dangling reference');
  let schema = entityTypeSchema(entity);
  for (const part of property.split('.')) {
    if (typeof schema.$ref === 'string') {
      const name = schema.$ref.split('/').pop() as string;
      requireInvariant(hasProtocolDefinition(name), 'unregistered assertion property');
      schema = protocolDefinition(name) as SchemaObject;
    }
    const properties = (schema.properties ?? {}) as Record<string, SchemaObject>;
    requireInvariant(Object.hasOwn(properties, part), 'unregistered assertion property');
    schema = properties[part];
  }
  return schema;
}

function valueAt(data: unknown, property: string): { present: boolean; value: unknown } {
  let current: unknown = data;
  for (const part of property.split('.')) {
    if (!isPlainObject(current) || !Object.hasOwn(current, part)) return { present: false, value: undefined };
    current = current[part];
  }
  return { present: true, value: current };
}

type ExactInstant = Readonly<{ kind: 'instant'; seconds: bigint; fraction: string }>;
type TimeValue = Readonly<{ kind: 'date'; calendarRef: string; value: string }> | ExactInstant;

const DATE_VALUE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
// Strict RFC 3339 offset profile: only Z/z or ±HH:MM are accepted. ISO-only
// ±HH/±HHMM and second-level offsets are rejected, as are year 0000 and
// second 60 (aligned with the reference datetime parser's bounds).
const INSTANT_VALUE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})([Tt ])(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|z|[+-]\d{2}:\d{2})$/;

function validCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

function isValidProtocolDate(value: string): boolean {
  const match = DATE_VALUE_PATTERN.exec(value);
  return !!match && validCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

// Exact civil-date-to-days arithmetic (proleptic Gregorian, year >= 1).
function daysFromCivil(year: number, month: number, day: number): bigint {
  const adjustedYear = month <= 2 ? year - 1 : year;
  const era = Math.floor(adjustedYear / 400);
  const yearOfEra = adjustedYear - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return BigInt(era * 146097 + dayOfEra - 719468);
}

// Parses the strict RFC 3339 profile used by this entry (Z/z or ±HH:MM offsets,
// T/t/space separator, year 0001-9999, any 1+ fractional digits) without any
// floating-point or millisecond truncation. Fractional seconds are kept as
// exact arbitrary-precision decimal digits, so microseconds, nanoseconds and
// finer reversals are preserved. Trailing zeros are intentionally NOT trimmed:
// compareExactInstants pads equal-width strings, so keeping the raw digits is
// linear even for inputs such as "000...0002".
function parseExactInstant(value: string): Readonly<{ seconds: bigint; fraction: string }> | undefined {
  const match = INSTANT_VALUE_PATTERN.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[5]);
  const minute = Number(match[6]);
  const second = Number(match[7]);
  if (!validCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 59) return undefined;
  let offsetSeconds = 0;
  const zone = match[9];
  if (zone !== 'Z' && zone !== 'z') {
    const sign = zone[0] === '-' ? -1 : 1;
    const offsetHours = Number(zone.slice(1, 3));
    const offsetMinutes = Number(zone.slice(4, 6));
    if (offsetHours > 23 || offsetMinutes > 59) return undefined;
    offsetSeconds = sign * (offsetHours * 3600 + offsetMinutes * 60);
  }
  const fraction = match[8] ?? '';
  const seconds = daysFromCivil(year, month, day) * 86400n +
    BigInt(hour * 3600 + minute * 60 + second - offsetSeconds);
  return { seconds, fraction };
}

function compareExactInstants(left: ExactInstant, right: ExactInstant): number {
  if (left.seconds !== right.seconds) return left.seconds < right.seconds ? -1 : 1;
  const width = Math.max(left.fraction.length, right.fraction.length);
  const leftFraction = left.fraction.padEnd(width, '0');
  const rightFraction = right.fraction.padEnd(width, '0');
  return leftFraction < rightFraction ? -1 : leftFraction > rightFraction ? 1 : 0;
}

function timeValue(value: Record<string, unknown>): TimeValue {
  if (value.kind === 'date') {
    requireInvariant(typeof value.calendarRef === 'string' && typeof value.value === 'string' && value.value.length > 0,
      'malformed date time bound');
    requireInvariant(isValidProtocolDate(value.value), 'invalid date time bound');
    return { kind: 'date', calendarRef: value.calendarRef, value: value.value };
  }
  requireInvariant(value.kind === 'instant' && typeof value.value === 'string', 'incomparable temporal bounds');
  const parsed = parseExactInstant(value.value);
  requireInvariant(parsed !== undefined, 'malformed instant time bound');
  return { kind: 'instant', ...parsed };
}

function timeOrder(earlier: Record<string, unknown>, later: Record<string, unknown>) {
  const left = timeValue(earlier);
  const right = timeValue(later);
  requireInvariant(left.kind === right.kind, 'incomparable temporal bounds');
  if (left.kind === 'date' && right.kind === 'date') {
    requireInvariant(left.calendarRef === right.calendarRef, 'incomparable temporal bounds');
    requireInvariant(left.value <= right.value, 'reversed temporal bounds');
  } else if (left.kind === 'instant' && right.kind === 'instant') {
    requireInvariant(compareExactInstants(left, right) <= 0, 'reversed temporal bounds');
  }
}

function validateTimes(root: unknown) {
  walkObjects(root, object => {
    if (object.kind === 'interval' && Object.hasOwn(object, 'start') && Object.hasOwn(object, 'end')) {
      timeOrder(object.start as Record<string, unknown>, object.end as Record<string, unknown>);
    }
    if (object.kind === 'uncertain' && Object.hasOwn(object, 'earliest') && Object.hasOwn(object, 'latest')) {
      timeOrder(object.earliest as Record<string, unknown>, object.latest as Record<string, unknown>);
    }
  });
}

function validateSnapshotCore(snapshot: Record<string, unknown>): void {
  const entities = new Map<string, Record<string, unknown>>();
  const entityList = snapshot.entities as Record<string, unknown>[];
  const entityIds = entityList.map(entityKeyOf);
  uniqueValues(entityIds, 'duplicate entity');
  entityIds.forEach((id, index) => {
    const entity = entityList[index];
    requireInvariant((entity.ref as Record<string, unknown>).namespaceId === snapshot.namespaceId, 'foreign namespace');
    entities.set(id, entity);
  });
  const check = (ref: unknown): Record<string, unknown> => {
    requireInvariant(isPlainObject(ref), 'dangling reference');
    const known = entities.get(entityRefKey(ref));
    requireInvariant(known, 'dangling reference');
    return known;
  };
  for (const collection of ['events', 'relations', 'bindings', 'evidence', 'assertions'] as const) {
    uniqueValues((snapshot[collection] as Record<string, unknown>[]).map(item => item.id as string), 'duplicate ' + collection);
  }
  const resolutions = snapshot.resolutions as Record<string, unknown>[];
  uniqueValues(resolutions.map(item => {
    const subject = item.subject as Record<string, unknown>;
    return JSON.stringify([subject.namespaceId, subject.type, subject.id, item.property]);
  }), 'duplicate resolution');
  const capabilities = snapshot.capabilities as Record<string, unknown>[];
  uniqueValues(capabilities.map(item => item.key as string), 'duplicate capability');
  const coverage = snapshot.coverage as Record<string, unknown>[];
  uniqueValues(coverage.map(item => JSON.stringify([item.sourceInstanceId, item.scope])), 'duplicate coverage');

  const evidence = new Map<string, Record<string, unknown>>();
  for (const item of snapshot.evidence as Record<string, unknown>[]) evidence.set(item.id as string, item);
  const assertions = new Map<string, Record<string, unknown>>();
  for (const item of snapshot.assertions as Record<string, unknown>[]) assertions.set(item.id as string, item);

  for (const collection of ['entities', 'events', 'relations', 'bindings', 'assertions', 'resolutions'] as const) {
    for (const record of snapshot[collection] as Record<string, unknown>[]) {
      walkObjects(record, object => {
        const keys = Object.keys(object);
        if (keys.length === 3 && Object.hasOwn(object, 'namespaceId') && Object.hasOwn(object, 'type') &&
            Object.hasOwn(object, 'id')) {
          check(object);
        }
      });
      const evidenceRefs = (record.evidenceRefs as unknown[] | undefined) ?? [];
      for (const evidenceRef of evidenceRefs as string[]) {
        requireInvariant(evidence.has(evidenceRef), 'missing evidence');
      }
    }
  }

  for (const entity of entityList) {
    const data = entity.data as Record<string, unknown>;
    const schema = entityTypeSchema(entity);
    requireInvariant(validateProtocolFragment(schema, data), 'entity data schema mismatch');
    const state = (data.state ?? {}) as Record<string, unknown>;
    requireInvariant(!(['active', 'pending', 'paused'].includes(state.execution as string) &&
      state.outcome !== undefined && state.outcome !== 'unknown'), 'active execution with final outcome');
    const ref = entity.ref as Record<string, unknown>;
    if (ref.type === 'work.stage-instance') {
      const subject = data.subject as Record<string, unknown>;
      const subjectType = subject.type as string;
      const subjectEntity = check(subject);
      requireInvariant(['work.requirement', 'work.defect', 'work.incident', 'work.improvement', 'work.change', 'work.task']
        .includes(subjectType) || subjectEntity.baseType === 'work.requirement', 'stage subject not work item');
    }
    if (ref.type === 'artifact.version') {
      requireInvariant((data.artifactRef as Record<string, unknown>).type === 'artifact.document', 'invalid artifact parent');
    }
    if (ref.type === 'delivery.deployment' && Object.hasOwn(data, 'environmentRef')) {
      requireInvariant((data.environmentRef as Record<string, unknown>).type === 'delivery.environment', 'invalid deployment environment');
    }
    if (Object.hasOwn(data, 'startedAt') && Object.hasOwn(data, 'endedAt')) {
      const started = data.startedAt as Record<string, unknown>;
      const ended = data.endedAt as Record<string, unknown>;
      if (['date', 'instant'].includes(started.kind as string) && ['date', 'instant'].includes(ended.kind as string)) {
        timeOrder(started, ended);
      }
    }
  }

  const activeExternalIdentities: string[] = [];
  for (const binding of snapshot.bindings as Record<string, unknown>[]) {
    if (binding.state === 'active') {
      const external = binding.externalIdentity as Record<string, unknown>;
      activeExternalIdentities.push(JSON.stringify([
        'sourceInstanceId', 'resourceType', 'resourceScope', 'externalId', 'incarnation'
      ].map(key => (external[key] as string | undefined) ?? '')));
    }
  }
  uniqueValues(activeExternalIdentities, 'duplicate active source identity');

  const contains = new Map<string, string[]>();
  for (const relation of snapshot.relations as Record<string, unknown>[]) {
    const from = relation.from as Record<string, unknown>;
    const to = relation.to as Record<string, unknown>;
    if (relation.type === 'responsible_for') {
      requireInvariant(['core.person', 'core.team'].includes(from.type as string), 'responsibility principal invalid');
      requireInvariant(typeof relation.role === 'string' && relation.role.length > 0, 'responsibility role missing');
    }
    if (relation.type === 'contains') {
      const key = entityRefKey(from);
      contains.set(key, [...(contains.get(key) ?? []), entityRefKey(to)]);
    }
    if (relation.type === 'version_of') {
      requireInvariant(from.type === 'artifact.version' && to.type === 'artifact.document', 'version relation invalid');
    }
  }
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (node: string) => {
    requireInvariant(!visiting.has(node), 'containment cycle');
    if (done.has(node)) return;
    visiting.add(node);
    for (const next of contains.get(node) ?? []) visit(next);
    visiting.delete(node);
    done.add(node);
  };
  for (const node of contains.keys()) visit(node);

  for (const assertion of snapshot.assertions as Record<string, unknown>[]) {
    const subject = assertion.subject as Record<string, unknown>;
    const property = assertion.property as string;
    const schema = propertySchema(subject, property, entities);
    requireInvariant(validateProtocolFragment(schema, assertion.value), 'assertion value schema mismatch');
    if (assertion.formation === 'mapped' || assertion.formation === 'derived') {
      requireInvariant(typeof assertion.ruleRef === 'string' && assertion.ruleRef.length > 0 &&
        typeof assertion.ruleVersion === 'string' && assertion.ruleVersion.length > 0,
        'mapping or derivation missing version');
    }
  }

  for (const resolution of resolutions) {
    const subject = resolution.subject as Record<string, unknown>;
    const entity = check(subject);
    const property = resolution.property as string;
    const schema = propertySchema(subject, property, entities);
    const chosen = resolution.selectedAssertions as string[];
    const competing = (resolution.competingAssertions as string[] | undefined) ?? [];
    uniqueValues([...chosen, ...competing], 'duplicate assertion selection');
    requireInvariant([...chosen, ...competing].every(id => assertions.has(id)), 'missing assertion');
    for (const id of [...chosen, ...competing]) {
      const assertion = assertions.get(id) as Record<string, unknown>;
      requireInvariant(jsonEqual(assertion.subject, resolution.subject) && assertion.property === property,
        'assertion mismatch');
    }
    if (resolution.state === 'resolved') {
      requireInvariant(chosen.length > 0 && Object.hasOwn(resolution, 'value'), 'resolution missing value/evidence');
      requireInvariant(validateProtocolFragment(schema, resolution.value), 'resolution value schema mismatch');
      requireInvariant(chosen.every(id => {
        const assertion = assertions.get(id) as Record<string, unknown>;
        return assertion.formation !== 'inferred' && jsonEqual(assertion.value, resolution.value);
      }), 'invalid resolved value');
      const entityType = (entity.ref as Record<string, unknown>).type as string;
      if (/^(work|schedule|delivery|governance|quality)\./.test(entityType)) {
        requireInvariant(chosen.every(id => (assertions.get(id) as Record<string, unknown>).authority === 'enterprise'),
          'non-enterprise formal authority forbidden');
      }
      const present = valueAt(entity.data, property);
      requireInvariant(present.present && jsonEqual(present.value, resolution.value), 'entity/resolution divergence');
    } else {
      requireInvariant(!Object.hasOwn(resolution, 'value') && chosen.length === 0, 'unresolved value');
      const present = valueAt(entity.data, property);
      requireInvariant(!present.present, 'unresolved property still materialized');
    }
    const quality = resolution.quality as Record<string, unknown> | undefined;
    if (quality) {
      if (quality.access === 'denied') {
        requireInvariant(resolution.state === 'unknown' && chosen.length === 0 && competing.length === 0 &&
          !Object.hasOwn(resolution, 'value'), 'denied resolution leaked value or evidence');
      }
      if (resolution.state === 'resolved') {
        requireInvariant(quality.availability === 'present' && quality.consistency !== 'conflicting',
          'resolved quality inconsistent');
      }
      if (resolution.state === 'absent') requireInvariant(quality.availability === 'absent', 'absence quality inconsistent');
      if (resolution.state === 'conflicting') {
        requireInvariant(quality.consistency === 'conflicting', 'conflict quality inconsistent');
      }
    }
  }

  for (const event of snapshot.events as Record<string, unknown>[]) {
    if (event.detection !== 'legacy-fixture') {
      requireInvariant(event.arrival === 'live' || event.arrival === 'backfill', 'event arrival missing');
      requireInvariant(Array.isArray(event.sourceRefs) && event.sourceRefs.length > 0 &&
        Array.isArray(event.evidenceRefs) && event.evidenceRefs.length > 0, 'event evidence missing');
      if (event.detection === 'snapshot-diff') {
        const occurred = event.occurredAt as Record<string, unknown>;
        requireInvariant(occurred.kind === 'uncertain' || occurred.kind === 'unknown',
          'snapshot diff cannot invent precise occurrence');
      }
    }
  }
  validateTimes(snapshot);
}

export type ValidationResult = Readonly<{ ok: true }> | Readonly<{ ok: false; error: string }>;

// Mirrors public validate.py validate_snapshot, which starts with the frozen
// Snapshot schema (including exact date/date-time formats) before contextual
// invariants. Direct callers therefore get the same fail-closed boundary as
// decodeAuthorizedSnapshot and staged Delta results.
export function validateSnapshotSemantics(snapshot: unknown): ValidationResult {
  if (!isPlainObject(snapshot)) return { ok: false, error: 'snapshot must be an object' };
  if (!validateProtocolDefinition('Snapshot', snapshot)) return { ok: false, error: 'snapshot schema mismatch' };
  try {
    validateSnapshotCore(snapshot);
    return { ok: true };
  } catch (error) {
    if (error instanceof SnapshotInvalid) return { ok: false, error: error.message };
    // Fail closed for programmatically constructed malformed input too.
    return { ok: false, error: 'malformed snapshot structure' };
  }
}

// ---------------------------------------------------------------------------
// Atomic staging: compute the complete post-batch Snapshot and validate it.
// ---------------------------------------------------------------------------

/**
 * Trusted post-decode staging entry. `current` and `delta` are already
 * validated domain objects (for example from decodeAuthorizedSnapshot /
 * decodeDelta or the SQLite owner). Do not treat hand-authored objects passed
 * here as wire input: untrusted bytes must go through decodeDelta /
 * decideDeltaSubmission / the store, which enforce strict parsing, schema,
 * exact digest and receipt rules.
 */
export function stageDeltaSnapshot(current: CanonicalSnapshot, delta: DeltaEnvelope): StageDeltaResult {
  if (!current || typeof current !== 'object') return { ok: false, reason: 'invalid-result', detail: 'missing current snapshot' };
  if (delta.protocolVersion !== current.protocolVersion ||
      delta.namespaceId !== current.namespaceId || delta.workspaceId !== current.workspaceId ||
      delta.accessEpoch !== current.accessEpoch) {
    return { ok: false, reason: 'scope-mismatch' };
  }
  if (!Number.isSafeInteger(current.revision) || current.revision < 0 ||
      !Number.isSafeInteger(delta.baseRevision) || !Number.isSafeInteger(delta.revision)) {
    return { ok: false, reason: 'revision-invalid' };
  }
  if (delta.baseRevision !== current.revision) return { ok: false, reason: 'base-mismatch' };
  if (delta.revision <= delta.baseRevision) return { ok: false, reason: 'revision-invalid' };
  if (!Array.isArray(delta.mutations)) return { ok: false, reason: 'invalid-mutation' };

  const maps = new Map<DeltaCollection, Map<string, unknown>>();
  for (const collection of DELTA_COLLECTIONS) {
    const map = new Map<string, unknown>();
    for (const record of current[collection] as readonly unknown[]) {
      let key: string;
      try {
        key = logicalKeyOf(collection, record);
      } catch {
        return { ok: false, reason: 'invalid-result', detail: 'current snapshot has malformed ' + collection };
      }
      if (map.has(key)) return { ok: false, reason: 'invalid-result', detail: 'current snapshot has duplicate ' + collection };
      map.set(key, record);
    }
    maps.set(collection, map);
  }

  const seen = new Set<string>();
  for (const mutation of delta.mutations) {
    if (!mutation || typeof mutation !== 'object' || !isDeltaCollection(mutation.collection) ||
        typeof mutation.key !== 'string' || mutation.key.length === 0) {
      return { ok: false, reason: 'invalid-mutation' };
    }
    const collection = mutation.collection;
    const identity = JSON.stringify([collection, mutation.key]);
    if (seen.has(identity)) return { ok: false, reason: 'duplicate-mutation-key' };
    seen.add(identity);
    const target = maps.get(collection) as Map<string, unknown>;
    if (mutation.op === 'put') {
      if (!Object.hasOwn(mutation, 'value')) return { ok: false, reason: 'invalid-mutation' };
      let valueKey: string;
      try {
        valueKey = logicalKeyOf(collection, mutation.value);
      } catch {
        return { ok: false, reason: 'invalid-mutation' };
      }
      if (valueKey !== mutation.key) return { ok: false, reason: 'key-record-mismatch' };
      if (collection === 'events') {
        const value = mutation.value as Record<string, unknown>;
        const existing = target.has(mutation.key) ? target.get(mutation.key) as Record<string, unknown> : undefined;
        if (!existing) {
          if (delta.cause !== 'business' && delta.cause !== 'backfill') return { ok: false, reason: 'event-arrival' };
          const expectedArrival = delta.cause === 'business' ? 'live' : 'backfill';
          if (value.arrival !== expectedArrival) return { ok: false, reason: 'event-arrival' };
        } else if (value.arrival !== existing.arrival) {
          return { ok: false, reason: 'event-arrival' };
        }
      }
      target.set(mutation.key, mutation.value);
    } else if (mutation.op === 'remove') {
      if (Object.hasOwn(mutation, 'value')) return { ok: false, reason: 'invalid-mutation' };
      if (!REMOVAL_REASONS.has(mutation.reason)) return { ok: false, reason: 'remove-reason' };
      if (!target.has(mutation.key)) return { ok: false, reason: 'missing-remove-target' };
      target.delete(mutation.key);
    } else {
      return { ok: false, reason: 'invalid-mutation' };
    }
  }

  const next = {
    protocolVersion: current.protocolVersion,
    namespaceId: current.namespaceId,
    workspaceId: current.workspaceId,
    accessEpoch: current.accessEpoch,
    revision: delta.revision,
    generatedAt: current.generatedAt,
    coverage: [...(maps.get('coverage') as Map<string, unknown>).values()],
    entities: [...(maps.get('entities') as Map<string, unknown>).values()],
    relations: [...(maps.get('relations') as Map<string, unknown>).values()],
    bindings: [...(maps.get('bindings') as Map<string, unknown>).values()],
    evidence: [...(maps.get('evidence') as Map<string, unknown>).values()],
    assertions: [...(maps.get('assertions') as Map<string, unknown>).values()],
    resolutions: [...(maps.get('resolutions') as Map<string, unknown>).values()],
    events: [...(maps.get('events') as Map<string, unknown>).values()],
    capabilities: [...(maps.get('capabilities') as Map<string, unknown>).values()]
  } as CanonicalSnapshot;
  if (!validateProtocolDefinition('Snapshot', next)) {
    return { ok: false, reason: 'invalid-result', detail: 'result is not a schema-valid rc.2 Snapshot' };
  }
  const semantic = validateSnapshotSemantics(next);
  if (!semantic.ok) return { ok: false, reason: 'invalid-result', detail: semantic.error };
  return { ok: true, snapshot: next };
}

// ---------------------------------------------------------------------------
// Shared receipt/authorization/reset decision.
// Order: current authorization -> trusted stream/codec/scope -> receipt ->
// current base revision -> full staged validation -> accepted.
// ---------------------------------------------------------------------------

function sameStream(left: DeltaStreamIdentity, right: DeltaReceipt): boolean {
  return left.streamId === right.streamId && left.viewId === right.viewId && left.lineageId === right.lineageId &&
    left.namespaceId === right.namespaceId && left.workspaceId === right.workspaceId &&
    left.accessEpoch === right.accessEpoch && left.protocolVersion === right.protocolVersion && left.codec === right.codec;
}

function validStream(stream: DeltaStreamIdentity): boolean {
  return !!stream && [stream.streamId, stream.viewId, stream.lineageId, stream.namespaceId, stream.workspaceId,
    stream.accessEpoch, stream.protocolVersion, stream.codec].every(isScalarString);
}

export function decideDeltaSubmission(input: DeltaDecisionInput): DeltaDecision {
  // Current authorization/fence is checked before the wire, receipt or state.
  let allowed = false;
  try {
    allowed = typeof input.authorize === 'function' && input.authorize() === true;
  } catch {
    allowed = false;
  }
  if (!allowed) return { status: 'unauthorized' };

  const { stream, current } = input;
  if (!validStream(stream) || stream.codec !== DELTA_CODEC) return { status: 'resnapshot', reason: 'codec-mismatch' };
  if (stream.protocolVersion !== DELTA_PROTOCOL_VERSION) return { status: 'resnapshot', reason: 'protocol-mismatch' };
  if (!current || current.protocolVersion !== stream.protocolVersion) {
    return { status: 'resnapshot', reason: 'protocol-mismatch' };
  }
  if (current.namespaceId !== stream.namespaceId || current.workspaceId !== stream.workspaceId ||
      !isScalarString(stream.namespaceId) || !isScalarString(stream.workspaceId)) {
    return { status: 'resnapshot', reason: 'stream-mismatch' };
  }
  if (current.accessEpoch !== stream.accessEpoch) return { status: 'resnapshot', reason: 'epoch-mismatch' };
  if (!Number.isSafeInteger(current.revision) || current.revision < 0) {
    return { status: 'resnapshot', reason: 'stream-mismatch' };
  }

  const decoded = decodeDelta(input.wire);
  if (!decoded.ok) {
    if (decoded.failure === 'invalid-key') return { status: 'resnapshot', reason: 'codec-mismatch' };
    return { status: 'rejected', reason: decoded.failure };
  }
  const delta = decoded.value;

  if (delta.protocolVersion !== stream.protocolVersion) return { status: 'resnapshot', reason: 'protocol-mismatch' };
  if (delta.namespaceId !== stream.namespaceId || delta.workspaceId !== stream.workspaceId) {
    return { status: 'resnapshot', reason: 'stream-mismatch' };
  }
  if (delta.accessEpoch !== stream.accessEpoch) return { status: 'resnapshot', reason: 'epoch-mismatch' };

  const receipts = Array.isArray(input.receipts)
    ? input.receipts.filter(receipt => receipt && sameStream(stream, receipt))
    : [];
  const prior = receipts.find(receipt => receipt.commitId === delta.commitId);
  if (prior) {
    if (prior.digest !== decoded.digest) {
      return { status: 'conflict', reason: 'commit-id-reuse', commitId: delta.commitId };
    }
    const expected = buildDeltaReceipt(stream, delta, decoded.digest);
    if (prior.receiptId !== expected.receiptId || prior.baseRevision !== expected.baseRevision ||
        prior.revision !== expected.revision || prior.commitId !== expected.commitId) {
      return { status: 'conflict', reason: 'receipt-integrity', commitId: delta.commitId };
    }
    return { status: 'replayed', receipt: prior };
  }

  if (delta.baseRevision !== current.revision) return { status: 'resnapshot', reason: 'base-mismatch' };
  const staged = stageDeltaSnapshot(current, delta);
  if (!staged.ok) {
    if (staged.reason === 'scope-mismatch') return { status: 'resnapshot', reason: 'stream-mismatch' };
    if (staged.reason === 'base-mismatch') return { status: 'resnapshot', reason: 'base-mismatch' };
    if (staged.reason === 'revision-invalid') return { status: 'rejected', reason: 'invalid-revision' };
    return { status: 'rejected', reason: staged.reason };
  }
  const receipt = buildDeltaReceipt(stream, delta, decoded.digest);
  return { status: 'accepted', receipt, snapshot: staged.snapshot, delta };
}
