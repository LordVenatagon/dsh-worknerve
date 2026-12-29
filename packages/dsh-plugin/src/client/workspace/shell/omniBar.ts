// Thin compatibility wrapper over Wave 1 `FloatingSessionBar` (zero custom shortcuts, zero fake offline AI).
// Preserves `createOmniBar`, `buildRealDataAskHints`, and exported types for surface/test compatibility.
import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import type { View } from '../domain/data.ts';
import {
  createFloatingSessionBar,
  type AskMapLayerCard,
  type ExternalPromptSignal,
  type FloatingSessionBarParts,
  type FloatingSessionBarProps,
  type OmniHighlight,
  type OmniMapAction
} from './copilot/FloatingSessionBar.ts';

export type { AskMapLayerCard, ExternalPromptSignal, OmniHighlight, OmniMapAction };

export type OmniBarProps = FloatingSessionBarProps & {
  searchMenuOpen?: boolean;
  rightLaneBlocked?: boolean;
  focusSignal?: number;
};

export type OmniBarParts = FloatingSessionBarParts & {
  capsule: unknown;
  overlay: unknown;
};

export type RealDataAskHint = Readonly<{ id: string; label: string; prompt: string }>;

function visualUnits(text: string): number {
  let units = 0;
  for (const ch of text) units += ch.charCodeAt(0) > 0x7f ? 2 : 1;
  return units;
}

function truncateToUnits(text: string, maxUnits: number): string {
  let units = 0;
  let out = '';
  for (const ch of text) {
    const w = ch.charCodeAt(0) > 0x7f ? 2 : 1;
    if (units + w > maxUnits) return `${out.trimEnd()}…`;
    out += ch;
    units += w;
  }
  return out;
}

function formatHintDisplayTarget(id: string, title: string, maxUnits = 26): string {
  const cleanId = id.replace(/\s+/g, ' ').trim();
  const cleanTitle = title.replace(/\s+/g, ' ').trim();
  if (!cleanTitle || cleanTitle === cleanId) return cleanId;
  const combined = `${cleanId} ${cleanTitle}`;
  if (visualUnits(combined) <= maxUnits) return combined;
  const remaining = maxUnits - visualUnits(cleanId) - 1;
  return remaining < 10 ? cleanId : `${cleanId} ${truncateToUnits(cleanTitle, remaining - 2)}`;
}

export function buildRealDataAskHints(v: View, lang?: string): readonly RealDataAskHint[] {
  const standaloneCount = v.snapshot.standaloneTasks?.length ?? 0;
  if (v.rows.length === 0 && standaloneCount === 0) return [];
  const isEn = (lang ?? v.language) === 'en';
  const hints: RealDataAskHint[] = [];
  const riskyRows = v.rows.filter(row => row.late || row.blocked.length > 0);
  const activeRows = v.rows.filter(row => row.r.lifecycle !== 'completed');
  const primaryRisk = riskyRows[0];
  const primaryActive = activeRows[0] ?? v.rows[0];

  if (primaryRisk) {
    const fullTitle = primaryRisk.r.title.replace(/\s+/g, ' ').trim();
    const fullTarget = fullTitle && fullTitle !== primaryRisk.r.id ? `${primaryRisk.r.id} ${fullTitle}` : primaryRisk.r.id;
    const displayTarget = formatHintDisplayTarget(primaryRisk.r.id, fullTitle);
    hints.push({
      id: `risk:${primaryRisk.r.id}`,
      label: isEn ? `Why is "${displayTarget}" at risk?` : `「${displayTarget}」为什么有风险？`,
      prompt: isEn ? `Why is "${fullTarget}" at risk?` : `「${fullTarget}」为什么有风险？`
    });
  } else if (primaryActive) {
    const fullTitle = primaryActive.r.title.replace(/\s+/g, ' ').trim();
    const fullTarget = fullTitle && fullTitle !== primaryActive.r.id ? `${primaryActive.r.id} ${fullTitle}` : primaryActive.r.id;
    const displayTarget = formatHintDisplayTarget(primaryActive.r.id, fullTitle);
    hints.push({
      id: `progress:${primaryActive.r.id}`,
      label: isEn ? `Progress on "${displayTarget}"?` : `「${displayTarget}」目前进展如何？`,
      prompt: isEn ? `Summarize progress and delivery evidence for "${fullTarget}"` : `汇总「${fullTarget}」最新进展与交付证据`
    });
  }

  if (v.rows.length > 1 || riskyRows.length > 0) {
    const text = isEn ? 'Which items are overdue or blocked right now?' : '当前有哪些超期或受阻风险？';
    hints.push({ id: 'risks-overview', label: isEn ? 'Overdue or blocked items?' : text, prompt: text });
  } else {
    const text = isEn ? 'What are the key deliveries and changes this week?' : '本周有哪些重点交付与变更？';
    hints.push({ id: 'weekly-deliveries', label: isEn ? 'Key deliveries this week?' : text, prompt: text });
  }

  if (standaloneCount > 0 || v.rows.length > 0) {
    const text = isEn ? 'What are my priority tasks and standalone items right now?' : '我当前有哪些优先任务和待办？';
    hints.push({ id: 'my-priorities', label: isEn ? 'My priority tasks & todos?' : text, prompt: text });
  }
  return hints.slice(0, 3);
}

export function createOmniBar(React: WorkbenchReact) {
  const useFloating = createFloatingSessionBar(React);
  return function useOmniBar(props: OmniBarProps): OmniBarParts {
    const parts = useFloating(props);
    return { ...parts, capsule: null, overlay: null };
  };
}
