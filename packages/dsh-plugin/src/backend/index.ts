import {
  createManagedWorkNerveRuntime, createStructureProbe, createWorkNerveRuntime, decodeCanonicalSnapshot,
  type ManagedRuntimeOptions, type RuntimePorts
} from '@worknerve/core/structure';

export function createBackendStructureProbe() {
  return createStructureProbe();
}

// Local trusted assembly. Native DSH caller verification and IPC are pending.
export function createBackendRuntime(ports?: RuntimePorts) {
  return createWorkNerveRuntime(ports);
}

export function createManagedBackendRuntime(options?: ManagedRuntimeOptions) {
  return createManagedWorkNerveRuntime(options);
}

export function decodeBackendSnapshot(wire: string, authority: Parameters<typeof decodeCanonicalSnapshot>[1]) {
  return decodeCanonicalSnapshot(wire, authority);
}

// Formal synthetic requirements source + read-unit mapping (#106). This is a
// narrow R-101 product adapter/client for a public synthetic loopback provider,
// not a new SDK or a resurrection of the sealed adapter packages.
export {
  canonicalReadUnitText,
  createBuiltinSyntheticRequirementsSource,
  createHttpSyntheticRequirementsSource,
  readRequirementReadUnit,
  sourceCommandIdentity
} from './synthetic-source.ts';

// Additive production recovery gate policy and pure admission helper (#71
// follow-up). Runtime enforcement is enabled explicitly via
// createManagedBackendRuntime({ recovery: { mode: 'fail-closed' }, ... }).
export {
  admitAtGate, evaluateRecoveryGate, RECOVERY_GATE_VERSION
} from '@worknerve/core/structure';

// Additive NextGen Workspace synthetic provider (raw source observations only).
export { withCalendarSubscription } from './host.ts';
export { subscribeICalendar, type ICalendarOptions } from './icalendar.ts';
export { buildBuiltinNextGenRevision, buildR101SourceBaseline } from './nextgen-synthetic.ts';
export { createNextGenWorkspaceRuntime } from '@worknerve/core/structure';
