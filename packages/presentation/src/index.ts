import type { ViewClient } from '@worknerve/contracts/view';
import type { StructureReport } from '@worknerve/contracts/structure';

// Developer diagnostic projection only; not Atlas UI or an authorized business view.
export function structureLabel(report: StructureReport): string {
  return `Structure: ${report.lifecycle}; business: ${report.availability}`;
}

export async function renderRequirementView(view: ViewClient): Promise<string> {
  const result = await view.query({ capability: 'requirements.read' });
  if (result.status !== 'ok') return result.status;
  if (!('requirements' in result)) return 'unsupported';

  const rows = result.requirements.map(({ id, title, plannedDate }) => id + ' ' + title + ' · ' + plannedDate);
  if (result.coverage === 'unknown') rows.push('Coverage unknown');
  return rows.length ? rows.join('\n') : 'No visible requirements';
}
