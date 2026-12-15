import type { StructureReport } from '@worknerve/contracts/structure';
import type { ViewClient } from '@worknerve/contracts/view';
import {
  createViewDeltaStore,
  formatBusinessZonedTime,
  renderRequirementView,
  renderViewDeltaState,
  structureLabel
} from '@worknerve/presentation/structure';

export function clientStructureLabel(report: StructureReport): string {
  return structureLabel(report);
}

export function renderRequirements(view: ViewClient): Promise<string> {
  return renderRequirementView(view);
}

export { createViewDeltaStore, formatBusinessZonedTime, renderViewDeltaState };
