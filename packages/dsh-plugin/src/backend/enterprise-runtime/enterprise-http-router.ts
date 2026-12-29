// Authenticated `/__worknerve_enterprise/*` HTTP/SSE Router (ADR-0005).
// Resolves `subject` explicitly per request (`resolveRequestSubject`) to eliminate
// closure-global `activeSubject` races, and contains ZERO empty `catch {}` blocks.

import { findForbiddenSecretPath, type AdapterValidationReport, type CustomLayerFilter, type CustomLayerPresentation, type CustomLayerSpec, type ProposalEnvelope, type SourceTopologyInstance, type TrustedAssetPackageManifest, type WorkshopWorkspaceRecord } from '@worknerve/contracts/adapter-sdk';
import type { NextGenHostArtifact } from '@worknerve/contracts/nextgen';
import { computeManifestDigest, type PersistentAdapterFoundation, type SubjectGrantInfo, type SubmitBusinessFeedbackInput, type UnifiedBusinessContextService } from '@worknerve/core/structure';
import {
  FORBIDDEN_APPROVER_RE,
  type CandidateProbeAuthMode,
  type CandidateProbeCredentialEntry,
  type createEnterpriseAssetLifecycle,
  type GitPullAuthOptions,
  type PullSourceKind
} from './asset-lifecycle.ts';
import {
  admitOwner,
  attachAuthorizedSseStream,
  readJsonBounded,
  verifyOriginAndCsrf
} from './http-auth-middleware.ts';
import type { HostFsOps, HostPathOps, SourceReachabilityEntry } from './local-auth-detector.ts';
import type { createEnterpriseSyncRunner } from './sync-runner.ts';

export const enterpriseBasePath = '/__worknerve_enterprise';
export const SAFE_SUBJECT_RE = /^[A-Za-z0-9._:@-]{1,64}$/;
export type PersonalLayerHttpSummaryItem = Readonly<{
  layerId: string;
  title: string;
  description?: string;
  presentation: CustomLayerPresentation;
  defaultVisible: boolean;
  order: number;
  filter: CustomLayerFilter;
  spec: CustomLayerSpec;
  hitCount: number;
  sampleTitles: readonly string[];
}>;
export type { CandidateProbeAuthMode, CandidateProbeCredentialEntry };

export type CredentialPromptField = Readonly<{
  key: string;
  label: string;
  kind?: 'text' | 'secret' | 'url';
  placeholder?: string;
  required?: boolean;
  defaultValue?: string;
}>;
export type CredentialPromptPayload = Readonly<{
  requestId: string;
  promptId?: string;
  sourceInstanceId: string;
  label: string;
  pluginId: string;
  authMode: string;
  authChannel: string;
  allowedHosts: readonly string[];
  reason?: string;
  isCandidateProbe?: boolean;
  originHost?: string;
  platformHint?: string;
  placeholder?: string;
  fields?: readonly CredentialPromptField[];
  allowBrowserFallback?: boolean;
  browserLoginUrl?: string;
}>;
export type ApprovalRequestPayload = Readonly<{ type: 'approval-request'; approvalId: string; packageId: string; packageVersion: string; digest: string; validationReport?: AdapterValidationReport; topologyCount: number; standardsCount: number; customModulesCount: number; limitations: readonly string[] }>;
export type EnterpriseBridgeEvent =
  | Readonly<{
      kind: 'data-changed' | 'layers-changed' | 'granted' | 'revoked' | 'subject-switched' | 'viewer-identity-changed';
      subject: string;
    }>
  | Readonly<{ kind: 'seen'; subject: string; receipt: string }>
  | Readonly<{ kind: 'credential-request'; subject: string; prompt: CredentialPromptPayload }>
  | Readonly<{ kind: 'credential-resolved'; subject: string; requestId: string }>
  | Readonly<{ kind: 'approval-request'; subject: string; request: ApprovalRequestPayload }>
  | Readonly<{
      kind: 'approval-resolved';
      subject: string;
      approvalId: string;
      approved: boolean;
      decision?: 'approved' | 'rejected' | 'superseded' | 'expired';
    }>
  | Readonly<{
      kind: 'publish-gate';
      subject: string;
      proposal: ProposalEnvelope<any>;
    }>
  | Readonly<{
      kind: 'publish-gate-resolved';
      subject: string;
      proposalId: string;
      approved: boolean;
      cancelled: boolean;
    }>;

export type ViewerIdentityCandidateHttpItem = Readonly<{
  id: string;
  name: string;
  role?: string;
}>;

export type ViewerIdentityHttpPayload = Readonly<{
  matched: boolean;
  confirmed: boolean;
  currentPersonId?: string;
  currentDisplayName?: string;
  candidates: readonly ViewerIdentityCandidateHttpItem[];
}>;

export type EverydayAnomalyFeedbackCategory =
  | 'wrong-status'
  | 'missing-item'
  | 'wrong-link'
  | 'stale-data'
  | 'other';

export type EverydayFeedbackReportHttpInput = Readonly<{
  targetKind: string;
  targetId: string;
  targetTitle?: string;
  category: EverydayAnomalyFeedbackCategory;
  summary: string;
  sourceName?: string;
}>;

export type EverydayFeedbackReportHttpResult =
  | Readonly<{ ok: true; feedbackId: string; copyableSummary: string }>
  | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }>;

export type NetworkRecoveryHttpResult =
  | Readonly<{
      ok: true;
      reachability: Readonly<Record<string, SourceReachabilityEntry>>;
      recoveredSourceIds: readonly string[];
    }>
  | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }>;

export type ResetLocalDataHttpResult = Readonly<{
  ok: true;
  reset: true;
  clearedCredentials: number;
  clearedEntities: number;
  clearedLayers: number;
  clearedBrowserProfile: boolean;
}>;
export type PendingApprovalEntry = {
  subject?: string;
  request: ApprovalRequestPayload; manifest: TrustedAssetPackageManifest; manifestPath?: string; workspaceCwd?: string;
  customModulesSource?: Readonly<Record<string, string>>; validationReport?: AdapterValidationReport;
  resolve: (result: Readonly<{ ok: boolean; approved: boolean; packaged?: unknown; reason?: string }>) => void;
  timer: ReturnType<typeof setTimeout>;
};
export type WorkshopRepoCandidateSummary = Readonly<{
  workspaceId: string;
  title: string;
  cwd: string;
  reason: string;
  packageId?: string;
}>;
export type WorkshopBoundWorkspaceSummary = WorkshopWorkspaceRecord & Readonly<{
  cwd?: string;
  workspaceId?: string;
}>;
export type WorkshopWorkspacesHttpPayload = Readonly<{
  ok: true;
  workshopPluginActive: boolean;
  defaultWorkspaceDir: string;
  boundWorkspaces: readonly WorkshopBoundWorkspaceSummary[];
  candidates: readonly WorkshopRepoCandidateSummary[];
}>;
export type WorkshopWorkflowSummaryHttpPayload = Readonly<{
  stage: string;
  stepNumber: number;
  totalSteps: 6;
  stageLabel: string;
  hasProgress: boolean;
}>;
export type WorkshopWorkflowHttpPayload =
  | Readonly<{ ok: true; status: 'ok'; trusted: false; workflow: null }>
  | Readonly<{
      ok: true;
      status: 'ok';
      trusted: true;
      workspaceId?: string;
      cwd: string;
      installed: boolean;
      workflow: Readonly<Record<string, unknown>>;
    }>;

const asRecord = (v: unknown): Readonly<Record<string, unknown>> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Readonly<Record<string, unknown>>) : undefined;
const asNonEmptyString = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;

export function parseSeenReceiptSpec(body: Readonly<Record<string, unknown>>): Readonly<{ targetKey: string; revision?: number; receipt: string }> | undefined {
  const directKey = asNonEmptyString(body.targetKey);
  const directRev = typeof body.revision === 'number' && Number.isFinite(body.revision) ? Math.floor(body.revision) : undefined;
  if (directKey) {
    return Object.freeze({
      targetKey: directKey,
      ...(directRev !== undefined ? { revision: directRev } : {}),
      receipt: directRev !== undefined ? `${directKey}@${directRev}` : directKey
    });
  }
  const rawReceipt = asNonEmptyString(body.receipt);
  if (!rawReceipt) return undefined;
  const atMatch = /^(.+)@(\d+)$/.exec(rawReceipt);
  if (atMatch) {
    return Object.freeze({ targetKey: atMatch[1]!.trim(), revision: Number(atMatch[2]), receipt: rawReceipt });
  }
  return Object.freeze({ targetKey: rawReceipt, receipt: rawReceipt });
}

export function resolveRequestSubject(
  request: any,
  body: Readonly<Record<string, unknown>> | undefined,
  defaultSubject: string
): string {
  const fromBody = asNonEmptyString(body?.subject);
  if (fromBody && SAFE_SUBJECT_RE.test(fromBody)) return fromBody;
  const fromHeader = asNonEmptyString(request?.headers?.['x-worknerve-subject']);
  if (fromHeader && SAFE_SUBJECT_RE.test(fromHeader)) return fromHeader;
  try {
    const reqUrl = new URL(request?.url ?? '/', 'http://127.0.0.1');
    const fromQuery = asNonEmptyString(reqUrl.searchParams.get('subject'));
    if (fromQuery && SAFE_SUBJECT_RE.test(fromQuery)) return fromQuery;
  } catch (err) {
    void err; // malformed relative request.url falls back safely to defaultSubject
  }
  return defaultSubject;
}

function renderOwnerConsoleHtml(): string {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>WorkNerve 企业工作坊 · 可信本地运维台</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;margin:20px;background:#0f172a;color:#e2e8f0}h1{font-size:20px;margin:0 0 8px}.sub{color:#94a3b8;font-size:13px;margin-bottom:18px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:16px}.card{background:#1e2330;border:1px solid #334155;border-radius:10px;padding:14px}.card h2{font-size:15px;margin:0 0 10px;color:#38bdf8}input,button{font:inherit;font-size:13px;border-radius:6px;padding:6px 10px}input{background:#0f172a;color:#f8fafc;border:1px solid #475569}button{background:#2563eb;color:#fff;border:none;cursor:pointer}button.sec{background:#334155}button.danger{background:#dc2626}.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:6px 0}.item{border-top:1px solid #334155;padding:8px 0;font-size:13px}.badge{display:inline-block;padding:2px 6px;border-radius:4px;font-size:11px;background:#334155}.badge.ok{background:#166534}.badge.warn{background:#92400e}.badge.err{background:#991b1b}pre{background:#020617;padding:10px;border-radius:6px;overflow:auto;max-height:220px;font-size:12px}</style></head>
<body><h1>WorkNerve 企业工作坊 · 可信本地审批与凭据台</h1>
<div class="sub">仅对本机 Owner 开放 · 所有凭据直存独立 SQLite · 批准安装自动热生效，无需重启 DSH</div>
<div class="row"><button id="btn-refresh" class="sec">刷新状态</button><button id="btn-check">实时探测 Check</button><button id="btn-sync">立即只读同步 Sync</button><button id="btn-grant" class="sec">授权当前主体</button><button id="btn-revoke" class="danger">立即撤销授权</button><span style="margin-left:auto">后台增量同步(秒, 0=关): <input id="sched-sec" type="number" min="0" value="0" style="width:72px"/> <button id="btn-sched" class="sec">应用调度</button></span></div>
<div class="grid"><section class="card"><h2>1. 工作坊待审批候选包</h2><div class="row">审批人：<input id="approver" value="owner-local"/></div><div id="candidates">加载中...</div></section><section class="card"><h2>2. 本地凭据绑定与 Auth-B 一键续期</h2><div id="onboarding">加载中...</div></section><section class="card"><h2>3. 自定义工作台图层</h2><div id="layers">加载中...</div></section><section class="card"><h2>4. 实时状态与操作回执</h2><pre id="out">准备就绪</pre></section></div>
<script>
const BASE=${JSON.stringify(enterpriseBasePath)},out=document.getElementById('out');
const getJson=p=>fetch(BASE+p,{credentials:'same-origin'}).then(r=>r.json());
async function postOwner(p,b){const r=await fetch(BASE+'/owner'+p,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-worknerve-owner-action':'1'},body:JSON.stringify(b||{})});const d=await r.json();out.textContent=JSON.stringify(d,null,2);await refreshAll();return d;}
async function refreshAll(){const [st,met,ob,ly]=await Promise.all([getJson('/status'),getJson('/metrics'),getJson('/onboarding'),getJson('/layers')]);document.getElementById('sched-sec').value=st.syncSchedule?.intervalSec??0;const candEl=document.getElementById('candidates'),arts=met.metrics?.producedArtifacts??[];candEl.innerHTML=arts.length===0?'<div class="item">暂无工作坊新产出的候选包</div>':'';for(const a of arts){const div=document.createElement('div');div.className='item';div.innerHTML='<div><b>'+a.packageId+'@'+a.packageVersion+'</b></div><div style="font-size:11px;color:#94a3b8;word-break:break-all">'+a.digest+'</div>';const row=document.createElement('div');row.className='row';const b1=document.createElement('button');b1.className='sec';b1.textContent='试跑预览';b1.onclick=()=>postOwner('/preview-candidate',{manifestPath:a.manifestPath});const b2=document.createElement('button');b2.textContent='批准并热安装';b2.onclick=()=>postOwner('/approve-install',{manifestPath:a.manifestPath,approvedDigest:a.digest,approvedBy:document.getElementById('approver').value});row.append(b1,b2);div.append(row);candEl.append(div);}
const obEl=document.getElementById('onboarding'),items=ob.ok?(ob.checklist?.items??[]):[],exp=new Set(st.syncSchedule?.expiredAuthSources??[]);obEl.innerHTML=items.length===0?'<div class="item">尚未安装企业基板</div>':'';for(const it of items){const div=document.createElement('div');div.className='item';div.innerHTML='<b>'+it.sourceInstanceId+'</b> <span class="badge '+(it.status==='ready'?'ok':'warn')+'">'+it.authChannel+'/'+it.status+'</span>'+(exp.has(it.sourceInstanceId)?' <span class="badge err">会话已过期</span>':'');const row=document.createElement('div');row.className='row';if(it.authChannel==='Auth-A'){const inp=document.createElement('input');inp.type='password';inp.placeholder='输入个人 Token (仅存本地)';const btn=document.createElement('button');btn.textContent='保存 Token';btn.onclick=()=>postOwner('/credential',{sourceInstanceId:it.sourceInstanceId,mode:'token',secret:inp.value});row.append(inp,btn);}else if(it.authChannel==='Auth-B'){const btn=document.createElement('button');btn.textContent='拉起浏览器重新登录续期 Cookie';btn.onclick=()=>postOwner('/renew-cookie',{sourceInstanceId:it.sourceInstanceId,headed:true});row.append(btn);}div.append(row);obEl.append(div);}
const lyEl=document.getElementById('layers'),layers=ly.ok?(ly.layers??[]):[];lyEl.innerHTML=layers.length===0?'<div class="item">暂无图层数据</div>':'';for(const l of layers){const div=document.createElement('div');div.className='item';div.innerHTML='<b>'+l.title+'</b> <span class="badge">'+l.scope+'/'+l.presentation+'</span> · 命中 <b>'+l.itemCount+'</b> 项';lyEl.append(div);}}
document.getElementById('btn-refresh').onclick=refreshAll;document.getElementById('btn-check').onclick=()=>postOwner('/check',{});document.getElementById('btn-sync').onclick=()=>postOwner('/sync',{});document.getElementById('btn-grant').onclick=()=>postOwner('/grant',{});document.getElementById('btn-revoke').onclick=()=>postOwner('/revoke',{});document.getElementById('btn-sched').onclick=()=>postOwner('/schedule',{intervalSec:Number(document.getElementById('sched-sec').value)||0});refreshAll();
</script></body></html>`;
}

export type WorkshopHeadlessAuthBridgePort = Readonly<{
  executeHeadlessFormLogin: (input: Readonly<{
    url: string;
    fields?: Readonly<Record<string, string>>;
    otpCode?: string;
    timeoutMs?: number;
  }>) => Promise<Readonly<
    | {
        ok: true;
        cookieHeader: string;
        expiresAt: string;
        finalUrl: string;
        cookiesByHost?: Readonly<Record<string, Readonly<{ cookieHeader: string; expiresAt: string }>>>;
      }
    | { ok: false; requiresVisibleBrowser: boolean; reason: string; finalUrl?: string }
  >>;
  captureLoginQrCode: (input: Readonly<{
    url: string;
    timeoutMs?: number;
    sessionKey?: string;
    ttlMs?: number;
    onAuthenticated?: (payload: Readonly<{ cookieHeader: string; expiresAt: string; finalUrl: string }>) => Promise<void> | void;
    onExpired?: (reason: string) => void;
  }>) => Promise<Readonly<
    | { ok: true; qrDataUrl: string; expiresAt: string; refreshToken: string; finalUrl?: string; liveSessionKey?: string }
    | { ok: false; requiresVisibleBrowser: boolean; reason: string; message?: string }
  >>;
  cancelQrSession?: (sessionKey: string, reason?: string) => Promise<boolean> | boolean;
  cancelQrSessionsForSubject?: (subject: string, reason?: string) => Promise<number> | number;
  cancelAllQrSessions?: (reason?: string) => Promise<number> | number;
}>;

export type PublishGateHttpPort = Readonly<{
  proposePublish: (input: Readonly<{
    subject: string;
    authGeneration: number;
    spaceId?: string;
    sessionId?: string;
    repoDir: string;
    remoteUrl: string;
    projectPath: string;
    mode: 'create-and-push' | 'branch-and-mr';
    branchName: string;
    targetBranch: string;
    version: string;
    validationReport?: AdapterValidationReport;
  }>) => Promise<
    | Readonly<{ ok: true; proposal: ProposalEnvelope<any> }>
    | Readonly<{ ok: false; status?: number; error: Readonly<{ code: string; message: string; file?: string }> }>
  >;
  confirmPublish: (input: Readonly<{
    proposalId: string;
    subject: string;
    authGeneration: number;
    confirmedByHuman: string;
    payloadHash?: string;
    token?: string;
  }>) => Promise<
    | Readonly<{ ok: true; remoteUrl: string; pullUrl: string; version: string; mrUrl?: string; confirmedBy?: string; manifestDigest?: string }>
    | Readonly<{ ok: false; status?: number; error: Readonly<{ code: string; message: string }> }>
  >;
  cancelPublish?: (input: Readonly<{
    proposalId: string;
    subject: string;
  }>) =>
    | Readonly<{ ok: true; cancelled: true; proposalId: string }>
    | Readonly<{ ok: false; status?: number; error: Readonly<{ code: string; message: string }> }>
    | Promise<
        | Readonly<{ ok: true; cancelled: true; proposalId: string }>
        | Readonly<{ ok: false; status?: number; error: Readonly<{ code: string; message: string }> }>
      >;
}>;

export type EnterpriseHttpRouterDeps = Readonly<{
  foundation: PersistentAdapterFoundation; businessContext: UnifiedBusinessContextService;
  lifecycle: ReturnType<typeof createEnterpriseAssetLifecycle>; syncRunner: ReturnType<typeof createEnterpriseSyncRunner>;
  topologyBySource: ReadonlyMap<string, SourceTopologyInstance>; artifactOutputDir: string; fsOps: HostFsOps; pathOps: HostPathOps;
  getDefaultSubject: () => string; setDefaultSubject: (subject: string) => void; addKnownSubject: (subject: string) => void;
  listAvailableSubjects: () => readonly string[]; getActiveGrant: (subject: string) => SubjectGrantInfo | undefined;
  isWorkshopActive: () => boolean; getActiveToolNames: () => readonly string[];
  getSkillsInfo: () => Readonly<{ verified: boolean; skills: readonly Readonly<{ name: string; description: string; [k: string]: unknown }>[]; errors: readonly string[] }>;
  getBaseTemplate: () => unknown; buildStatusPayload: (subject: string) => Readonly<Record<string, unknown>>;
  buildOnboardingPayload: (subject: string) => any; readAuthorizedAssets: (subject: string) => any;
  readAuthorizedGraph: (subject: string) => any; readAuthorizedLayers: (subject: string) => any;
  listHostArtifacts: (subject: string) => readonly NextGenHostArtifact[];
  recordSeenReceipt: (subject: string, targetKey: string, revision?: number, receipt?: string) => Readonly<{ ok: boolean; seenRevision?: number; error?: string }>;
  checkTopologyReachability: (opts?: Readonly<{ force?: boolean }>) => Promise<Readonly<Record<string, SourceReachabilityEntry>>>;
  handleOperatorCommand: (cmd: string, payload: unknown) => Promise<any>; leaveSpaceAsync: (subject: string) => Promise<void>;
  applyStagedSetupCandidate: (params: Readonly<{
    candidateDigest: string;
    subject?: string;
    editedUrls?: Readonly<Record<string, string>>;
    enterpriseName?: string;
  }>) => Promise<Readonly<{ ok: true; [k: string]: unknown }> | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }>>;
  listWorkshopWorkspacesPayload: () => WorkshopWorkspacesHttpPayload;
  openWorkshopWorkspace: (input: Readonly<{ workspaceId?: string; cwd?: string }>) => Promise<
    | Readonly<{ ok: true; workspaceId: string; title: string; cwd: string; created: boolean }>
    | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }>
  >;
  bindWorkshopWorkspace: (input: Readonly<{ workspaceId?: string; cwd?: string; label?: string; writeMarker?: boolean }>) => Promise<
    | Readonly<{ ok: true; workspace: WorkshopWorkspaceRecord; workspaceId?: string }>
    | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }>
  >;
  getCapabilitiesWorkshopWorkflow: (subject: string) => WorkshopWorkflowSummaryHttpPayload | null;
  getWorkshopWorkflowPayload: (input: Readonly<{ cwd?: string; workspaceId?: string; subject: string }>) => WorkshopWorkflowHttpPayload;
  mutateWorkshopWorkflowPayload: (input: Readonly<{
    cwd?: string;
    workspaceId?: string;
    action: 'rewind' | 'reset';
    targetStage?: string;
    note?: string;
    subject: string;
  }>) =>
    | Readonly<{ ok: true; payload: WorkshopWorkflowHttpPayload }>
    | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }>;
  onAdapterApprovedAndInstalled?: (params: Readonly<{
    manifest: TrustedAssetPackageManifest;
    workspaceCwd?: string;
    subject: string;
  }>) => void;
  listPersonalLayersForSubject: (subject: string) =>
    | Readonly<{ ok: true; layers: readonly PersonalLayerHttpSummaryItem[] }>
    | Readonly<{ ok: false; error: Readonly<{ code: string; message?: string }> }>;
  previewPersonalLayerForSubject: (subject: string, spec: CustomLayerSpec) =>
    | Readonly<{ ok: true; layerId: string; title: string; spec: CustomLayerSpec; hitCount: number; sampleTitles: readonly string[] }>
    | Readonly<{ ok: false; error: Readonly<{ code: string; message?: string }> }>;
  savePersonalLayerForSubject: (subject: string, spec: CustomLayerSpec) =>
    | Readonly<{ ok: true; layer: PersonalLayerHttpSummaryItem; hitCount: number; sampleTitles: readonly string[] }>
    | Readonly<{ ok: false; error: Readonly<{ code: string; message?: string }> }>;
  deletePersonalLayerForSubject: (subject: string, layerId: string) =>
    | Readonly<{ ok: true; layerId: string; deleted: boolean }>
    | Readonly<{ ok: false; error: Readonly<{ code: string; message?: string }> }>;
  buildViewerIdentityPayload: (subject: string) => ViewerIdentityHttpPayload;
  setViewerIdentityForSubject: (
    subject: string,
    personId: string | null
  ) =>
    | Readonly<{ ok: true; viewerIdentity: ViewerIdentityHttpPayload }>
    | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }>;
  recoverNetworkForSubject: (subject: string) => Promise<NetworkRecoveryHttpResult>;
  submitEverydayFeedbackReport: (
    subject: string,
    input: EverydayFeedbackReportHttpInput
  ) => EverydayFeedbackReportHttpResult;
  resetLocalDataForSubject: (subject: string) => Promise<ResetLocalDataHttpResult>;
  storeCandidateProbeCredential: (
    subject: string,
    input: Readonly<{
      promptId?: string;
      originHost: string;
      label?: string;
      platformHint?: string;
      authMode?: CandidateProbeAuthMode;
      secretValue?: string;
      fields?: Readonly<Record<string, string>>;
      expiresAt?: string;
    }>
  ) =>
    | Readonly<{ ok: true; originHost: string; authMode: CandidateProbeAuthMode; configured: true; configuredFields?: readonly string[] }>
    | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }>;
  snapshotMetrics: () => Readonly<Record<string, unknown>>;
  pendingCredentialPrompts: ReadonlyMap<string, { subject?: string; prompt: CredentialPromptPayload }>;
  pendingApprovalRequests: Map<string, PendingApprovalEntry>;
  resolvePendingCredentialPrompt: (requestId: string | undefined, sourceInstanceId: string, outcome: Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>) => boolean;
  publishGate?: PublishGateHttpPort;
  getPublishGate?: () => PublishGateHttpPort | undefined;
  getWorkshopAuthBridge?: () => WorkshopHeadlessAuthBridgePort | undefined;
  recordCapturedLocalCookie?: (
    subject: string,
    host: string,
    cookie: Readonly<{ cookieHeader: string; expiresAt: string }>
  ) => void;
  bridgeListeners: Set<(event: EnterpriseBridgeEvent) => void>;
  notifyBridge: (event: EnterpriseBridgeEvent) => void;
  notifyBridgeEvent?: (event: EnterpriseBridgeEvent) => void;
  logError: (context: string, err: unknown) => void;
}>;

export function registerEnterpriseHttpRoutes(ctx: any, deps: EnterpriseHttpRouterDeps): void {
  const admit = (request: any) => admitOwner(ctx, request, deps.logError);
  const emitBridgeEvent = (event: EnterpriseBridgeEvent): void => {
    deps.notifyBridge(event);
    if (deps.notifyBridgeEvent && deps.notifyBridgeEvent !== deps.notifyBridge) {
      deps.notifyBridgeEvent(event);
    }
  };

  const resolvePortalCredentialContext = (
    body: Readonly<Record<string, unknown>>,
    subject: string,
    requestId: string | undefined,
    sourceInstanceId: string | undefined
  ): Readonly<{ portalUrl?: string; isBrowserSessionTarget: boolean }> => {
    const explicitPortalUrl =
      asNonEmptyString(body.portalUrl) ?? asNonEmptyString(body.loginUrl) ?? asNonEmptyString(body.url);
    let portalUrl = explicitPortalUrl;
    let matchedPrompt: CredentialPromptPayload | undefined;
    if (requestId) {
      const pending = deps.pendingCredentialPrompts.get(requestId);
      if (pending && (!pending.subject || pending.subject === subject)) {
        matchedPrompt = pending.prompt;
      }
    }
    if (!matchedPrompt && sourceInstanceId) {
      for (const entry of deps.pendingCredentialPrompts.values()) {
        if (entry.subject && entry.subject !== subject) continue;
        if (entry.prompt.sourceInstanceId === sourceInstanceId) {
          matchedPrompt = entry.prompt;
          break;
        }
      }
    }
    if (!portalUrl && matchedPrompt) {
      portalUrl =
        matchedPrompt.browserLoginUrl ??
        (matchedPrompt.originHost
          ? (/^https?:\/\//i.test(matchedPrompt.originHost) ? matchedPrompt.originHost : `https://${matchedPrompt.originHost}`)
          : undefined);
    }
    const inst = sourceInstanceId ? deps.topologyBySource.get(sourceInstanceId) : undefined;
    if (!portalUrl && inst) {
      const scopeCfg = asRecord(inst.scopeConfig);
      portalUrl =
        asNonEmptyString(scopeCfg?.loginUrl) ??
        asNonEmptyString(scopeCfg?.baseUrl) ??
        (inst.allowedHosts[0] ? `https://${inst.allowedHosts[0]}` : undefined);
    }
    const originHost = asNonEmptyString(body.originHost);
    if (!portalUrl && originHost) {
      portalUrl = /^https?:\/\//i.test(originHost) ? originHost : `https://${originHost}`;
    }
    const STATIC_TOKEN_AUTH_MODES = new Set(['token', 'bearer', 'pat', 'api-key', 'basic', 'custom-header']);
    const isStaticTokenSource = Boolean(
      (inst?.authMode && STATIC_TOKEN_AUTH_MODES.has(inst.authMode)) ||
        (matchedPrompt?.authMode && STATIC_TOKEN_AUTH_MODES.has(matchedPrompt.authMode))
    );
    const isBrowserSessionTarget = Boolean(
      (explicitPortalUrl && !isStaticTokenSource) ||
        inst?.authMode === 'browser-session' ||
        matchedPrompt?.authMode === 'browser-session' ||
        matchedPrompt?.authMode === 'form' ||
        matchedPrompt?.authMode === 'web-form' ||
        matchedPrompt?.authMode === 'otp' ||
        matchedPrompt?.authMode === 'username-password' ||
        matchedPrompt?.authMode === 'sso' ||
        matchedPrompt?.authChannel === 'Auth-B' ||
        (matchedPrompt?.browserLoginUrl && !isStaticTokenSource)
    );
    return Object.freeze({ ...(portalUrl ? { portalUrl } : {}), isBrowserSessionTarget });
  };

  function sendJson(response: any, data: object, status = 200): void {
    if (response.destroyed) return;
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(data));
  }

  const readBoundedJsonBody = (request: any, maxBytes = 256 * 1024) => readJsonBounded(request, maxBytes);

  const registerGetRoute = (path: string, handler: (request: any, response: any, subject: string) => Promise<void> | void) => {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact', path,
      handler: async (request: any, response: any) => {
        try {
          const allowed = admit(request);
          if (!allowed.ok) return sendJson(response, { ok: false, code: 'unauthorized' }, allowed.status);
          if (request.method !== 'GET') return sendJson(response, { ok: false, code: 'method-not-allowed' }, 405);
          const subject = resolveRequestSubject(request, undefined, deps.getDefaultSubject());
          await handler(request, response, subject);
        } catch (err) {
          deps.logError(`GET ${path}`, err);
          if (!response.destroyed) sendJson(response, { ok: false, code: 'unavailable', error: err instanceof Error ? err.message : 'unavailable' }, 503);
        }
      }
    }));
  };

  const verifyPostCsrfAndOrigin = (request: any, requireOwnerHeader: boolean) =>
    verifyOriginAndCsrf(request, { requireOwnerHeader, requireCsrfHeader: true });

  const registerPostRoute = (path: string, requireOwnerHeader: boolean, handler: (body: Readonly<Record<string, unknown>>, response: any, subject: string) => Promise<void> | void) => {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact', path,
      handler: async (request: any, response: any) => {
        try {
          const allowed = admit(request);
          if (!allowed.ok) return sendJson(response, { ok: false, code: 'unauthorized' }, allowed.status);
          if (request.method !== 'POST') return sendJson(response, { ok: false, code: 'method-not-allowed' }, 405);
          const csrfCheck = verifyPostCsrfAndOrigin(request, requireOwnerHeader);
          if (!csrfCheck.ok) {
            return sendJson(response, { ok: false, code: 'forbidden', error: csrfCheck.error }, 403);
          }
          const body = await readBoundedJsonBody(request);
          await handler(body, response, resolveRequestSubject(request, body, deps.getDefaultSubject()));
        } catch (err) {
          deps.logError(`POST ${path}`, err);
          if (!response.destroyed) sendJson(response, { ok: false, code: 'invalid-data', error: err instanceof Error ? err.message : 'Request failed' }, 400);
        }
      }
    }));
  };
  const registerEnterprisePostRoute = (path: string, handler: (body: Readonly<Record<string, unknown>>, response: any, subject: string) => Promise<void> | void) => registerPostRoute(path, false, handler);
  const registerOwnerPostRoute = (path: string, handler: (body: Readonly<Record<string, unknown>>, response: any, subject: string) => Promise<void> | void) => registerPostRoute(path, true, handler);

  function buildCapabilitiesHttpPayload(subject: string, reachability: Readonly<Record<string, SourceReachabilityEntry>>) {
    const grant = deps.getActiveGrant(subject);
    const adapterDetails = deps.lifecycle.buildAdapterDetailsPayload();
    const installed = deps.foundation.listInstalledPackages();
    const enterprisePkg = installed.find(p => p.scope === 'enterprise');
    const systemPkgs = installed.filter(p => p.scope === 'system');
    const history = deps.foundation.listAssetHistory();
    const knownBadCount = history.filter(h => h.knownBad || h.revoked).length;
    const canRollback = deps.lifecycle.hasValidRollbackTarget();
    const sourceSyncStates = deps.syncRunner.buildSourceSyncStatesPayload(subject);
    const workshopPluginActive = deps.isWorkshopActive();
    const availableGroupKeys = deps.lifecycle.collectAvailableGroupKeys();
    const quarantines = deps.businessContext.listQuarantines({ includeResolved: false }).map(q => Object.freeze({
      groupKey: q.groupKey, reason: q.reason, status: q.status, quarantinedAt: q.quarantinedAt,
      ...(q.feedbackId ? { feedbackId: q.feedbackId } : {}), ...(q.pendingSince ? { pendingSince: q.pendingSince } : {})
    }));
    const openFeedback = deps.businessContext.listFeedbackRecords({ openOnly: true }).map(f => Object.freeze({
      feedbackId: f.feedbackId, category: f.category, summary: f.summary, status: f.status, createdAt: f.createdAt,
      ...(f.groupKey ? { groupKey: f.groupKey } : {}), ...(f.targetId ? { targetId: f.targetId } : {})
    }));

    const workshopWorkflow = deps.getCapabilitiesWorkshopWorkflow(subject);
    const viewerIdentity = deps.buildViewerIdentityPayload(subject);

    if (!grant) {
      return Object.freeze({
        ok: true, authorized: false, currentSubject: subject, availableSubjects: deps.listAvailableSubjects(),
        workshopPluginActive, canRollback, reachability, sourceSyncStates, availableGroupKeys,
        viewerIdentity,
        openFeedback, perceptionRules: Object.freeze([]), quarantines: Object.freeze(quarantines),
        hostArtifacts: Object.freeze([]), sources: Object.freeze([]),
        ...(workshopWorkflow ? { workshopWorkflow } : {}),
        installation: Object.freeze({
          installed: Boolean(enterprisePkg),
          ...(enterprisePkg ? { enterprise: Object.freeze({ packageId: enterprisePkg.packageId, packageVersion: enterprisePkg.packageVersion, digest: enterprisePkg.digest }) } : {}),
          systemPackages: Object.freeze(systemPkgs.map(s => Object.freeze({ systemId: s.systemId ?? s.slotKey, packageId: s.packageId, packageVersion: s.packageVersion, digest: s.digest })))
        }),
        trust: Object.freeze({
          verified: Boolean(enterprisePkg),
          ...(enterprisePkg ? { digest: enterprisePkg.digest, approvedBy: enterprisePkg.approvedBy, approvedAt: enterprisePkg.approvedAt } : {}),
          knownBadCount, canRollback
        }),
        personalAuth: Object.freeze([]),
        runtimeHealth: Object.freeze({ sources: Object.freeze([]), quarantinedGroups: Object.freeze(quarantines) }),
        personalPerceptionRulesCount: 0, openFeedbackCount: openFeedback.length, adapterDetails
      });
    }

    const capRes = deps.businessContext.capabilities(subject, grant.accessEpoch, grant.generation);
    if (!capRes.ok) {
      return Object.freeze({
        ok: false, authorized: false, currentSubject: subject, availableSubjects: deps.listAvailableSubjects(),
        workshopPluginActive, canRollback, reachability, sourceSyncStates, availableGroupKeys,
        viewerIdentity,
        ...(workshopWorkflow ? { workshopWorkflow } : {}),
        error: capRes.error
      });
    }
    const rulesRes = deps.foundation.listPerceptionRules(subject, grant.accessEpoch, grant.generation);
    const perceptionRules = rulesRes.ok
      ? rulesRes.value.map(r => Object.freeze({
          ruleId: r.ruleId, kind: r.kind, target: r.target, updatedAt: r.confirmedAt,
          ...(r.value !== null ? { value: r.value } : {})
        }))
      : [];
    const expiredSet = new Set(deps.syncRunner.snapshotSyncSchedule().expiredAuthSources);
    const sources = capRes.value.personalAuth.map(pa => {
      const inst = deps.topologyBySource.get(pa.sourceInstanceId);
      const reach = reachability[pa.sourceInstanceId];
      return Object.freeze({
        sourceInstanceId: pa.sourceInstanceId, label: pa.label, pluginId: inst?.pluginId ?? pa.authMode,
        authMode: pa.authMode, status: expiredSet.has(pa.sourceInstanceId) ? ('expired' as const) : pa.status,
        reachable: reach ? reach.reachable : true,
        ...(pa.expiresAt ? { expiresAt: pa.expiresAt } : {}),
        ...(reach?.reason ? { reason: reach.reason } : {})
      });
    });

    return Object.freeze({
      ok: true, authorized: true, ...capRes.value, adapterDetails, currentSubject: subject,
      availableSubjects: deps.listAvailableSubjects(), workshopPluginActive, canRollback,
      reachability, sourceSyncStates, availableGroupKeys,
      viewerIdentity,
      ...(workshopWorkflow ? { workshopWorkflow } : {}),
      openFeedback: Object.freeze(openFeedback),
      perceptionRules: Object.freeze(perceptionRules),
      quarantines: Object.freeze(quarantines),
      hostArtifacts: deps.listHostArtifacts(subject),
      sources: Object.freeze(sources)
    });
  }

  const jsonRoute = (path: string, read: (subject: string) => any, failStatus = 403) =>
    registerGetRoute(path, (_req, res, subject) => {
      const r = read(subject);
      sendJson(res, r.ok ? r : { ok: false, code: r.error.code, error: r.error.message }, r.ok ? 200 : failStatus);
    });
  registerGetRoute(`${enterpriseBasePath}/status`, (_req, res, subject) => sendJson(res, deps.buildStatusPayload(subject), 200));
  registerGetRoute(`${enterpriseBasePath}/skills`, (_req, res) => { const sk = deps.getSkillsInfo(); sendJson(res, { ok: true, verified: sk.verified, skills: sk.skills, errors: sk.errors }, 200); });
  jsonRoute(`${enterpriseBasePath}/assets`, deps.readAuthorizedAssets);
  jsonRoute(`${enterpriseBasePath}/graph`, deps.readAuthorizedGraph);
  jsonRoute(`${enterpriseBasePath}/layers`, deps.readAuthorizedLayers);
  jsonRoute(`${enterpriseBasePath}/onboarding`, deps.buildOnboardingPayload, 404);
  registerGetRoute(`${enterpriseBasePath}/candidates`, async (_req, res) => sendJson(res, { ok: true, artifactOutputDir: deps.artifactOutputDir, candidates: await deps.lifecycle.discoverCandidateManifests() }, 200));
  registerGetRoute(`${enterpriseBasePath}/adapter-details`, (_req, res) => sendJson(res, { ok: true, workshopPluginActive: deps.isWorkshopActive(), installedPluginName: deps.lifecycle.getInstalledPluginName() ?? null, adapter: deps.lifecycle.buildAdapterDetailsPayload(), baseTemplate: deps.getBaseTemplate() }, 200));
  registerGetRoute(`${enterpriseBasePath}/overview`, async (_req, res, subject) => {
    const authorized = Boolean(deps.getActiveGrant(subject));
    const pkg = deps.foundation.assets.getEnterprisePackage();
    const onboarding = authorized ? deps.buildOnboardingPayload(subject) : undefined;
    const layersRes = authorized ? deps.readAuthorizedLayers(subject) : undefined;
    const assetsRes = authorized ? deps.readAuthorizedAssets(subject) : undefined;
    const sched = deps.syncRunner.snapshotSyncSchedule();
    const workshopPluginActive = deps.isWorkshopActive();
    const sk = deps.getSkillsInfo();
    sendJson(res, {
      ok: true, authorized, subject, workshopPluginActive, canRollback: deps.lifecycle.hasValidRollbackTarget(),
      installedPluginName: deps.lifecycle.getInstalledPluginName() ?? null, artifactOutputDir: deps.artifactOutputDir,
      installed: pkg ? { packageId: pkg.manifest.packageId, packageVersion: pkg.manifest.packageVersion, digest: pkg.digest, approvedBy: pkg.approval.approvedBy, approvedAt: pkg.approval.approvedAt, topologyCount: pkg.manifest.topology.length } : null,
      adapterDetails: deps.lifecycle.buildAdapterDetailsPayload(),
      schedule: { intervalSec: sched.intervalSec, ...(sched.lastSyncAt ? { lastSyncAt: sched.lastSyncAt } : {}), ...(sched.lastSyncOk !== undefined ? { lastSyncOk: sched.lastSyncOk } : {}), runCount: sched.runCount, inFlight: sched.inFlight, expiredAuthSources: [...sched.expiredAuthSources] },
      skills: { verified: workshopPluginActive && sk.verified, items: workshopPluginActive ? sk.skills.map(s => ({ name: s.name, description: s.description })) : [] },
      tools: deps.getActiveToolNames(),
      onboarding: onboarding?.ok ? onboarding.checklist.items : [],
      layers: layersRes?.ok ? layersRes.layers.map((l: any) => ({ layerId: l.layerId, title: l.title, scope: l.scope, presentation: l.presentation, itemCount: l.items.length })) : [],
      standards: assetsRes?.ok ? assetsRes.assets.standards.map((s: any) => ({ standardId: s.standard.standardId, category: s.standard.category, title: s.standard.title, rules: s.standard.rules })) : [],
      candidates: await deps.lifecycle.discoverCandidateManifests()
    }, 200);
  });
  const isFresh = (req: any) => { const u = new URL(req.url ?? '/', 'http://127.0.0.1'); return u.searchParams.get('fresh') === '1' || u.searchParams.get('force') === '1'; };
  registerGetRoute(`${enterpriseBasePath}/reachability`, async (req, res) => sendJson(res, { ok: true, reachability: await deps.checkTopologyReachability({ force: isFresh(req) }) }, 200));
  registerGetRoute(`${enterpriseBasePath}/capabilities`, async (req, res, subject) => sendJson(res, buildCapabilitiesHttpPayload(subject, await deps.checkTopologyReachability({ force: isFresh(req) })), 200));
  registerGetRoute(`${enterpriseBasePath}/metrics`, (_req, res) => sendJson(res, { ok: true, metrics: deps.snapshotMetrics() }, 200));
  registerGetRoute(`${enterpriseBasePath}/workshop/workspaces`, (_req, res) => sendJson(res, deps.listWorkshopWorkspacesPayload(), 200));

  const handleGetPersonalLayers = (_req: any, res: any, subject: string) => {
    const listed = deps.listPersonalLayersForSubject(subject);
    if (!listed.ok) {
      return sendJson(res, { ok: false, error: listed.error }, listed.error.code === 'revoked' ? 403 : 400);
    }
    sendJson(res, { ok: true, subject, layers: listed.layers }, 200);
  };

  const handlePostPersonalLayers = async (body: Readonly<Record<string, unknown>>, res: any, subject: string) => {
    const secretHit = findForbiddenSecretPath(body);
    if (secretHit) {
      return sendJson(
        res,
        { ok: false, error: { code: 'invalid-data', message: `Forbidden secret in personal layer payload at ${secretHit}` } },
        400
      );
    }
    const action = asNonEmptyString(body.action) ?? (body.spec || body.layer ? 'save' : undefined);
    if (action === 'preview') {
      const rawSpec = (asRecord(body.spec) ?? asRecord(body.layer)) as unknown as CustomLayerSpec | undefined;
      if (!rawSpec) {
        return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'spec is required for preview' } }, 400);
      }
      const preview = deps.previewPersonalLayerForSubject(subject, rawSpec);
      if (!preview.ok) {
        return sendJson(res, { ok: false, error: preview.error }, preview.error.code === 'revoked' ? 403 : 400);
      }
      return sendJson(res, { ...preview, action: 'preview' as const }, 200);
    }
    if (action === 'save') {
      const rawSpec = (asRecord(body.spec) ?? asRecord(body.layer)) as unknown as CustomLayerSpec | undefined;
      if (!rawSpec) {
        return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'spec is required for save' } }, 400);
      }
      const saved = deps.savePersonalLayerForSubject(subject, rawSpec);
      if (!saved.ok) {
        return sendJson(res, { ok: false, error: saved.error }, saved.error.code === 'revoked' ? 403 : 400);
      }
      return sendJson(res, { ok: true, action: 'save', saved: true, layer: saved.layer, hitCount: saved.hitCount, sampleTitles: saved.sampleTitles }, 200);
    }
    if (action === 'delete') {
      const layerId = asNonEmptyString(body.layerId);
      if (!layerId) {
        return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'layerId is required for delete' } }, 400);
      }
      const deleted = deps.deletePersonalLayerForSubject(subject, layerId);
      if (!deleted.ok) {
        return sendJson(res, { ok: false, error: deleted.error }, deleted.error.code === 'revoked' ? 403 : 400);
      }
      return sendJson(res, { ok: true, action: 'delete', layerId: deleted.layerId, deleted: deleted.deleted }, 200);
    }
    return sendJson(
      res,
      { ok: false, error: { code: 'invalid-data', message: 'action must be "preview", "save", or "delete"' } },
      400
    );
  };

  const registerUnifiedPersonalLayersRoute = (routePath: string) => {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: routePath,
      handler: async (request: any, response: any) => {
        try {
          const allowed = admit(request);
          if (!allowed.ok) return sendJson(response, { ok: false, code: 'unauthorized' }, allowed.status);
          if (request.method === 'GET') {
            const subject = resolveRequestSubject(request, undefined, deps.getDefaultSubject());
            return handleGetPersonalLayers(request, response, subject);
          }
          if (request.method === 'POST') {
            const csrfCheck = verifyPostCsrfAndOrigin(request, false);
            if (!csrfCheck.ok) {
              return sendJson(response, { ok: false, code: 'forbidden', error: csrfCheck.error }, 403);
            }
            const body = await readBoundedJsonBody(request);
            const subject = resolveRequestSubject(request, body, deps.getDefaultSubject());
            return await handlePostPersonalLayers(body, response, subject);
          }
          return sendJson(response, { ok: false, code: 'method-not-allowed' }, 405);
        } catch (err) {
          deps.logError(`${String(request?.method ?? 'HTTP')} ${routePath}`, err);
          const status = request?.method === 'POST' ? 400 : 503;
          const code = request?.method === 'POST' ? 'invalid-data' : 'unavailable';
          if (!response.destroyed) sendJson(response, { ok: false, code, error: err instanceof Error ? err.message : code }, status);
        }
      }
    }));
  };

  registerUnifiedPersonalLayersRoute(`${enterpriseBasePath}/personal-layers`);
  registerUnifiedPersonalLayersRoute('/__worknerve_next/personal-layers');

  registerOwnerPostRoute(`${enterpriseBasePath}/install-from-source`, async (body, res, subject) => {
    const rawKind = asNonEmptyString(body.kind);
    if (rawKind && rawKind !== 'auto' && rawKind !== 'local-dir' && rawKind !== 'git-url' && rawKind !== 'npm-package') {
      return sendJson(
        res,
        { ok: false, error: { code: 'invalid-data', message: 'kind must be "auto", "local-dir", "git-url", or "npm-package"' } },
        400
      );
    }
    const source = asNonEmptyString(body.source);
    const registry = asNonEmptyString(body.registry);
    const expectedDigest = asNonEmptyString(body.expectedDigest);
    const rawApprovedBy = asNonEmptyString(body.approvedBy);
    if (rawApprovedBy && FORBIDDEN_APPROVER_RE.test(rawApprovedBy)) {
      return sendJson(res, { ok: false, error: { code: 'forbidden', message: 'External human owner confirmation is required' } }, 403);
    }
    const rawGitAuth = asRecord(body.gitAuth);
    const gitAuth: GitPullAuthOptions | undefined = rawGitAuth
      ? Object.freeze({
          ...(asNonEmptyString(rawGitAuth.token) ? { token: asNonEmptyString(rawGitAuth.token)! } : {}),
          ...(asNonEmptyString(rawGitAuth.username) ? { username: asNonEmptyString(rawGitAuth.username)! } : {}),
          ...(asNonEmptyString(rawGitAuth.password) ? { password: asNonEmptyString(rawGitAuth.password)! } : {}),
          ...(asNonEmptyString(rawGitAuth.headerName) ? { headerName: asNonEmptyString(rawGitAuth.headerName)! } : {}),
          ...(asNonEmptyString(rawGitAuth.headerValue) ? { headerValue: asNonEmptyString(rawGitAuth.headerValue)! } : {})
        })
      : undefined;
    const outcome = await deps.lifecycle.installFromSource({
      ...(source ? { source } : {}),
      ...(rawKind ? { kind: rawKind as PullSourceKind } : {}),
      ...(registry ? { registry } : {}),
      ...(gitAuth ? { gitAuth } : {}),
      approve: body.approve === true,
      ...(expectedDigest ? { expectedDigest } : {}),
      approvedBy: `owner:${subject}`,
      subject
    });
    if (!outcome.ok) {
      return sendJson(res, { ok: false, error: outcome.error }, outcome.status);
    }
    if ('installed' in outcome && outcome.installed) {
      const activePkg = deps.foundation.assets.getEnterprisePackage();
      if (activePkg) {
        deps.onAdapterApprovedAndInstalled?.({ manifest: activePkg.manifest, subject });
      }
    }
    sendJson(res, outcome, 200);
  });

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${enterpriseBasePath}/workshop/workflow`,
    handler: async (request: any, response: any) => {
      try {
        const allowed = admit(request);
        if (!allowed.ok) return sendJson(response, { ok: false, code: 'unauthorized' }, allowed.status);

        if (request.method === 'GET') {
          const subject = resolveRequestSubject(request, undefined, deps.getDefaultSubject());
          let cwd: string | undefined;
          let workspaceId: string | undefined;
          try {
            const reqUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
            cwd = asNonEmptyString(reqUrl.searchParams.get('cwd'));
            workspaceId = asNonEmptyString(reqUrl.searchParams.get('workspaceId'));
          } catch (err) {
            void err; /* malformed query fails closed below */
          }
          const payload = deps.getWorkshopWorkflowPayload({
            ...(cwd ? { cwd } : {}),
            ...(workspaceId ? { workspaceId } : {}),
            subject
          });
          return sendJson(response, payload, 200);
        }

        if (request.method === 'POST') {
          const csrfCheck = verifyPostCsrfAndOrigin(request, true);
          if (!csrfCheck.ok) {
            return sendJson(response, { ok: false, code: 'forbidden', error: csrfCheck.error }, 403);
          }
          const body = await readBoundedJsonBody(request);
          const subject = resolveRequestSubject(request, body, deps.getDefaultSubject());
          const rawAction = asNonEmptyString(body.action);
          if (rawAction !== 'rewind' && rawAction !== 'reset') {
            return sendJson(
              response,
              { ok: false, error: { code: 'invalid-data', message: 'action must be "rewind" or "reset"' } },
              400
            );
          }
          const workspaceId = asNonEmptyString(body.workspaceId);
          const cwd = asNonEmptyString(body.cwd) ?? asNonEmptyString(body.workspacePath);
          const targetStage = asNonEmptyString(body.targetStage) ?? asNonEmptyString(body.stage);
          const note = asNonEmptyString(body.note);
          const outcome = deps.mutateWorkshopWorkflowPayload({
            ...(cwd ? { cwd } : {}),
            ...(workspaceId ? { workspaceId } : {}),
            action: rawAction,
            ...(targetStage ? { targetStage } : {}),
            ...(note ? { note } : {}),
            subject
          });
          if (!outcome.ok) {
            return sendJson(response, { ok: false, trusted: false, error: outcome.error }, outcome.status);
          }
          deps.notifyBridge(Object.freeze({ kind: 'data-changed', subject }));
          return sendJson(response, outcome.payload, 200);
        }

        return sendJson(response, { ok: false, code: 'method-not-allowed' }, 405);
      } catch (err) {
        deps.logError(`${String(request?.method ?? 'HTTP')} ${enterpriseBasePath}/workshop/workflow`, err);
        const status = request?.method === 'POST' ? 400 : 503;
        const code = request?.method === 'POST' ? 'invalid-data' : 'unavailable';
        if (!response.destroyed) {
          sendJson(response, { ok: false, code, error: err instanceof Error ? err.message : code }, status);
        }
      }
    }
  }));

  registerEnterprisePostRoute(`${enterpriseBasePath}/workshop/open-workspace`, async (body, res) => {
    const workspaceId = asNonEmptyString(body.workspaceId);
    const cwd = asNonEmptyString(body.cwd) ?? asNonEmptyString(body.workspacePath);
    const outcome = await deps.openWorkshopWorkspace({
      ...(workspaceId ? { workspaceId } : {}),
      ...(cwd ? { cwd } : {})
    });
    if (!outcome.ok) return sendJson(res, { ok: false, error: outcome.error }, outcome.status);
    sendJson(res, outcome, 200);
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/workshop/bind-workspace`, async (body, res) => {
    const workspaceId = asNonEmptyString(body.workspaceId);
    const cwd = asNonEmptyString(body.cwd) ?? asNonEmptyString(body.workspacePath);
    const label = asNonEmptyString(body.label);
    const outcome = await deps.bindWorkshopWorkspace({
      ...(workspaceId ? { workspaceId } : {}),
      ...(cwd ? { cwd } : {}),
      ...(label ? { label } : {}),
      ...(body.writeMarker === true ? { writeMarker: true } : {})
    });
    if (!outcome.ok) return sendJson(res, { ok: false, error: outcome.error }, outcome.status);
    sendJson(res, outcome, 200);
  });

  const VALID_CANDIDATE_PROBE_AUTH_MODES = new Set<CandidateProbeAuthMode>([
    'token',
    'basic',
    'bearer',
    'browser-session',
    'custom-header',
    'username-password',
    'multi-field',
    'form',
    'otp',
    'qr'
  ]);

  registerEnterprisePostRoute(`${enterpriseBasePath}/workshop/probe-credential`, async (body, res, subject) => {
    const grant = deps.getActiveGrant(subject);
    if (!grant) {
      return sendJson(res, { ok: false, error: { code: 'revoked', message: 'Subject not authorized' } }, 403);
    }
    const promptId = asNonEmptyString(body.promptId) ?? asNonEmptyString(body.requestId);
    const originHost = asNonEmptyString(body.originHost);
    const label = asNonEmptyString(body.label);
    const platformHint = asNonEmptyString(body.platformHint);
    const rawAuthMode = asNonEmptyString(body.authMode);
    if (rawAuthMode && !VALID_CANDIDATE_PROBE_AUTH_MODES.has(rawAuthMode as CandidateProbeAuthMode)) {
      return sendJson(
        res,
        {
          ok: false,
          error: {
            code: 'invalid-data',
            message:
              'authMode must be "token", "basic", "bearer", "browser-session", "custom-header", "username-password", "multi-field", "form", "otp", or "qr"'
          }
        },
        400
      );
    }
    const rawFieldsRec = asRecord(body.fields);
    let parsedFields: Record<string, string> | undefined;
    if (rawFieldsRec) {
      const acc: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawFieldsRec)) {
        const cleanKey = k.trim().slice(0, 64);
        if (!cleanKey || typeof v !== 'string') continue;
        const cleanVal = v.trim().slice(0, 16_384);
        if (cleanVal.length > 0) acc[cleanKey] = cleanVal;
        if (Object.keys(acc).length >= 16) break;
      }
      if (Object.keys(acc).length > 0) parsedFields = acc;
    }
    const otpCode = asNonEmptyString(body.otpCode) ?? asNonEmptyString(body.code);
    const qrToken = asNonEmptyString(body.qrToken) ?? asNonEmptyString(body.qrSessionId);
    const formUser = asNonEmptyString(body.username);
    const formPass = typeof body.password === 'string' && body.password.trim().length > 0 ? body.password.trim() : undefined;
    if (formUser || formPass || otpCode || qrToken) {
      parsedFields = {
        ...(parsedFields ?? {}),
        ...(formUser ? { username: formUser } : {}),
        ...(formPass ? { password: formPass } : {}),
        ...(otpCode ? { otpCode } : {}),
        ...(qrToken ? { qrToken } : {})
      };
    }
    const secretValue =
      typeof body.secretValue === 'string'
        ? body.secretValue.trim()
        : typeof body.secret === 'string'
          ? body.secret.trim()
          : typeof body.token === 'string'
            ? body.token.trim()
            : typeof body.cookieHeader === 'string'
              ? body.cookieHeader.trim()
              : otpCode ?? qrToken ?? (formUser && formPass ? `${formUser}:${formPass}` : '');
    const normalizedAuthMode: CandidateProbeAuthMode | undefined =
      rawAuthMode === 'form'
        ? 'username-password'
        : (rawAuthMode as CandidateProbeAuthMode | undefined);
    const expiresAt = asNonEmptyString(body.expiresAt);
    if (!originHost || (!secretValue && !parsedFields)) {
      return sendJson(
        res,
        { ok: false, error: { code: 'invalid-data', message: 'originHost and secretValue (or fields) are required' } },
        400
      );
    }

    // RM-07: In-place headless form/OTP/browser-session login for portal targets
    // (explicitly excluding static API token/basic/bearer/custom-header sources like Jenkins/GitLab).
    let matchedPrompt: CredentialPromptPayload | undefined;
    if (promptId) {
      const byId = deps.pendingCredentialPrompts.get(promptId);
      if (byId && (!byId.subject || byId.subject === subject)) {
        matchedPrompt = byId.prompt;
      }
    }
    if (!matchedPrompt) {
      const normOrigin = originHost.trim().toLowerCase();
      for (const entry of deps.pendingCredentialPrompts.values()) {
        if (entry.subject && entry.subject !== subject) continue;
        if (entry.prompt.originHost?.trim().toLowerCase() === normOrigin) {
          matchedPrompt = entry.prompt;
          break;
        }
      }
    }

    const STATIC_API_AUTH_MODES = new Set(['token', 'basic', 'bearer', 'custom-header', 'pat', 'api-key']);
    const STATIC_API_PLATFORMS = new Set(['gitlab', 'jenkins', 'github', 'jira', 'confluence', 'mattermost', 'ical']);
    const PORTAL_FORM_MODES = new Set(['form', 'otp', 'browser-session', 'username-password']);
    const explicitPortalUrl =
      asNonEmptyString(body.portalUrl) ?? asNonEmptyString(body.loginUrl) ?? asNonEmptyString(body.url);
    const promptPortalUrl = asNonEmptyString(matchedPrompt?.browserLoginUrl);
    const effectiveModeForPortal = rawAuthMode ?? matchedPrompt?.authMode;
    const effectivePlatformHint = (platformHint ?? matchedPrompt?.platformHint ?? '').trim().toLowerCase();
    const isStaticApiSource = Boolean(
      (rawAuthMode && STATIC_API_AUTH_MODES.has(rawAuthMode)) ||
        (!rawAuthMode && matchedPrompt?.authMode && STATIC_API_AUTH_MODES.has(matchedPrompt.authMode)) ||
        (!explicitPortalUrl && !promptPortalUrl && effectivePlatformHint && STATIC_API_PLATFORMS.has(effectivePlatformHint))
    );
    const hasFormLoginInput = Boolean(
      (parsedFields && Object.keys(parsedFields).length > 0) || otpCode
    );
    const isDirectCookiePaste =
      rawAuthMode === 'browser-session' &&
      !hasFormLoginInput &&
      Boolean(secretValue);
    const authBridge = deps.getWorkshopAuthBridge?.();
    const hasPortalTargetSignal = Boolean(
      explicitPortalUrl ||
        promptPortalUrl ||
        matchedPrompt ||
        effectivePlatformHint === 'portal' ||
        rawAuthMode === 'browser-session' ||
        authBridge
    );

    if (
      !isStaticApiSource &&
      !isDirectCookiePaste &&
      effectiveModeForPortal &&
      PORTAL_FORM_MODES.has(effectiveModeForPortal) &&
      hasPortalTargetSignal
    ) {
      const originFallbackUrl = /^https?:\/\//i.test(originHost)
        ? originHost
        : /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(originHost)
          ? `http://${originHost}`
          : `https://${originHost}`;
      const portalUrl = explicitPortalUrl ?? promptPortalUrl ?? originFallbackUrl;
      if (!authBridge?.executeHeadlessFormLogin || !portalUrl) {
        return sendJson(
          res,
          {
            ok: false,
            requiresVisibleBrowser: true,
            error: {
              code: 'headless-login-failed',
              message: '当前未启用无头表单登录桥接或缺少目标门户登录地址，请改用 [WorkNerve Agent] 受控浏览器完成登录。'
            }
          },
          422
        );
      }

      const loginRes = await authBridge.executeHeadlessFormLogin({
        url: portalUrl,
        ...(parsedFields ? { fields: parsedFields } : {}),
        ...(otpCode ? { otpCode } : {})
      });
      if (!loginRes.ok) {
        return sendJson(
          res,
          {
            ok: false,
            requiresVisibleBrowser: loginRes.requiresVisibleBrowser ?? true,
            reason: loginRes.reason,
            error: {
              code: 'headless-login-failed',
              message: loginRes.reason || '无头表单登录未能获取有效会话，请改用 [WorkNerve Agent] 受控浏览器完成登录。'
            }
          },
          422
        );
      }

      const capturedCookie = Object.freeze({
        cookieHeader: loginRes.cookieHeader,
        expiresAt: loginRes.expiresAt
      });
      const recordedHosts = new Set<string>();
      const recordForHost = (host: string | undefined, cookie: Readonly<{ cookieHeader: string; expiresAt: string }>) => {
        const clean = host?.trim().toLowerCase();
        if (!clean || recordedHosts.has(clean)) return;
        recordedHosts.add(clean);
        deps.recordCapturedLocalCookie?.(subject, clean, cookie);
      };
      recordForHost(originHost, capturedCookie);
      try {
        recordForHost(new URL(portalUrl).host, capturedCookie);
      } catch (err) {
        void err;
      }
      if (loginRes.finalUrl) {
        try {
          recordForHost(new URL(loginRes.finalUrl).host, capturedCookie);
        } catch (err) {
          void err;
        }
      }
      if (loginRes.cookiesByHost) {
        for (const [hostKey, hostCookie] of Object.entries(loginRes.cookiesByHost)) {
          if (hostCookie?.cookieHeader?.trim()) {
            recordForHost(hostKey, Object.freeze({
              cookieHeader: hostCookie.cookieHeader,
              expiresAt: hostCookie.expiresAt || loginRes.expiresAt
            }));
          }
        }
      }

      const outcome = deps.storeCandidateProbeCredential(subject, {
        ...(promptId ? { promptId } : {}),
        originHost,
        ...(label ? { label } : {}),
        ...(platformHint ? { platformHint } : {}),
        authMode: 'browser-session',
        secretValue: loginRes.cookieHeader,
        expiresAt: loginRes.expiresAt
      });
      if (!outcome.ok) {
        return sendJson(res, { ok: false, error: outcome.error }, outcome.status);
      }
      return sendJson(
        res,
        {
          ok: true,
          authChannel: 'headless-form',
          cookieCaptured: true,
          originHost: outcome.originHost,
          authMode: 'browser-session',
          configured: true,
          ...(loginRes.finalUrl ? { finalUrl: loginRes.finalUrl } : {})
        },
        200
      );
    }

    const outcome = deps.storeCandidateProbeCredential(subject, {
      ...(promptId ? { promptId } : {}),
      originHost,
      ...(label ? { label } : {}),
      ...(platformHint ? { platformHint } : {}),
      ...(normalizedAuthMode ? { authMode: normalizedAuthMode } : {}),
      ...(secretValue ? { secretValue } : {}),
      ...(parsedFields ? { fields: parsedFields } : {}),
      ...(expiresAt ? { expiresAt } : {})
    });
    if (!outcome.ok) {
      return sendJson(res, { ok: false, error: outcome.error }, outcome.status);
    }
    if (isDirectCookiePaste && secretValue) {
      deps.recordCapturedLocalCookie?.(subject, originHost, {
        cookieHeader: secretValue,
        expiresAt: expiresAt ?? new Date(Date.now() + 8 * 3600 * 1000).toISOString()
      });
    }
    sendJson(
      res,
      {
        ok: true,
        originHost: outcome.originHost,
        authMode: outcome.authMode,
        configured: true,
        ...(outcome.configuredFields?.length ? { configuredFields: outcome.configuredFields } : {})
      },
      200
    );
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/perception-rules/delete`, async (body, res, subject) => {
    const grant = deps.getActiveGrant(subject);
    if (!grant) return sendJson(res, { ok: false, error: { code: 'revoked', message: 'Subject not authorized' } }, 403);
    const ruleId = asNonEmptyString(body.ruleId);
    if (!ruleId) return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'ruleId is required' } }, 400);
    const delRes = deps.businessContext.deletePerceptionRule(subject, grant.accessEpoch, grant.generation, ruleId);
    if (!delRes.ok) return sendJson(res, { ok: false, error: delRes.error }, delRes.error.code === 'revoked' ? 403 : 400);
    if (delRes.value.deleted) deps.notifyBridge(Object.freeze({ kind: 'data-changed', subject }));
    sendJson(res, { ok: true, deleted: delRes.value.deleted }, 200);
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/quarantines/recover`, async (body, res, subject) => {
    const grant = deps.getActiveGrant(subject);
    if (!grant) return sendJson(res, { ok: false, error: { code: 'revoked', message: 'Subject not authorized' } }, 403);
    const groupKey = asNonEmptyString(body.groupKey);
    if (!groupKey) return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'groupKey is required' } }, 400);
    const recovered = deps.businessContext.recoverQuarantinedGroup(groupKey, asNonEmptyString(body.note));
    if (recovered) deps.notifyBridge(Object.freeze({ kind: 'data-changed', subject }));
    sendJson(res, { ok: true, groupKey, recovered }, 200);
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/seen`, async (body, res, subject) => {
    const parsed = parseSeenReceiptSpec(body);
    if (!parsed) return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'targetKey or receipt is required' } }, 400);
    const recorded = deps.recordSeenReceipt(subject, parsed.targetKey, parsed.revision, parsed.receipt);
    if (!recorded.ok) return sendJson(res, { ok: false, error: { code: 'revoked', message: recorded.error ?? 'Subject not authorized' } }, 403);
    sendJson(res, { ok: true, targetKey: parsed.targetKey, seenRevision: recorded.seenRevision, receipt: parsed.receipt }, 200);
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/feedback`, async (body, res, subject) => {
    const grant = deps.getActiveGrant(subject);
    if (!grant) return sendJson(res, { ok: false, error: { code: 'revoked', message: 'Subject not authorized' } }, 403);
    const summary = asNonEmptyString(body.summary);
    if (!summary) return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'summary is required' } }, 400);
    const rawRule = asRecord(body.perceptionRule);
    const input: SubmitBusinessFeedbackInput = Object.freeze({
      summary,
      ...(asNonEmptyString(body.detail) ? { detail: asNonEmptyString(body.detail) } : {}),
      ...(asNonEmptyString(body.category) ? { category: asNonEmptyString(body.category) as SubmitBusinessFeedbackInput['category'] } : {}),
      ...(asNonEmptyString(body.targetId) ? { targetId: asNonEmptyString(body.targetId) } : {}),
      ...(asNonEmptyString(body.groupKey) ? { groupKey: asNonEmptyString(body.groupKey) } : {}),
      ...(rawRule && asNonEmptyString(rawRule.kind) && asNonEmptyString(rawRule.target)
        ? { perceptionRule: Object.freeze({ kind: asNonEmptyString(rawRule.kind) as NonNullable<SubmitBusinessFeedbackInput['perceptionRule']>['kind'], target: asNonEmptyString(rawRule.target)!, ...(asNonEmptyString(rawRule.value) ? { value: asNonEmptyString(rawRule.value) } : {}) }) }
        : {})
    });
    const result = deps.businessContext.submitFeedback(subject, grant.accessEpoch, grant.generation, input);
    if (!result.ok) return sendJson(res, { ok: false, error: result.error }, result.error.code === 'revoked' ? 403 : 400);
    deps.notifyBridge(Object.freeze({ kind: 'data-changed', subject }));
    sendJson(res, { ok: true, ...result.value }, 200);
  });

  const VALID_ANOMALY_CATEGORIES = new Set<EverydayAnomalyFeedbackCategory>([
    'wrong-status',
    'missing-item',
    'wrong-link',
    'stale-data',
    'other'
  ]);

  registerEnterprisePostRoute(`${enterpriseBasePath}/feedback/report`, async (body, res, subject) => {
    const rawTargetKind = asNonEmptyString(body.targetKind) ?? 'entity';
    const rawTargetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
    const rawSummary = typeof body.summary === 'string' ? body.summary.trim() : '';
    const rawCategory = asNonEmptyString(body.category);
    if (!rawTargetId || !rawSummary) {
      return sendJson(
        res,
        { ok: false, error: { code: 'invalid-data', message: 'targetId and summary are required' } },
        400
      );
    }
    if (!rawCategory || !VALID_ANOMALY_CATEGORIES.has(rawCategory as EverydayAnomalyFeedbackCategory)) {
      return sendJson(
        res,
        {
          ok: false,
          error: {
            code: 'invalid-data',
            message: 'category must be one of "wrong-status", "missing-item", "wrong-link", "stale-data", or "other"'
          }
        },
        400
      );
    }
    const outcome = deps.submitEverydayFeedbackReport(subject, {
      targetKind: rawTargetKind,
      targetId: rawTargetId,
      ...(asNonEmptyString(body.targetTitle) ? { targetTitle: asNonEmptyString(body.targetTitle) } : {}),
      category: rawCategory as EverydayAnomalyFeedbackCategory,
      summary: rawSummary,
      ...(asNonEmptyString(body.sourceName) ? { sourceName: asNonEmptyString(body.sourceName) } : {})
    });
    if (!outcome.ok) {
      return sendJson(res, { ok: false, error: outcome.error }, outcome.status);
    }
    sendJson(res, outcome, 200);
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/network-recovery`, async (_body, res, subject) => {
    const outcome = await deps.recoverNetworkForSubject(subject);
    if (!outcome.ok) {
      return sendJson(res, { ok: false, error: outcome.error }, outcome.status);
    }
    sendJson(res, outcome, 200);
  });

  registerOwnerPostRoute(`${enterpriseBasePath}/viewer-identity`, async (body, res, subject) => {
    if (!Object.hasOwn(body, 'personId') || (body.personId !== null && typeof body.personId !== 'string')) {
      return sendJson(
        res,
        { ok: false, error: { code: 'invalid-data', message: 'personId must be a string or null' } },
        400
      );
    }
    const personId = body.personId === null ? null : body.personId.trim();
    if (personId !== null && personId.length === 0) {
      return sendJson(
        res,
        { ok: false, error: { code: 'invalid-data', message: 'personId must be a non-empty string or null' } },
        400
      );
    }
    const outcome = deps.setViewerIdentityForSubject(subject, personId);
    if (!outcome.ok) {
      return sendJson(res, { ok: false, error: outcome.error }, outcome.status);
    }
    sendJson(res, { ok: true, viewerIdentity: outcome.viewerIdentity }, 200);
  });

  registerOwnerPostRoute(`${enterpriseBasePath}/reset-local-data`, async (body, res, subject) => {
    if (body.confirm !== 'RESET_LOCAL_DATA') {
      return sendJson(
        res,
        { ok: false, error: { code: 'invalid-data', message: 'Confirmation { confirm: "RESET_LOCAL_DATA" } is required' } },
        400
      );
    }
    const outcome = await deps.resetLocalDataForSubject(subject);
    sendJson(res, outcome, 200);
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/switch-subject`, async (body, res) => {
    const nextSubject = asNonEmptyString(body.subject);
    if (!nextSubject || !SAFE_SUBJECT_RE.test(nextSubject)) {
      return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'Valid subject identifier is required' } }, 400);
    }
    deps.setDefaultSubject(nextSubject);
    deps.addKnownSubject(nextSubject);
    if (body.autoGrant === true && !deps.getActiveGrant(nextSubject)) deps.foundation.grant(nextSubject);
    const authorized = Boolean(deps.getActiveGrant(nextSubject));
    if (authorized) deps.syncRunner.ensureAutoBackgroundSync(nextSubject, { runNow: false });
    deps.notifyBridge(Object.freeze({ kind: 'subject-switched', subject: nextSubject }));
    sendJson(res, { ok: true, currentSubject: nextSubject, authorized, availableSubjects: deps.listAvailableSubjects() }, 200);
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/leave-space`, async (_body, res, subject) => {
    await deps.leaveSpaceAsync(subject);
    sendJson(res, { ok: true, subject, left: true, authorized: false }, 200);
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/detect-local-auth`, async (body, res, subject) => {
    const rawIds = Array.isArray(body.sourceInstanceIds) ? body.sourceInstanceIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map(x => x.trim()) : undefined;
    sendJson(res, await deps.syncRunner.detectLocalAuthForSubject(subject, { apply: body.apply !== false, overwrite: body.overwrite === true, ...(rawIds ? { sourceInstanceIds: rawIds } : {}) }), 200);
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/connect-batch`, async (body, res, subject) => {
    const parseStrList = (raw: unknown) => Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map(x => x.trim()) : undefined;
    const sourceIds = parseStrList(body.sourceIds);
    const sourceInstanceIds = parseStrList(body.sourceInstanceIds);
    const outcome = await deps.syncRunner.connectBatchForSubject(subject, {
      ...(typeof body.headed === 'boolean' ? { headed: body.headed } : {}),
      ...(body.allowHeadlessProbe === true ? { allowHeadlessProbe: true } : {}),
      ...(body.allowUnreachableOverride === true ? { allowUnreachableOverride: true } : {}),
      ...(sourceIds ? { sourceIds } : {}),
      ...(sourceInstanceIds ? { sourceInstanceIds } : {})
    });
    sendJson(res, outcome, 200);
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/rollback`, async (body, res, subject) => {
    const outcome = await deps.lifecycle.performSafeRollback({
      subject,
      ...(asNonEmptyString(body.targetDigest) ? { targetDigest: asNonEmptyString(body.targetDigest) } : {}),
      ...(body.markCurrentBad === true ? { markCurrentBad: true } : {})
    });
    sendJson(res, outcome, outcome.ok ? 200 : 400);
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/setup/apply-candidate`, async (body, res, subject) => {
    const candidateDigest = asNonEmptyString(body.candidateDigest);
    if (!candidateDigest) {
      return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'candidateDigest is required' } }, 400);
    }
    const rawEdited = asRecord(body.editedUrls);
    let editedUrls: Record<string, string> | undefined;
    if (rawEdited) {
      const cleaned: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawEdited)) {
        const cleanVal = asNonEmptyString(v);
        if (k.trim() && cleanVal) cleaned[k.trim()] = cleanVal;
      }
      if (Object.keys(cleaned).length > 0) editedUrls = cleaned;
    }
    const enterpriseName = asNonEmptyString(body.enterpriseName);
    const outcome = await deps.applyStagedSetupCandidate({
      candidateDigest,
      subject,
      ...(editedUrls ? { editedUrls } : {}),
      ...(enterpriseName ? { enterpriseName } : {})
    });
    if (!outcome.ok) {
      return sendJson(res, { ok: false, error: outcome.error }, outcome.status);
    }
    sendJson(res, outcome, 200);
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/approve-package`, async (body, res, subject) => {
    const approvalId = asNonEmptyString(body.approvalId);
    const approved = body.approved !== false;
    // R2-14 hardening: bind approvedBy strictly to authenticated local owner `subject`;
    // NEVER trust free-text `approverName` from request body, and fail closed on spoofed agent identities.
    const rawRequestedApprover = asNonEmptyString(body.approvedBy) ?? asNonEmptyString(body.approverName);
    if (rawRequestedApprover && FORBIDDEN_APPROVER_RE.test(rawRequestedApprover)) {
      return sendJson(
        res,
        { ok: false, error: { code: 'forbidden', message: 'Authenticated local owner identity is required (agent self-approval forbidden)' } },
        403
      );
    }
    const approvedBy = `owner:${subject}`;

    if (approvalId && deps.pendingApprovalRequests.has(approvalId)) {
      const entry = deps.pendingApprovalRequests.get(approvalId)!;
      deps.pendingApprovalRequests.delete(approvalId);
      clearTimeout(entry.timer);
      deps.notifyBridge(Object.freeze({ kind: 'approval-resolved', subject, approvalId, approved }));
      if (!approved) {
        entry.resolve({ ok: true, approved: false, reason: 'user-rejected' });
        return sendJson(res, { ok: true, approvalId, approved: false }, 200);
      }
      const activeWsCwd = entry.workspaceCwd ?? asNonEmptyString(body.workspaceCwd);
      const outcome = await deps.lifecycle.approveAndPackageAdapter({
        manifest: entry.manifest, approvedDigest: entry.request.digest, approvedBy, subject,
        ...(entry.manifestPath ? { manifestDir: deps.pathOps.dirname(entry.manifestPath) } : {}),
        ...(activeWsCwd ? { activeWorkshopWorkspaceCwd: activeWsCwd } : {}),
        customModulesSource: entry.customModulesSource, validationReport: entry.validationReport,
        packageAsPlugin: body.packageAsPlugin !== false, registerInProfile: body.registerInProfile !== false
      });
      if (outcome.ok) {
        deps.onAdapterApprovedAndInstalled?.({
          manifest: entry.manifest,
          ...(activeWsCwd ? { workspaceCwd: activeWsCwd } : {}),
          subject
        });
      }
      entry.resolve({ ok: outcome.ok, approved: outcome.ok, ...('packaged' in outcome && outcome.packaged ? { packaged: outcome.packaged } : {}), ...(!outcome.ok ? { reason: outcome.error.message } : {}) });
      return sendJson(res, { ...outcome, approvalId, approved: outcome.ok }, outcome.ok ? 200 : 400);
    }

    const manifestPath = asNonEmptyString(body.manifestPath);
    if (!approved) return sendJson(res, { ok: true, ...(approvalId ? { approvalId } : {}), approved: false }, 200);
    if (!manifestPath || !deps.fsOps.existsSync(manifestPath)) {
      return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'Pending approvalId or valid manifestPath is required' } }, 400);
    }
    const manifest = JSON.parse(deps.fsOps.readFileSync(manifestPath, 'utf8')) as TrustedAssetPackageManifest;
    const approvedDigest = asNonEmptyString(body.approvedDigest) ?? (await computeManifestDigest(manifest));
    const reportPath = deps.pathOps.join(deps.pathOps.dirname(manifestPath), 'validation-report.json');
    let validationReport = deps.lifecycle.latestValidationReportByDigest.get(approvedDigest);
    if (!validationReport && deps.fsOps.existsSync(reportPath)) {
      try { validationReport = JSON.parse(deps.fsOps.readFileSync(reportPath, 'utf8')) as AdapterValidationReport; }
      catch (err) { deps.logError('read validation-report.json', err); }
    }
    const explicitWsCwd = asNonEmptyString(body.workspaceCwd);
    const outcome = await deps.lifecycle.approveAndPackageAdapter({
      manifest, approvedDigest, approvedBy, subject, manifestDir: deps.pathOps.dirname(manifestPath),
      ...(explicitWsCwd ? { activeWorkshopWorkspaceCwd: explicitWsCwd } : {}),
      customModulesSource: deps.lifecycle.customModulesSourceByDigest.get(approvedDigest),
      validationReport, packageAsPlugin: body.packageAsPlugin !== false, registerInProfile: body.registerInProfile !== false
    });
    if (outcome.ok) {
      deps.onAdapterApprovedAndInstalled?.({
        manifest,
        ...(explicitWsCwd ? { workspaceCwd: explicitWsCwd } : {}),
        subject
      });
    }
    sendJson(res, { ...outcome, approved: outcome.ok }, outcome.ok ? 200 : 400);
  });

  registerEnterprisePostRoute(`${enterpriseBasePath}/connect-source`, async (body, res, subject) => {
    const sourceInstanceId = asNonEmptyString(body.sourceInstanceId);
    const method = asNonEmptyString(body.method) ?? asNonEmptyString(body.mode);
    const autoSync = body.autoSync !== false;
    const requestId = asNonEmptyString(body.requestId);
    if (!sourceInstanceId || !method) return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'sourceInstanceId and method/mode are required' } }, 400);

    const finalizeConnected = (resolvedPrompt: boolean) => {
      deps.syncRunner.clearSourceSyncBackoff(subject, sourceInstanceId);
      deps.syncRunner.ensureAutoBackgroundSync(subject, { runNow: false });
      if (autoSync && !resolvedPrompt) deps.syncRunner.triggerQuietBackgroundSync(subject, { force: true });
    };

    if (method === 'token') {
      const result = await deps.handleOperatorCommand('set-token', { subject, sourceInstanceId, secret: body.secret ?? body.token });
      if (result.ok) finalizeConnected(deps.resolvePendingCredentialPrompt(requestId, sourceInstanceId, { ok: true }));
      return sendJson(res, result, result.ok ? 200 : 400);
    }
    if (method === 'browser-session' || method === 'cookie') {
      const result = await deps.handleOperatorCommand('set-cookie', {
        subject, sourceInstanceId, cookieHeader: body.cookieHeader ?? body.cookie,
        expiresAt: asNonEmptyString(body.expiresAt) ?? new Date(Date.now() + 8 * 3600 * 1000).toISOString()
      });
      if (result.ok) finalizeConnected(deps.resolvePendingCredentialPrompt(requestId, sourceInstanceId, { ok: true }));
      return sendJson(res, result, result.ok ? 200 : 400);
    }
    if (method === 'browser-login') {
      const renewed = await deps.syncRunner.renewAuthBCookieForSource({
        subject, sourceInstanceId, headed: body.headed !== false,
        ...(asNonEmptyString(body.url) ? { url: asNonEmptyString(body.url) } : {}),
        ...(asNonEmptyString(body.loginUrl) ? { loginUrl: asNonEmptyString(body.loginUrl) } : {})
      });
      if (renewed.ok) finalizeConnected(false);
      return sendJson(res, renewed, renewed.ok ? 200 : 400);
    }
    const storeRawCred = (rawVal: string) => {
      const inst = deps.topologyBySource.get(sourceInstanceId);
      if (inst?.authMode === 'browser-session') deps.foundation.setCredential(subject, sourceInstanceId, { mode: 'browser-session', cookieHeader: rawVal, expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString() });
      else deps.foundation.setCredential(subject, sourceInstanceId, { mode: 'token', secret: rawVal });
      finalizeConnected(false);
      return sendJson(res, { ok: true, data: { subject, sourceInstanceId, method, stored: true } }, 200);
    };
    if (method === 'form' || method === 'otp' || method === 'qr') {
      const fieldsRec = asRecord(body.fields);
      const formUser = asNonEmptyString(body.username) ?? asNonEmptyString(fieldsRec?.username);
      const formPass = asNonEmptyString(body.password) ?? asNonEmptyString(fieldsRec?.password);
      const otpCode = asNonEmptyString(body.otp) ?? asNonEmptyString(body.otpCode) ?? asNonEmptyString(body.code) ?? asNonEmptyString(fieldsRec?.otpCode);
      const cookieVal = asNonEmptyString(body.cookieHeader) ?? asNonEmptyString(body.cookie) ?? asNonEmptyString(body.qrToken);
      const inst = deps.topologyBySource.get(sourceInstanceId);
      const { portalUrl, isBrowserSessionTarget } = resolvePortalCredentialContext(body, subject, requestId, sourceInstanceId);
      const authBridge = deps.getWorkshopAuthBridge?.();
      if ((method === 'form' || method === 'otp') && (isBrowserSessionTarget || (method === 'otp' && Boolean(portalUrl)))) {
        if (!authBridge?.executeHeadlessFormLogin || !portalUrl) {
          return sendJson(
            res,
            {
              ok: false,
              requiresVisibleBrowser: true,
              error: {
                code: 'requires-visible-browser',
                message: '当前未启用无头表单登录桥接或缺少登录页地址，请点击 [WorkNerve Agent] 受控浏览器完成登录。'
              }
            },
            422
          );
        }
        const loginFields: Record<string, string> = {};
        if (fieldsRec) {
          for (const [k, v] of Object.entries(fieldsRec)) {
            if (typeof v === 'string' && v.trim().length > 0) loginFields[k] = v;
          }
        }
        if (formUser && !loginFields.username) loginFields.username = formUser;
        if (formPass && !loginFields.password) loginFields.password = formPass;
        if (otpCode && !loginFields.otpCode) loginFields.otpCode = otpCode;
        const loginRes = await authBridge.executeHeadlessFormLogin({
          url: portalUrl,
          fields: loginFields,
          ...(otpCode ? { otpCode } : {})
        });
        if (!loginRes.ok) {
          return sendJson(
            res,
            {
              ok: false,
              requiresVisibleBrowser: loginRes.requiresVisibleBrowser !== false,
              reason: loginRes.reason,
              error: {
                code: loginRes.requiresVisibleBrowser ? 'requires-visible-browser' : 'login-failed',
                message: loginRes.reason
              }
            },
            422
          );
        }
        const result = await deps.handleOperatorCommand('set-cookie', {
          subject,
          sourceInstanceId,
          cookieHeader: loginRes.cookieHeader,
          expiresAt: loginRes.expiresAt
        });
        if (result.ok) finalizeConnected(deps.resolvePendingCredentialPrompt(requestId, sourceInstanceId, { ok: true }));
        return sendJson(res, { ...result, authChannel: 'headless-form', finalUrl: loginRes.finalUrl }, result.ok ? 200 : 400);
      }
      if ((method === 'qr' || inst?.authMode === 'browser-session') && cookieVal) {
        const result = await deps.handleOperatorCommand('set-cookie', {
          subject,
          sourceInstanceId,
          cookieHeader: cookieVal,
          expiresAt: asNonEmptyString(body.expiresAt) ?? new Date(Date.now() + 8 * 3600 * 1000).toISOString()
        });
        if (result.ok) finalizeConnected(deps.resolvePendingCredentialPrompt(requestId, sourceInstanceId, { ok: true }));
        return sendJson(res, result, result.ok ? 200 : 400);
      }
      const composedSecret =
        asNonEmptyString(body.secret) ??
        otpCode ??
        (formUser && formPass ? `${formUser}:${formPass}` : formPass ?? cookieVal);
      if (!composedSecret) {
        return sendJson(res, { ok: false, error: { code: 'invalid-data', message: `Missing credential payload for method "${method}"` } }, 400);
      }
      const result = await deps.handleOperatorCommand('set-token', { subject, sourceInstanceId, secret: composedSecret });
      if (result.ok) finalizeConnected(deps.resolvePendingCredentialPrompt(requestId, sourceInstanceId, { ok: true }));
      return sendJson(res, result, result.ok ? 200 : 400);
    }
    if (method === 'env') {
      const envVar = asNonEmptyString(body.envVar);
      if (!envVar || !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(envVar)) return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'Valid envVar is required' } }, 400);
      const rawVal = process.env[envVar]?.trim();
      return rawVal ? storeRawCred(rawVal) : sendJson(res, { ok: false, error: { code: 'invalid-data', message: `Environment variable ${envVar} is empty` } }, 400);
    }
    sendJson(res, { ok: false, error: { code: 'invalid-data', message: `Unsupported connect-source method: ${method}` } }, 400);
  });

  const enterpriseSseStreams = new Set<() => void>();
  ctx.effect(() => () => {
    for (const close of [...enterpriseSseStreams]) {
      try { close(); } catch { /* isolate SSE shutdown */ }
    }
    enterpriseSseStreams.clear();
  });

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: `${enterpriseBasePath}/events`,
    handler: async (request: any, response: any) => {
      const allowed = admit(request);
      if (!allowed.ok) return sendJson(response, { ok: false, code: 'unauthorized' }, allowed.status);
      if (request.method !== 'GET') return sendJson(response, { ok: false, code: 'method-not-allowed' }, 405);
      const subject = resolveRequestSubject(request, undefined, deps.getDefaultSubject());
      const activeGrant = deps.getActiveGrant(subject);
      if (!activeGrant) return sendJson(response, { ok: false, code: 'revoked', error: 'Subject not authorized' }, 403);
      const pinnedGeneration = activeGrant.generationNumber;
      const unsub = (ev: EnterpriseBridgeEvent) => {
        if (ev.kind === 'subject-switched') {
          stream.closeWithRevoked('revoked');
          return;
        }
        if (ev.subject !== subject) return;
        if (ev.kind === 'revoked') {
          stream.closeWithRevoked('revoked');
          return;
        }
        if (ev.kind === 'credential-request') stream.write('credential-request', ev.prompt);
        else if (ev.kind === 'credential-resolved') stream.write('credential-resolved', { requestId: ev.requestId, promptId: ev.requestId });
        else if (ev.kind === 'approval-request') stream.write('approval-request', ev.request);
        else if (ev.kind === 'approval-resolved') {
          stream.write('approval-resolved', {
            approvalId: ev.approvalId,
            approved: ev.approved,
            ...(ev.decision ? { decision: ev.decision } : {})
          });
        } else if (ev.kind === 'publish-gate') stream.write('publish-gate', ev.proposal);
        else if (ev.kind === 'publish-gate-resolved') {
          stream.write('publish-gate-resolved', {
            proposalId: ev.proposalId,
            approved: ev.approved,
            cancelled: ev.cancelled,
            subject: ev.subject
          });
        } else if (ev.kind === 'seen') stream.write('seen', { subject: ev.subject, receipt: ev.receipt });
        else stream.write(ev.kind, { subject: ev.subject });
      };
      const stream = attachAuthorizedSseStream({
        request,
        response,
        admit: () => admit(request).ok,
        currentGeneration: () => deps.getActiveGrant(subject)?.generationNumber,
        pinnedGeneration,
        isAuthorized: () => Boolean(deps.getActiveGrant(subject)),
        heartbeatMs: 15_000,
        onClose: () => { deps.bridgeListeners.delete(unsub); },
        registry: enterpriseSseStreams
      });
      deps.bridgeListeners.add(unsub);
      for (const p of deps.pendingCredentialPrompts.values()) {
        if (p.subject !== subject) continue;
        if (!stream.write('credential-request', p.prompt)) return;
      }
      for (const a of deps.pendingApprovalRequests.values()) {
        if (a.subject !== subject) continue;
        if (!stream.write('approval-request', a.request)) return;
      }
    }
  }));

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: `${enterpriseBasePath}/console`,
    handler: async (request: any, response: any) => {
      const allowed = admit(request);
      if (!allowed.ok) return sendJson(response, { ok: false, code: 'unauthorized' }, allowed.status);
      if (request.method !== 'GET') return sendJson(response, { ok: false, code: 'method-not-allowed' }, 405);
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'"
      });
      response.end(renderOwnerConsoleHtml());
    }
  }));

  // R2-14: Controlled Auto-Create/Push/MR Publish Gate (delegated via optional port;
  // zero static import of workshop-plugin/* so lean runtime boundary holds).
  registerOwnerPostRoute(`${enterpriseBasePath}/publish/propose`, async (body, res, subject) => {
    const grant = deps.getActiveGrant(subject);
    if (!grant) {
      return sendJson(res, { ok: false, error: { code: 'revoked', message: 'Subject not authorized' } }, 403);
    }
    const gate = deps.getPublishGate?.() ?? deps.publishGate;
    if (!gate) {
      return sendJson(
        res,
        { ok: false, error: { code: 'workshop-inactive', message: 'Controlled publish gate requires active Workshop extension' } },
        503
      );
    }
    const repoDir = asNonEmptyString(body.repoDir);
    const remoteUrl = asNonEmptyString(body.remoteUrl);
    const projectPath = asNonEmptyString(body.projectPath);
    const rawMode = asNonEmptyString(body.mode);
    const branchName = asNonEmptyString(body.branchName);
    const targetBranch = asNonEmptyString(body.targetBranch) ?? 'main';
    const version = asNonEmptyString(body.version);
    if (!repoDir || !remoteUrl || !projectPath || !branchName || !version || (rawMode !== 'create-and-push' && rawMode !== 'branch-and-mr')) {
      return sendJson(
        res,
        {
          ok: false,
          error: {
            code: 'invalid-data',
            message: 'repoDir, remoteUrl, projectPath, mode ("create-and-push" | "branch-and-mr"), branchName, and version are required'
          }
        },
        400
      );
    }
    const outcome = await gate.proposePublish({
      subject,
      authGeneration: grant.generationNumber,
      ...(asNonEmptyString(body.spaceId) ? { spaceId: asNonEmptyString(body.spaceId)! } : {}),
      ...(asNonEmptyString(body.sessionId) ? { sessionId: asNonEmptyString(body.sessionId)! } : {}),
      repoDir,
      remoteUrl,
      projectPath,
      mode: rawMode,
      branchName,
      targetBranch,
      version,
      ...(asRecord(body.validationReport) ? { validationReport: body.validationReport as unknown as AdapterValidationReport } : {})
    });
    if (!outcome.ok) {
      return sendJson(res, { ok: false, error: outcome.error }, outcome.status ?? 400);
    }
    emitBridgeEvent(Object.freeze({ kind: 'publish-gate', subject, proposal: outcome.proposal }));
    sendJson(res, { ok: true, proposal: outcome.proposal }, 200);
  });

  registerOwnerPostRoute(`${enterpriseBasePath}/publish/confirm`, async (body, res, subject) => {
    const grant = deps.getActiveGrant(subject);
    if (!grant) {
      return sendJson(res, { ok: false, error: { code: 'revoked', message: 'Subject not authorized' } }, 403);
    }
    const gate = deps.getPublishGate?.() ?? deps.publishGate;
    if (!gate) {
      return sendJson(
        res,
        { ok: false, error: { code: 'workshop-inactive', message: 'Controlled publish gate requires active Workshop extension' } },
        503
      );
    }
    const proposalId = asNonEmptyString(body.proposalId);
    if (!proposalId) {
      return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'proposalId is required' } }, 400);
    }
    // P0 #1: Explicit user rejection (`approved: false`) MUST cancel & invalidate
    // the proposal with ZERO Git execution!
    if (body.approved === false) {
      if (typeof gate.cancelPublish === 'function') {
        const cancelled = await gate.cancelPublish({ proposalId, subject });
        if (!cancelled.ok) {
          return sendJson(res, { ok: false, error: cancelled.error }, cancelled.status ?? 400);
        }
      }
      emitBridgeEvent(Object.freeze({ kind: 'publish-gate-resolved', subject, proposalId, approved: false, cancelled: true }));
      return sendJson(res, { ok: true, cancelled: true, proposalId }, 200);
    }
    // Strictly bind confirmedByHuman from authenticated local owner `subject`;
    // NEVER trust free-text approverName / confirmedByHuman from request body!
    const rawSuppliedApprover = asNonEmptyString(body.approverName) ?? asNonEmptyString(body.confirmedByHuman);
    if (rawSuppliedApprover && FORBIDDEN_APPROVER_RE.test(rawSuppliedApprover)) {
      return sendJson(
        res,
        { ok: false, error: { code: 'forbidden', message: 'Authenticated local owner confirmation is required' } },
        403
      );
    }
    const payloadHash = asNonEmptyString(body.payloadHash);
    const token = asNonEmptyString(body.token);
    const outcome = await gate.confirmPublish({
      proposalId,
      subject,
      authGeneration: grant.generationNumber,
      confirmedByHuman: `owner:${subject}`,
      ...(payloadHash ? { payloadHash } : {}),
      ...(token ? { token } : {})
    });
    if (!outcome.ok) {
      return sendJson(res, { ok: false, error: outcome.error }, outcome.status ?? 400);
    }
    emitBridgeEvent(Object.freeze({ kind: 'publish-gate-resolved', subject, proposalId, approved: true, cancelled: false }));
    sendJson(res, outcome, 200);
  });

  registerOwnerPostRoute(`${enterpriseBasePath}/owner/approve-install`, async (body, res, subject) => {
    const manifestPath = asNonEmptyString(body.manifestPath);
    if (!manifestPath || !deps.fsOps.existsSync(manifestPath)) return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'Manifest path not found' } }, 400);
    const rawApprover = asNonEmptyString(body.approvedBy) ?? asNonEmptyString(body.approverName);
    if (rawApprover && FORBIDDEN_APPROVER_RE.test(rawApprover)) {
      return sendJson(res, { ok: false, error: { code: 'forbidden', message: 'Authenticated local owner identity is required' } }, 403);
    }
    const manifest = JSON.parse(deps.fsOps.readFileSync(manifestPath, 'utf8')) as TrustedAssetPackageManifest;
    const digest = asNonEmptyString(body.approvedDigest) ?? (await computeManifestDigest(manifest));
    const ownerWsCwd = asNonEmptyString(body.workspaceCwd);
    const outcome = await deps.lifecycle.approveAndPackageAdapter({
      manifest, approvedDigest: digest, approvedBy: `owner:${subject}`,
      subject, manifestDir: deps.pathOps.dirname(manifestPath),
      ...(ownerWsCwd ? { activeWorkshopWorkspaceCwd: ownerWsCwd } : {}),
      customModulesSource: deps.lifecycle.customModulesSourceByDigest.get(digest),
      validationReport: deps.lifecycle.latestValidationReportByDigest.get(digest),
      packageAsPlugin: body.packageAsPlugin !== false, registerInProfile: body.registerInProfile !== false
    });
    if (outcome.ok) {
      deps.onAdapterApprovedAndInstalled?.({
        manifest,
        ...(ownerWsCwd ? { workspaceCwd: ownerWsCwd } : {}),
        subject
      });
    }
    sendJson(res, outcome, outcome.ok ? 200 : 400);
  });

  registerOwnerPostRoute(`${enterpriseBasePath}/owner/preview-candidate`, async (body, res, subject) => {
    const manifestPath = asNonEmptyString(body.manifestPath);
    if (!manifestPath) return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'manifestPath required' } }, 400);
    const result = await deps.lifecycle.previewCandidateManifest(manifestPath, subject);
    sendJson(res, result, result.ok ? 200 : 400);
  });

  registerOwnerPostRoute(`${enterpriseBasePath}/owner/credential`, async (body, res, subject) => {
    const sourceInstanceId = asNonEmptyString(body.sourceInstanceId);
    const mode = asNonEmptyString(body.mode);
    const requestId = asNonEmptyString(body.requestId);
    const autoSync = body.autoSync !== false;
    const finalizeOwnerCred = (result: any) => {
      if (result.ok && sourceInstanceId) {
        deps.syncRunner.clearSourceSyncBackoff(subject, sourceInstanceId);
        const resolved = deps.resolvePendingCredentialPrompt(requestId, sourceInstanceId, { ok: true });
        deps.syncRunner.ensureAutoBackgroundSync(subject, { runNow: false });
        if (autoSync && !resolved) deps.syncRunner.triggerQuietBackgroundSync(subject, { force: true });
      }
      return sendJson(res, result, result.ok ? 200 : 400);
    };
    if (mode === 'token' || mode === 'browser-session') {
      const result = mode === 'token'
        ? await deps.handleOperatorCommand('set-token', { subject, sourceInstanceId, secret: body.secret })
        : await deps.handleOperatorCommand('set-cookie', { subject, sourceInstanceId, cookieHeader: body.cookieHeader, expiresAt: asNonEmptyString(body.expiresAt) ?? new Date(Date.now() + 8 * 3600 * 1000).toISOString() });
      return finalizeOwnerCred(result);
    }
    if (mode === 'otp' || mode === 'form' || mode === 'qr') {
      const fieldsRec = asRecord(body.fields);
      const formUser = asNonEmptyString(body.username) ?? asNonEmptyString(fieldsRec?.username);
      const formPass = asNonEmptyString(body.password) ?? asNonEmptyString(fieldsRec?.password);
      const otpCode = asNonEmptyString(body.otp) ?? asNonEmptyString(body.otpCode) ?? asNonEmptyString(body.code) ?? asNonEmptyString(fieldsRec?.otpCode);
      const cookieVal = asNonEmptyString(body.cookieHeader) ?? asNonEmptyString(body.cookie) ?? asNonEmptyString(body.qrToken);
      const inst = sourceInstanceId ? deps.topologyBySource.get(sourceInstanceId) : undefined;
      const { portalUrl, isBrowserSessionTarget } = resolvePortalCredentialContext(body, subject, requestId, sourceInstanceId);
      const authBridge = deps.getWorkshopAuthBridge?.();
      if ((mode === 'form' || mode === 'otp') && (isBrowserSessionTarget || (mode === 'otp' && Boolean(portalUrl)))) {
        if (!authBridge?.executeHeadlessFormLogin || !portalUrl) {
          return sendJson(
            res,
            {
              ok: false,
              requiresVisibleBrowser: true,
              error: {
                code: 'requires-visible-browser',
                message: '当前未启用无头表单登录桥接或缺少登录页地址，请点击 [WorkNerve Agent] 受控浏览器完成登录。'
              }
            },
            422
          );
        }
        const loginFields: Record<string, string> = {};
        if (fieldsRec) {
          for (const [k, v] of Object.entries(fieldsRec)) {
            if (typeof v === 'string' && v.trim().length > 0) loginFields[k] = v;
          }
        }
        if (formUser && !loginFields.username) loginFields.username = formUser;
        if (formPass && !loginFields.password) loginFields.password = formPass;
        if (otpCode && !loginFields.otpCode) loginFields.otpCode = otpCode;
        const loginRes = await authBridge.executeHeadlessFormLogin({
          url: portalUrl,
          fields: loginFields,
          ...(otpCode ? { otpCode } : {})
        });
        if (!loginRes.ok) {
          return sendJson(
            res,
            {
              ok: false,
              requiresVisibleBrowser: loginRes.requiresVisibleBrowser !== false,
              reason: loginRes.reason,
              error: {
                code: loginRes.requiresVisibleBrowser ? 'requires-visible-browser' : 'login-failed',
                message: loginRes.reason
              }
            },
            422
          );
        }
        const result = await deps.handleOperatorCommand('set-cookie', {
          subject,
          sourceInstanceId,
          cookieHeader: loginRes.cookieHeader,
          expiresAt: loginRes.expiresAt
        });
        return finalizeOwnerCred({ ...result, authChannel: 'headless-form', finalUrl: loginRes.finalUrl });
      }
      if ((mode === 'qr' || inst?.authMode === 'browser-session') && cookieVal) {
        const result = await deps.handleOperatorCommand('set-cookie', {
          subject,
          sourceInstanceId,
          cookieHeader: cookieVal,
          expiresAt: asNonEmptyString(body.expiresAt) ?? new Date(Date.now() + 8 * 3600 * 1000).toISOString()
        });
        return finalizeOwnerCred(result);
      }
      const composedSecret =
        asNonEmptyString(body.secret) ??
        otpCode ??
        (formUser && formPass ? `${formUser}:${formPass}` : formPass ?? cookieVal);
      if (!composedSecret) {
        return sendJson(res, { ok: false, error: { code: 'invalid-data', message: `Missing credential payload for mode "${mode}"` } }, 400);
      }
      const result = await deps.handleOperatorCommand('set-token', { subject, sourceInstanceId, secret: composedSecret });
      return finalizeOwnerCred(result);
    }
    sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'Unsupported credential mode' } }, 400);
  });

  registerOwnerPostRoute(`${enterpriseBasePath}/owner/credential-refresh-qr`, async (body, res, subject) => {
    const requestId = asNonEmptyString(body.requestId) ?? asNonEmptyString(body.promptId);
    const sourceInstanceId = asNonEmptyString(body.sourceInstanceId);
    const originHost = asNonEmptyString(body.originHost);
    const { portalUrl } = resolvePortalCredentialContext(body, subject, requestId, sourceInstanceId);

    const authBridge = deps.getWorkshopAuthBridge?.();
    if (!authBridge?.captureLoginQrCode) {
      return sendJson(
        res,
        {
          ok: false,
          requiresVisibleBrowser: true,
          message: '当前未启用工作坊无头登录桥接，请改用受控浏览器完成扫码登录。'
        },
        503
      );
    }
    if (!portalUrl) {
      return sendJson(
        res,
        {
          ok: false,
          requiresVisibleBrowser: true,
          message: '缺少登录页地址，请改用受控浏览器完成登录。'
        },
        400
      );
    }
    const timeoutMs = typeof body.timeoutMs === 'number' && Number.isFinite(body.timeoutMs) ? body.timeoutMs : undefined;
    const ttlMs = typeof body.ttlMs === 'number' && Number.isFinite(body.ttlMs) ? body.ttlMs : 120_000;
    const sessionKey = `${subject}:${sourceInstanceId ?? requestId ?? originHost ?? 'default'}`;
    const qrRes = await authBridge.captureLoginQrCode({
      url: portalUrl,
      sessionKey,
      ttlMs,
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      onAuthenticated: async (payload) => {
        if (!deps.getActiveGrant(subject)) return;
        if (sourceInstanceId) {
          const stored = await deps.handleOperatorCommand('set-cookie', {
            subject,
            sourceInstanceId,
            cookieHeader: payload.cookieHeader,
            expiresAt: payload.expiresAt
          });
          if (stored?.ok) {
            deps.syncRunner.clearSourceSyncBackoff(subject, sourceInstanceId);
            const resolved = deps.resolvePendingCredentialPrompt(requestId, sourceInstanceId, { ok: true });
            deps.syncRunner.ensureAutoBackgroundSync(subject, { runNow: false });
            if (!resolved) deps.syncRunner.triggerQuietBackgroundSync(subject, { force: true });
            emitBridgeEvent(Object.freeze({ kind: 'data-changed', subject }));
          }
        } else if (requestId) {
          deps.resolvePendingCredentialPrompt(requestId, '', { ok: true });
          emitBridgeEvent(Object.freeze({ kind: 'credential-resolved', subject, requestId }));
        }
      }
    });
    if (!qrRes.ok) {
      return sendJson(
        res,
        {
          ok: false,
          requiresVisibleBrowser: qrRes.requiresVisibleBrowser !== false,
          reason: qrRes.reason,
          message: qrRes.message ?? qrRes.reason
        },
        422
      );
    }
    sendJson(
      res,
      {
        ok: true,
        qrDataUrl: qrRes.qrDataUrl,
        expiresAt: qrRes.expiresAt,
        refreshToken: qrRes.refreshToken,
        ...(qrRes.liveSessionKey ? { liveSessionKey: qrRes.liveSessionKey } : {}),
        ...(qrRes.finalUrl ? { finalUrl: qrRes.finalUrl } : {})
      },
      200
    );
  });

  registerOwnerPostRoute(`${enterpriseBasePath}/owner/credential-cancel`, async (body, res, subject) => {
    const reqId = asNonEmptyString(body.requestId) ?? asNonEmptyString(body.promptId);
    const sid = asNonEmptyString(body.sourceInstanceId) ?? '';
    const authBridge = deps.getWorkshopAuthBridge?.();
    if (authBridge?.cancelQrSession) {
      if (sid) await Promise.resolve(authBridge.cancelQrSession(`${subject}:${sid}`, 'user-cancelled')).catch(() => undefined);
      if (reqId) await Promise.resolve(authBridge.cancelQrSession(`${subject}:${reqId}`, 'user-cancelled')).catch(() => undefined);
    }
    deps.resolvePendingCredentialPrompt(reqId, sid, { ok: false, cancelled: true, reason: 'user-cancelled' });
    sendJson(res, { ok: true }, 200);
  });

  registerOwnerPostRoute(`${enterpriseBasePath}/owner/renew-cookie`, async (body, res, subject) => {
    const sourceInstanceId = asNonEmptyString(body.sourceInstanceId);
    if (!sourceInstanceId) return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'sourceInstanceId required' } }, 400);
    const result = await deps.syncRunner.renewAuthBCookieForSource({
      subject, sourceInstanceId, headed: body.headed === true,
      ...(asNonEmptyString(body.url) ? { url: asNonEmptyString(body.url) } : {}),
      ...(asNonEmptyString(body.loginUrl) ? { loginUrl: asNonEmptyString(body.loginUrl) } : {})
    });
    if (result.ok) {
      deps.syncRunner.clearSourceSyncBackoff(subject, sourceInstanceId);
      deps.syncRunner.ensureAutoBackgroundSync(subject, { runNow: false });
      if (body.autoSync !== false) deps.syncRunner.triggerQuietBackgroundSync(subject, { force: true });
    }
    sendJson(res, result, result.ok ? 200 : 400);
  });

  const opRoute = (path: string, cmd: string, buildPayload?: (body: Readonly<Record<string, unknown>>, subject: string) => unknown) =>
    registerOwnerPostRoute(path, async (body, res, subject) => {
      const r = await deps.handleOperatorCommand(cmd, buildPayload ? buildPayload(body, subject) : { subject });
      sendJson(res, r, r.ok ? 200 : 400);
    });
  opRoute(`${enterpriseBasePath}/owner/check`, 'check');
  opRoute(`${enterpriseBasePath}/owner/sync`, 'sync', (b, s) => ({ subject: s, force: b.force !== false, reconcileBaseline: b.reconcileBaseline === true }));
  opRoute(`${enterpriseBasePath}/owner/grant`, 'grant');
  opRoute(`${enterpriseBasePath}/owner/revoke`, 'revoke');
  registerOwnerPostRoute(`${enterpriseBasePath}/owner/schedule`, async (body, res) => {
    const sec = typeof body.intervalSec === 'number' ? body.intervalSec : Number(body.intervalSec ?? 0);
    sendJson(res, { ok: true, schedule: deps.syncRunner.updateSyncSchedule(sec, { explicit: true }) }, 200);
  });
}
