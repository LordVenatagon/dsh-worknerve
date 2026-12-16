import { formatBusinessZonedTime } from '@worknerve/presentation/structure';

export function zonedLabel(instant: string | undefined, timeZone: string): string {
  if (typeof instant !== 'string' || instant.length === 0) return '未知（来源未提供）';
  try {
    return formatBusinessZonedTime(instant, timeZone);
  } catch {
    return instant;
  }
}

export function zonedShortLabel(instant: string | undefined, timeZone: string): string {
  if (typeof instant !== 'string' || instant.length === 0) return '未知';
  return zonedLabel(instant, timeZone).slice(0, 16);
}
