// Trusted backend entry. Clients use @worknerve/contracts/view.
export {
  createManagedWorkNerveRuntime, createStructureProbe, createWorkNerveRuntime, decodeCanonicalSnapshot,
  evaluateRecoveryGate, admitAtGate, RECOVERY_GATE_VERSION, createNextGenWorkspaceRuntime,
  type ManagedRecoveryOptions, type ManagedRuntimeOptions, type RuntimePorts
} from './composition/index.ts';
