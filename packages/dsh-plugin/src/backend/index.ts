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

// Additive production recovery gate policy and pure admission helper (#71
// follow-up). Runtime enforcement is enabled explicitly via
// createManagedBackendRuntime({ recovery: { mode: 'fail-closed' }, ... }).
export {
  admitAtGate, evaluateRecoveryGate, RECOVERY_GATE_VERSION
} from '@worknerve/core/structure';
