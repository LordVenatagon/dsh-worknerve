import {
  isValidAllowedHost,
  isValidCapabilityKey,
  isValidIdentifier,
  validatePluginManifest,
  type AdapterAuthMode,
  type AdapterCapabilityKey,
  type AdapterPlugin,
  type AdapterResult,
  type CapabilityDeclaration,
  type ReadPort,
  type SourceTopologyInstance
} from '@worknerve/contracts/adapter-sdk';

export type BoundSourceInstance = Readonly<{
  instanceId: string;
  sourceInstanceId: string;
  pluginId: string;
  pluginVersion: string;
  label: string;
  environment?: string;
  targetPlatformVersion?: string;
  capability: CapabilityDeclaration;
  authMode: AdapterAuthMode;
  allowedHosts: readonly string[];
  allowedOperations: readonly string[];
  scopeConfig: Readonly<Record<string, unknown>>;
  plugin: AdapterPlugin;
}>;

export type OpenPluginRegistry = Readonly<{
  resolve(pluginId: string, pluginVersion: string): AdapterPlugin | undefined;
  register(plugin: AdapterPlugin): AdapterResult<void>;
  list(): readonly Readonly<{ pluginId: string; pluginVersion: string }>[];
  bindInstance(
    topology: SourceTopologyInstance,
    capabilityKey: AdapterCapabilityKey
  ): AdapterResult<BoundSourceInstance>;
}>;

function pluginKey(pluginId: string, pluginVersion: string): string {
  return `${pluginId}@${pluginVersion}`;
}

/**
 * Open, validated plugin registry. Unlike the initial closed two-source seam,
 * any public platform plugin (GitLab, Jenkins, GitHub, iCalendar) or reviewed
 * enterprise custom plugin implementing the SDK contract can be registered and
 * bound to N independent SourceInstances.
 */
export function createOpenPluginRegistry(plugins: readonly AdapterPlugin[]): OpenPluginRegistry {
  const byKey = new Map<string, AdapterPlugin>();
  for (const plugin of plugins) {
    if (!plugin || typeof plugin !== 'object') throw new Error('Invalid adapter plugin');
    const valid = validatePluginManifest(plugin.manifest);
    if (!valid.ok) throw new Error(`Invalid adapter plugin manifest: ${valid.reason}`);
    if (!plugin.connector || typeof plugin.connector.check !== 'function' ||
        typeof plugin.connector.readPage !== 'function' ||
        !plugin.mapper || typeof plugin.mapper.map !== 'function') {
      throw new Error(`Incomplete adapter plugin implementation: ${plugin.manifest.pluginId}`);
    }
    const key = pluginKey(plugin.manifest.pluginId, plugin.manifest.pluginVersion);
    if (byKey.has(key)) throw new Error(`Duplicate adapter plugin registration: ${key}`);
    byKey.set(key, Object.freeze({
      manifest: plugin.manifest,
      connector: plugin.connector,
      mapper: plugin.mapper
    }));
  }

  return Object.freeze({
    resolve(pluginId: string, pluginVersion: string) {
      return byKey.get(pluginKey(pluginId, pluginVersion));
    },
    register(plugin: AdapterPlugin): AdapterResult<void> {
      const check = validatePluginManifest(plugin?.manifest);
      if (!check.ok) {
        return { ok: false, error: { code: 'invalid-data', message: `Invalid plugin manifest: ${check.reason}` } };
      }
      const key = pluginKey(plugin.manifest.pluginId, plugin.manifest.pluginVersion);
      if (byKey.has(key)) {
        return { ok: true, value: undefined };
      }
      byKey.set(key, Object.freeze({
        manifest: plugin.manifest,
        connector: plugin.connector,
        mapper: plugin.mapper
      }));
      return { ok: true, value: undefined };
    },
    list() {
      return Object.freeze([...byKey.values()].map(p => Object.freeze({
        pluginId: p.manifest.pluginId,
        pluginVersion: p.manifest.pluginVersion
      })));
    },
    bindInstance(topology: SourceTopologyInstance, capabilityKey: AdapterCapabilityKey): AdapterResult<BoundSourceInstance> {
      if (!topology || !isValidIdentifier(topology.instanceId) || !isValidIdentifier(topology.sourceInstanceId) ||
          !isValidIdentifier(topology.pluginId) || !isValidIdentifier(topology.pluginVersion) ||
          !isValidCapabilityKey(capabilityKey)) {
        return { ok: false, error: { code: 'invalid-data', message: 'Invalid source topology binding' } };
      }
      const plugin = byKey.get(pluginKey(topology.pluginId, topology.pluginVersion));
      if (!plugin) {
        return { ok: false, error: { code: 'unsupported', message: `Plugin not registered: ${topology.pluginId}@${topology.pluginVersion}` } };
      }
      if (!plugin.manifest.supportedAuthModes.includes(topology.authMode)) {
        return { ok: false, error: { code: 'unsupported', message: `Auth mode ${topology.authMode} unsupported by plugin` } };
      }
      const capability = plugin.manifest.capabilities.find(c => c.key === capabilityKey);
      if (!capability) {
        return { ok: false, error: { code: 'unsupported', message: `Capability ${capabilityKey} unsupported by plugin` } };
      }
      if (!Array.isArray(topology.allowedHosts) || topology.allowedHosts.some(h => !isValidAllowedHost(h))) {
        return { ok: false, error: { code: 'invalid-data', message: 'Invalid allowedHosts declaration' } };
      }
      const declaredOps = new Set(plugin.manifest.operations.map(o => o.key));
      const capOps = new Set(capability.operationKeys);
      if (!Array.isArray(topology.allowedOperations) || topology.allowedOperations.length === 0) {
        return { ok: false, error: { code: 'invalid-data', message: 'Instance must declare allowedOperations' } };
      }
      for (const op of topology.allowedOperations) {
        if (!declaredOps.has(op)) {
          return { ok: false, error: { code: 'forbidden', message: `Undeclared operation: ${op}` } };
        }
      }
      const permittedForCapability = topology.allowedOperations.filter(op => capOps.has(op));
      if (permittedForCapability.length === 0) {
        return { ok: false, error: { code: 'forbidden', message: `No allowed operations for capability ${capabilityKey}` } };
      }

      return {
        ok: true,
        value: Object.freeze({
          instanceId: topology.instanceId,
          sourceInstanceId: topology.sourceInstanceId,
          pluginId: topology.pluginId,
          pluginVersion: topology.pluginVersion,
          label: topology.label,
          ...(topology.environment ? { environment: topology.environment } : {}),
          ...(topology.targetPlatformVersion ? { targetPlatformVersion: topology.targetPlatformVersion } : {}),
          capability,
          authMode: topology.authMode,
          allowedHosts: Object.freeze([...topology.allowedHosts]),
          allowedOperations: Object.freeze(permittedForCapability),
          scopeConfig: Object.freeze({ ...topology.scopeConfig }),
          plugin
        })
      };
    }
  });
}

export type ResolvedCredentialHandle =
  | Readonly<{ mode: 'public' }>
  | Readonly<{ mode: 'token'; handleId: string }>
  | Readonly<{ mode: 'browser-session'; handleId: string; expiresAt: string }>;

export type ScopedTransportRequest = Readonly<{
  sourceInstanceId: string;
  operationKey: string;
  params: Readonly<Record<string, unknown>>;
  allowedHosts: readonly string[];
  credential: ResolvedCredentialHandle;
  signal: AbortSignal;
}>;

export type ScopedReadPortOptions = Readonly<{
  binding: BoundSourceInstance;
  isAuthorized: () => boolean;
  resolveCredential: (sourceInstanceId: string, authMode: AdapterAuthMode) => AdapterResult<ResolvedCredentialHandle>;
  transport: (req: ScopedTransportRequest) => Promise<AdapterResult<unknown>>;
}>;

/**
 * Capability-injected ReadPort enforced by Core.
 * Checks revocation, cancellation, operation allow-list and credential
 * validity BEFORE and AFTER transport so revoked or stale reads fail closed.
 */
export function createScopedReadPort(options: ScopedReadPortOptions): ReadPort {
  const allowedOps = new Set(options.binding.allowedOperations);
  return Object.freeze({
    async read(operationKey, params, signal): Promise<AdapterResult<unknown>> {
      if (signal.aborted) {
        return { ok: false, error: { code: 'cancelled', message: 'Read aborted before dispatch' } };
      }
      if (!options.isAuthorized()) {
        return { ok: false, error: { code: 'revoked', message: 'Authorization revoked or stale epoch' } };
      }
      if (!allowedOps.has(operationKey)) {
        return { ok: false, error: { code: 'forbidden', message: `Operation not allow-listed: ${operationKey}` } };
      }
      const cred = options.resolveCredential(options.binding.sourceInstanceId, options.binding.authMode);
      if (!cred.ok) return cred;
      if (cred.value.mode !== options.binding.authMode) {
        return { ok: false, error: { code: 'unauthenticated', message: 'Credential authMode mismatch' } };
      }
      const safeParams = params && typeof params === 'object' && !Array.isArray(params)
        ? Object.freeze({ ...params })
        : Object.freeze({});
      const result = await options.transport({
        sourceInstanceId: options.binding.sourceInstanceId,
        operationKey,
        params: safeParams,
        allowedHosts: options.binding.allowedHosts,
        credential: cred.value,
        signal
      });
      if (signal.aborted) {
        return { ok: false, error: { code: 'cancelled', message: 'Read aborted during transport' } };
      }
      if (!options.isAuthorized()) {
        return { ok: false, error: { code: 'revoked', message: 'Authorization revoked while in flight' } };
      }
      return result;
    }
  });
}
