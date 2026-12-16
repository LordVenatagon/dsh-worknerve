// WN-M3-DP03-RESTORE (#71): the harness re-exports the single production policy
// implementation from the worknerve core data kernel. No duplicate oracle.
export { admitAtGate, evaluateRecoveryGate, RECOVERY_GATE_VERSION } from '../../../packages/worknerve/src/kernels/data/recovery-gate.ts';