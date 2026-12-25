// Pure 4D DSH Session-to-Business Matcher & Explicit Binding State Transitions.
// Evaluates 4 objective clues (git branch/remote, session title, req/task IDs
// in user messages, workspace folder/repo match) without ever silently
// auto-binding, and enforces DD07 session binding state transitions purely.

import type {
  BindingAction,
  BusinessTarget,
  NextGenWorkspaceSnapshot
} from '@worknerve/contracts/nextgen';
import { transition } from './index.ts';

export const MAX_LINKS_PER_SESSION = 16;

export type SessionSearchContextText = Readonly<{
  title: string;
  workspaceTitle: string;
  workspaceCwd: string;
  recentText: string;
}>;

export type WorkspaceGitClue = Readonly<{
  isGitRepo: boolean;
  branch?: string;
  remoteUrl?: string;
  repoName?: string;
}>;

export type TopologyRepoHint = Readonly<{
  sourceInstanceId?: string;
  pluginId?: string;
  label?: string;
  projects: readonly string[];
  jobs: readonly string[];
}>;

export type SessionTargetSuggestion = Readonly<{
  kind: 'requirement' | 'task';
  id: string;
  requirementId: string;
  standalone?: boolean;
  title: string;
  state: string;
  confidence: 'high' | 'medium';
  score: number;
  reasons: readonly string[];
}>;

export type StoredSessionLink = Readonly<{
  kind: 'requirement' | 'phase' | 'task';
  id: string;
  requirementId: string;
  primary: boolean;
}>;

export type SessionBindingMutationAction = BindingAction | 'discard';

export type SessionBindingTransitionInput = Readonly<{
  currentLinks: readonly StoredSessionLink[];
  currentRevision: number;
  action: SessionBindingMutationAction;
  target?: BusinessTarget;
  maxLinks?: number;
  isTargetResolvable: (target: BusinessTarget) => boolean;
}>;

export type SessionBindingTransitionResult =
  | Readonly<{
      ok: true;
      links: readonly StoredSessionLink[];
      primaryLink?: StoredSessionLink;
      replayed: boolean;
      revision: number;
      status: 'bound' | 'cleared' | 'detached';
      appliedEffect?: ReturnType<typeof transition> | 'discarded-stale';
    }>
  | Readonly<{
      ok: false;
      reason: 'missing-target' | 'target-not-found' | 'limit-exceeded' | 'unsupported-action';
    }>;

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsEntityKey(haystackLower: string, rawKey: string): boolean {
  const keyLower = rawKey.trim().toLowerCase();
  if (!keyLower || keyLower.length < 2 || !haystackLower) return false;
  if (/[-_.:]/.test(keyLower) && keyLower.length >= 3) {
    return haystackLower.includes(keyLower);
  }
  return new RegExp(`(?:^|[^a-z0-9_])${escapeRegExp(keyLower)}(?:$|[^a-z0-9_])`, 'i').test(haystackLower);
}

export function sameBusinessTarget(a: BusinessTarget, b: BusinessTarget): boolean {
  return a.kind === b.kind && a.id === b.id && a.requirementId === b.requirementId;
}

export function canResolveTargetInSnapshot(
  snapshot: NextGenWorkspaceSnapshot,
  target: Readonly<{ kind: 'requirement' | 'phase' | 'task'; id: string; requirementId?: string }>
): boolean {
  if (target.kind === 'requirement') {
    return snapshot.requirements.some(r => r.id === target.id);
  }
  if (target.kind === 'phase') {
    const req = target.requirementId
      ? snapshot.requirements.find(r => r.id === target.requirementId)
      : snapshot.requirements.find(r => r.phases.some(p => p.id === target.id));
    return Boolean(req?.phases.some(p => p.id === target.id));
  }
  for (const req of snapshot.requirements) {
    for (const phase of req.phases) {
      if (phase.tasks.some(t => t.id === target.id)) return true;
    }
  }
  return Boolean((snapshot.standaloneTasks ?? []).some(st => st.id === target.id));
}

/**
 * Pure 4D session recognition scorer evaluating:
 * 1. Git current branch & remote repository name
 * 2. Session title
 * 3. Requirement / Task / StandaloneTask IDs mentioned in user messages
 * 4. Workspace folder basename & workspace title vs topology repositories
 */
export function scoreSessionAgainstSnapshot(
  snapshot: NextGenWorkspaceSnapshot,
  ctxText: SessionSearchContextText,
  git: WorkspaceGitClue,
  topologyHints: readonly TopologyRepoHint[] = []
): readonly SessionTargetSuggestion[] {
  const suggestions: SessionTargetSuggestion[] = [];

  const titleLower = (ctxText.title ?? '').toLowerCase();
  const msgLower = (ctxText.recentText ?? '').toLowerCase();
  const wsFolderBase = ctxText.workspaceCwd
    ? ctxText.workspaceCwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop()?.toLowerCase() ?? ''
    : '';
  const wsLower = `${ctxText.workspaceTitle ?? ''} ${wsFolderBase}`.toLowerCase();
  const gitBranchLower = (git.branch ?? '').toLowerCase();
  const gitRemoteLower = `${git.remoteUrl ?? ''} ${git.repoName ?? ''}`.toLowerCase();

  const repoTokens = [
    ...new Set(
      topologyHints
        .flatMap(h => [...h.projects, ...h.jobs])
        .map(s => s.split('/').pop()!.toLowerCase())
        .filter(s => s.length >= 3)
    )
  ];

  for (const req of snapshot.requirements) {
    const reasons: string[] = [];
    let score = 0;

    // Dimension 1: Git current branch
    if (gitBranchLower && containsEntityKey(gitBranchLower, req.id)) {
      score += 110;
      reasons.push(`git分支「${git.branch}」直接命中编号 ${req.id}`);
    }

    // Dimension 2: Session title
    if (containsEntityKey(titleLower, req.id)) {
      score += 100;
      reasons.push(`会话标题直接命中编号 ${req.id}`);
    }

    // Dimension 3: Req IDs mentioned in user messages
    if (containsEntityKey(msgLower, req.id)) {
      score += 90;
      reasons.push(`会话消息提及编号 ${req.id}`);
    }

    const relatedText = [
      req.title,
      ...snapshot.events
        .filter(e => e.requirementId === req.id || e.objectId === req.id)
        .map(e => `${e.label} ${e.source ?? ''}`),
      ...snapshot.evidence
        .filter(e => e.requirementId === req.id)
        .map(e => `${e.label} ${e.source ?? ''}`)
    ]
      .join(' ')
      .toLowerCase();

    // Dimension 1b + Dimension 4: Git remote / workspace folder matches repo
    for (const repo of repoTokens) {
      if (gitRemoteLower.includes(repo) && relatedText.includes(repo)) {
        score += 55;
        reasons.push(`git远程仓匹配关联仓库 ${repo}`);
        break;
      }
      if (wsLower.includes(repo) && relatedText.includes(repo)) {
        score += 50;
        reasons.push(`工作区文件夹匹配关联仓库 ${repo}`);
        break;
      }
    }

    const cleanReqTitle = req.title.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
    if (cleanReqTitle.length >= 4) {
      const seg = cleanReqTitle.slice(0, Math.min(8, cleanReqTitle.length));
      if (titleLower.includes(seg) || msgLower.includes(seg)) {
        score += 45;
        reasons.push('会话内容匹配需求主题');
      }
    }

    if (score >= 45) {
      suggestions.push(
        Object.freeze({
          kind: 'requirement',
          id: req.id,
          requirementId: req.id,
          title: req.title,
          state: req.lifecycle,
          confidence: score >= 85 ? 'high' : 'medium',
          score,
          reasons: Object.freeze(reasons)
        })
      );
    }

    for (const phase of req.phases) {
      for (const task of phase.tasks) {
        const tReasons: string[] = [];
        let tScore = 0;
        if (gitBranchLower && containsEntityKey(gitBranchLower, task.id)) {
          tScore += 115;
          tReasons.push(`git分支「${git.branch}」直接命中任务编号 ${task.id}`);
        }
        if (containsEntityKey(titleLower, task.id)) {
          tScore += 105;
          tReasons.push(`会话标题命中任务编号 ${task.id}`);
        }
        if (containsEntityKey(msgLower, task.id)) {
          tScore += 95;
          tReasons.push(`会话消息提及任务编号 ${task.id}`);
        }
        if (tScore === 0 && task.reference?.number) {
          if (gitBranchLower && containsEntityKey(gitBranchLower, task.reference.number)) {
            tScore += 105;
            tReasons.push(`git分支「${git.branch}」命中任务引用号 ${task.reference.number}`);
          } else if (containsEntityKey(titleLower, task.reference.number)) {
            tScore += 95;
            tReasons.push(`会话标题命中任务引用号 ${task.reference.number}`);
          }
        }
        if (tScore >= 85) {
          suggestions.push(
            Object.freeze({
              kind: 'task',
              id: task.id,
              requirementId: req.id,
              title: task.title,
              state: task.state,
              confidence: 'high',
              score: tScore,
              reasons: Object.freeze(tReasons)
            })
          );
        }
      }
    }
  }

  // First-class standalone tasks recognition
  for (const st of snapshot.standaloneTasks ?? []) {
    const sReasons: string[] = [];
    let sScore = 0;
    if (gitBranchLower && containsEntityKey(gitBranchLower, st.id)) {
      sScore += 115;
      sReasons.push(`git分支「${git.branch}」命中独立任务 ${st.id}`);
    }
    if (containsEntityKey(titleLower, st.id)) {
      sScore += 105;
      sReasons.push(`会话标题命中独立任务 ${st.id}`);
    }
    if (containsEntityKey(msgLower, st.id)) {
      sScore += 95;
      sReasons.push(`会话消息提及独立任务 ${st.id}`);
    }
    if (sScore >= 85) {
      suggestions.push(
        Object.freeze({
          kind: 'task',
          id: st.id,
          requirementId: st.id,
          standalone: true,
          title: st.title,
          state: st.state,
          confidence: 'high',
          score: sScore,
          reasons: Object.freeze(sReasons)
        })
      );
    }
  }

  suggestions.sort((a, b) => (b.score - a.score) || a.id.localeCompare(b.id));
  return Object.freeze(suggestions);
}

/**
 * Pure DD07 session binding state machine transition helper.
 * Enforces `MAX_LINKS_PER_SESSION`, idempotent replay detection, and the DD07
 * invariant that clearing/detaching the primary target never silently promotes
 * a secondary peer link.
 */
export function createSessionBindingTransition(
  input: SessionBindingTransitionInput
): SessionBindingTransitionResult {
  const maxLinks = Math.max(1, Math.floor(input.maxLinks ?? MAX_LINKS_PER_SESSION));
  const current = input.currentLinks;

  if (input.action === 'discard') {
    const retained = current
      .filter(link => input.isTargetResolvable(link))
      .map(link => Object.freeze({ ...link }));
    const replayed = retained.length === current.length;
    const primaryLink = retained.find(l => l.primary);
    return Object.freeze({
      ok: true,
      links: Object.freeze(retained),
      ...(primaryLink ? { primaryLink } : {}),
      replayed,
      revision: replayed ? input.currentRevision : input.currentRevision + 1,
      status: retained.length === 0 ? 'detached' : primaryLink ? 'bound' : 'cleared',
      ...(!replayed ? { appliedEffect: 'discarded-stale' as const } : {})
    });
  }

  const target = input.target;
  if (!target) {
    return Object.freeze({ ok: false, reason: 'missing-target' });
  }

  const existingIndex = current.findIndex(l => sameBusinessTarget(l, target));
  const existing = existingIndex >= 0 ? current[existingIndex] : undefined;
  const effect = transition(input.action, existing !== undefined, existing?.primary === true);

  if (input.action === 'attach' || input.action === 'focus') {
    if (!input.isTargetResolvable(target)) {
      return Object.freeze({ ok: false, reason: 'target-not-found' });
    }
    if (!existing && current.length >= maxLinks) {
      return Object.freeze({ ok: false, reason: 'limit-exceeded' });
    }
    if (effect === undefined) {
      const primaryLink = current.find(l => l.primary);
      return Object.freeze({
        ok: true,
        links: Object.freeze(current.map(l => Object.freeze({ ...l }))),
        ...(primaryLink ? { primaryLink } : {}),
        replayed: true,
        revision: input.currentRevision,
        status: 'bound'
      });
    }

    const nextLinks: StoredSessionLink[] = current.map((l, idx) =>
      Object.freeze({
        ...l,
        primary: input.action === 'focus' ? idx === existingIndex : l.primary
      })
    );

    if (!existing) {
      nextLinks.push(
        Object.freeze({
          kind: target.kind,
          id: target.id,
          requirementId: target.requirementId,
          primary: input.action === 'focus'
        })
      );
    }

    const primaryLink = nextLinks.find(l => l.primary);
    return Object.freeze({
      ok: true,
      links: Object.freeze(nextLinks),
      ...(primaryLink ? { primaryLink } : {}),
      replayed: false,
      revision: input.currentRevision + 1,
      status: 'bound',
      appliedEffect: effect
    });
  }

  if (input.action === 'clear') {
    if (effect === undefined) {
      const primaryLink = current.find(l => l.primary);
      return Object.freeze({
        ok: true,
        links: Object.freeze(current.map(l => Object.freeze({ ...l }))),
        ...(primaryLink ? { primaryLink } : {}),
        replayed: true,
        revision: input.currentRevision,
        status: current.length === 0 ? 'detached' : primaryLink ? 'bound' : 'cleared'
      });
    }
    const nextLinks = current.map((l, idx) =>
      Object.freeze({
        ...l,
        primary: idx === existingIndex ? false : l.primary
      })
    );
    return Object.freeze({
      ok: true,
      links: Object.freeze(nextLinks),
      replayed: false,
      revision: input.currentRevision + 1,
      status: 'cleared',
      appliedEffect: effect
    });
  }

  if (input.action === 'detach') {
    if (effect === undefined) {
      const primaryLink = current.find(l => l.primary);
      return Object.freeze({
        ok: true,
        links: Object.freeze(current.map(l => Object.freeze({ ...l }))),
        ...(primaryLink ? { primaryLink } : {}),
        replayed: true,
        revision: input.currentRevision,
        status: current.length === 0 ? 'detached' : primaryLink ? 'bound' : 'cleared'
      });
    }
    const nextLinks = current
      .filter((_, idx) => idx !== existingIndex)
      .map(l => Object.freeze({ ...l }));
    const primaryLink = nextLinks.find(l => l.primary);
    return Object.freeze({
      ok: true,
      links: Object.freeze(nextLinks),
      ...(primaryLink ? { primaryLink } : {}),
      replayed: false,
      revision: input.currentRevision + 1,
      status: nextLinks.length === 0 ? 'detached' : primaryLink ? 'bound' : 'cleared',
      appliedEffect: effect
    });
  }

  return Object.freeze({ ok: false, reason: 'unsupported-action' });
}
