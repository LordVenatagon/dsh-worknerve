import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import schema from '../../../reference/S1-RC02-05/schemas/protocol.json' with { type: 'json' };

type EnvelopeScope = Readonly<{ namespaceId: string; workspaceId: string; accessEpoch: string }>;
type ValidatedEnvelope = EnvelopeScope & Readonly<{ protocolVersion: '1.0.0-rc.2' }>;
type DecodeResult =
  | Readonly<{ ok: true; value: ValidatedEnvelope }>
  | Readonly<{ ok: false; failure: 'invalid-envelope' | 'scope-mismatch' }>;

function compileEnvelopeValidator() {
  // The frozen schema contains typeless refinements inside allOf. Only that authoring lint is relaxed.
  const ajv = new Ajv2020({ strict: true, strictTypes: false, ownProperties: true });
  addFormats.default(ajv);
  return ajv.compile<ValidatedEnvelope>(schema);
}

let cachedValidate: ReturnType<typeof compileEnvelopeValidator> | undefined;

function getValidate() {
  if (!cachedValidate) cachedValidate = compileEnvelopeValidator();
  return cachedValidate;
}

// Scope comes from the trusted caller, never from the candidate. This codec does not authorize access.
export function decodeCanonicalSnapshot(value: unknown, expected: EnvelopeScope): DecodeResult {
  const validate = getValidate();
  if (!validate(value) || !Number.isSafeInteger((value as { revision?: unknown }).revision)) {
    return { ok: false, failure: 'invalid-envelope' };
  }
  if (!expected?.namespaceId || !expected.workspaceId || !expected.accessEpoch ||
      value.namespaceId !== expected.namespaceId || value.workspaceId !== expected.workspaceId ||
      value.accessEpoch !== expected.accessEpoch) {
    return { ok: false, failure: 'scope-mismatch' };
  }
  return { ok: true, value };
}
