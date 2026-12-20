// Native synthetic change desk. A consistent edition consists of three
// ordered records, which the platform may split at any record boundary.
// The connector knows no enterprise workflow or authoritative date field.
import { parseNextGenInstant } from './nextgen.ts';

export const releaseApi = 'change-desk/1';
export type ReleaseScope = Readonly<{ tenant: string; project: string; accountBinding: string; ticket: string }>;
export type ReleasePage = Readonly<{ status: 'ok'; body: unknown }>
  | Readonly<{ status: 'invalid' | 'unavailable' | 'rate-limited' | 'unchanged' | 'incomplete' }>;
export type ReleaseReader = (cursor: string | null) => Promise<ReleasePage>;
type NativeRecord = Readonly<{ page: number; data: Readonly<Record<string, unknown>> }>;
export type ReleaseObservation = Readonly<{
  sequence: number; captured: string; snapshot: string; records: readonly NativeRecord[];
}>;

const envelope = ['api', 'tenant', 'project', 'account', 'ticket', 'sequence', 'snapshot', 'captured',
  'cursor', 'next', 'offset', 'total', 'records'];
const layout = [
  ['case', 'process', 'state', 'plannedDate', 'shipOn'],
  ['edit', 'id', 'field', 'before', 'after'],
  ['audit', 'id', 'edit', 'sequence', 'action', 'field', 'before', 'after', 'time', 'reason']
];

export function exactRecord(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
export const releaseId = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(s);

// A captured unit must end exactly at the last supplied page. Use the same
// scope, cursor, shape and completeness checks as the live reader.
export async function readCapturedRelease(scope: ReleaseScope, pages: unknown) {
  const excess = { status: 'invalid', reason: 'coverage' } as const;
  if (!Array.isArray(pages) || pages.length > layout.length) return excess;
  let index = 0;
  const unit = await readReleaseLog(scope, async () => index < pages.length
    ? { status: 'ok', body: pages[index++] } : { status: 'incomplete' });
  return unit.status === 'ok' && index !== pages.length ? excess : unit;
}

export async function readReleaseLog(scope: ReleaseScope, read: ReleaseReader) {
  let cursor: string | null = null;
  const visited = new Set<string>();
  let edition: Omit<ReleaseObservation, 'records'> | undefined;
  const records: NativeRecord[] = [];
  for (let page = 1; page <= layout.length; page++) {
    const fail = (reason: 'scope' | 'shape' | 'pagination' | 'edition' | 'coverage' | 'transport',
      status: 'invalid' | 'unavailable' | 'rate-limited' | 'incomplete' = 'invalid') => ({ status, reason, page } as const);
    const response = await read(cursor);
    if (response.status === 'unchanged')
      return page === 1 ? { status: 'unchanged' } as const : fail('coverage', 'incomplete');
    if (response.status !== 'ok') return fail('transport', response.status);
    const body = response.body;
    if (!exactRecord(body, envelope) || body.api !== releaseApi) return fail('shape');
    if (body.tenant !== scope.tenant || body.project !== scope.project || body.account !== scope.accountBinding ||
      body.ticket !== scope.ticket) return fail('scope');
    const { sequence, snapshot, next } = body;
    const captured = parseNextGenInstant(body.captured);
    if (!captured || !releaseId(snapshot) || typeof sequence !== 'number' || !Number.isSafeInteger(sequence)
      || sequence < 1) return fail('edition');
    edition ??= { sequence, captured, snapshot };
    if (sequence !== edition.sequence || captured !== edition.captured || snapshot !== edition.snapshot)
      return fail('edition');
    if (body.cursor !== cursor || body.offset !== records.length ||
      (next !== null && (!releaseId(next) || visited.has(next)))) return fail('pagination');
    if (body.total !== layout.length || !Array.isArray(body.records) || !body.records.length ||
      records.length + body.records.length > layout.length) return fail('coverage', 'incomplete');
    for (const row of body.records) {
      const [kind, ...fields] = layout[records.length];
      if (!exactRecord(row, ['kind', 'ticket', ...fields]) || row.kind !== kind ||
        Object.values(row).some(v => v !== null && typeof v !== 'string' && typeof v !== 'number')) return fail('shape');
      if (row.ticket !== scope.ticket) return fail('scope');
      // Capture scalar fields before awaiting another page.
      records.push(Object.freeze({ page, data: Object.freeze({ ...row }) }));
    }
    if (next === null) {
      if (records.length !== layout.length) return fail('coverage', 'incomplete');
      return { status: 'ok', observation: Object.freeze({ ...edition, records: Object.freeze(records) }) } as const;
    }
    if (records.length === layout.length) return fail('pagination');
    visited.add(next);
    cursor = next;
  }
  return { status: 'incomplete', reason: 'coverage', page: layout.length } as const;
}
