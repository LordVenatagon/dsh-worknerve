// Build an actual pre-v12 source and SQL projection. An old database did
// not have intervals even when a newer demo publisher supplies them.
export function beforePhaseWindows(source) {
  for (const r of source.requirements) for (const phase of r.phases) {
    delete phase.plannedWindow;
    delete phase.actualWindow;
  }
  return source;
}

export const dropPhaseWindows = ['planned_start', 'planned_end', 'actual_start', 'actual_end']
  .map(name => 'ALTER TABLE nextgen_phase DROP COLUMN ' + name + ';').join('\n');
