export type RequirementView = Readonly<{
  id: string;
  title: string;
  plannedDate: string;
}>;

export type ViewRequest = Readonly<{
  capability: string;
  requirementId?: string;
}>;

export type ViewResult =
  | Readonly<{
      status: 'ok';
      requirements: readonly RequirementView[];
      coverage: 'complete' | 'unknown';
    }>
  | Readonly<{ status: 'unavailable' | 'unsupported' | 'cancelled' }>;

export type ContextCoverage = 'complete' | 'partial' | 'unknown';
export type ContextNodeKind = 'requirement' | 'phase' | 'milestone';
export type ContextNodeState = 'done' | 'current' | 'next' | 'later';
export type ContextRelation = 'has-phase' | 'next';
export type ContextNodeField = 'label' | 'state' | 'plannedDate';
export type ContextEvidenceField = 'label' | 'observedAt' | 'source' | 'version';
export type ContextLimitation =
  | 'source-partial'
  | 'source-unknown'
  | 'invalid-source-record'
  | 'node-budget'
  | 'edge-budget'
  | 'depth-budget'
  | 'evidence-budget';

// Narrow resources checked by Authorization before Context projects a node,
// edge, evidence item or an optional field. They are internal trusted ports,
// not additional wire fields.
export type ContextResourceRef =
  | Readonly<{ kind: 'node'; requirementId: string; nodeId: string }>
  | Readonly<{ kind: 'node-field'; requirementId: string; nodeId: string; field: ContextNodeField }>
  | Readonly<{ kind: 'edge'; requirementId: string; edgeId: string }>
  | Readonly<{ kind: 'evidence'; requirementId: string; evidenceId: string }>
  | Readonly<{
      kind: 'evidence-field';
      requirementId: string;
      evidenceId: string;
      field: ContextEvidenceField;
    }>;

export type ContextNodeView = Readonly<{
  id: string;
  kind: ContextNodeKind;
  label?: string;
  state?: ContextNodeState;
  plannedDate?: string;
}>;

export type ContextEdgeView = Readonly<{
  id: string;
  from: string;
  to: string;
  relation: ContextRelation;
}>;

export type ContextEvidenceView = Readonly<{
  id: string;
  nodeId: string;
  label?: string;
  observedAt?: string;
  source?: string;
  version?: number;
}>;

export type RequirementContextResult =
  | Readonly<{
      status: 'ok';
      requirementId: string;
      version: string;
      quality: Readonly<{
        coverage: ContextCoverage;
        limitations: readonly ContextLimitation[];
      }>;
      counts: Readonly<{ nodes: number; edges: number; evidence: number }>;
      nodes: readonly ContextNodeView[];
      edges: readonly ContextEdgeView[];
      evidence: readonly ContextEvidenceView[];
    }>
  | Readonly<{ status: 'unavailable' | 'unsupported' | 'cancelled' }>;

export type ViewQueryResult = ViewResult | RequirementContextResult;

export interface ViewClient {
  query(request: ViewRequest, signal?: AbortSignal): Promise<ViewQueryResult>;
  onClose(listener: () => void): () => void;
}
