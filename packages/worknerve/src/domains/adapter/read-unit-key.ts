import { sourcePartitionKey, type SourceUnitIdentity } from '@worknerve/contracts/sources';

export type ResolvedReadUnitKey =
  | Readonly<{ status: 'ok'; key: string; unit: SourceUnitIdentity }>
  | Readonly<{ status: 'invalid' }>;

// Resolve the canonical C08 ReadUnitKey from the trusted caller's unit
// identity. Account binding, generation and cursor are separate basis checks.
export function resolveReadUnitKey(unit: unknown): ResolvedReadUnitKey {
  const key = sourcePartitionKey(unit);
  if (key === undefined) return { status: 'invalid' };
  return { status: 'ok', key, unit: unit as SourceUnitIdentity };
}
