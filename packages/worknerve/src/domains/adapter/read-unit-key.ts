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

// A resource/window and a particular account are execution bindings, never
// claims a page may change. Preserve the original calendar key on upgrade.
export function pinReadScope(binding: Readonly<{
  unit: SourceUnitIdentity; subject: string; accountBinding: string;
}>, resource: readonly (string | boolean | undefined)[]) {
  const unit = resolveReadUnitKey(binding.unit);
  const { subject, accountBinding } = binding;
  if (unit.status !== 'ok' || [subject, accountBinding].some(
    value => typeof value !== 'string' || !value.trim() || value.length > 160
  )) return;
  return Object.freeze({ subject, accountBinding, unit: unit.key,
    key: JSON.stringify([unit.key, accountBinding, ...resource]) });
}
