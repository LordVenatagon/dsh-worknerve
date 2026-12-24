import { activityReferences } from '../../packages/worknerve/src/domains/context/activity-references.ts';
import { nextGenVerification } from '../../packages/worknerve/src/domains/perception/verification.ts';
import { project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';

// Layout tests vary raw observations, including deliberately invalid ones.
// Apply the production read-time evaluator before feeding them to the browser.
// Runtime, authorization and storage tests use the real query instead.
export function projectSource(source) {
  return project({ ...source, schema: 'worknerve.nextgen.workspace.v1', version: source.sourceRevision,
    digest: 'fixture', activityReferences: activityReferences(source), verification: nextGenVerification(source) });
}
