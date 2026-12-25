// Generates a real, self-contained, installable DSH plugin package
// (`@worknerve-enterprise/<slug>-adapter`) from a human-approved zero-secret
// Enterprise Adapter manifest, and optionally registers it into the active
// DSH profile so it appears natively in DSH `插件 -> 已安装插件`.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  ADAPTER_SDK_VERSION,
  findForbiddenSecretPath,
  validateAssetPackageManifest,
  type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';

export const BASE_ENTERPRISE_ADAPTER_TEMPLATE = Object.freeze({
  description: '基础企业 Adapter 模板（6 层零凭据骨架）：直接基于此结构按公司实际平台增删数据源、修改地址/项目/Job、调整关联规则与企业规范即可，无需从零手写。',
  packageId: 'enterprise.myorg.adapter',
  packageVersion: '1.0.0',
  scope: 'enterprise' as const,
  protocolVersion: '1.0.0-rc.2',
  sdkVersion: ADAPTER_SDK_VERSION,
  topology: [
    {
      instanceId: 'portal-main',
      sourceInstanceId: 'portal-main',
      pluginId: 'enterprise.myorg.portal',
      pluginVersion: '1.0.0',
      label: '自研需求与待办门户（按需保留或删除）',
      authMode: 'browser-session',
      allowedHosts: ['portal.corp.internal'],
      allowedOperations: ['portal.req.query', 'portal.todo.list'],
      scopeConfig: {
        baseUrl: 'https://portal.corp.internal',
        reqEndpoint: {
          method: 'POST',
          path: '/api/requirements/search',
          itemsPath: 'data.records',
          fieldMap: { id: 'id', displayId: 'code', title: 'title', status: 'status', plannedDate: 'plannedDate', owner: 'owner' }
        },
        todoEndpoint: {
          method: 'GET',
          path: '/api/todos',
          itemsPath: 'data.items',
          fieldMap: { id: 'id', displayId: 'code', title: 'title', status: 'status', plannedDate: 'dueDate', assignee: 'owner', requirementRef: 'reqCode' }
        }
      }
    },
    {
      instanceId: 'gitlab-main',
      sourceInstanceId: 'gitlab-main',
      pluginId: 'public.gitlab',
      pluginVersion: '1.0.0',
      label: 'GitLab 代码仓',
      authMode: 'token',
      allowedHosts: ['gitlab.corp.internal'],
      allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
      scopeConfig: { baseUrl: 'https://gitlab.corp.internal', projects: ['group/repo'] }
    },
    {
      instanceId: 'jenkins-main',
      sourceInstanceId: 'jenkins-main',
      pluginId: 'public.jenkins',
      pluginVersion: '1.0.0',
      label: 'Jenkins 构建发布',
      authMode: 'token',
      allowedHosts: ['jenkins.corp.internal'],
      allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
      scopeConfig: { baseUrl: 'https://jenkins.corp.internal', jobs: ['service-sit'], environment: 'SIT' }
    }
  ],
  correlationRules: [
    {
      ruleId: 'corr-code-req',
      version: '1',
      description: '通过分支名/提交标题中的需求编号关联需求',
      fromKinds: ['code.branch', 'code.commit', 'code.merge-request'],
      targetKind: 'work.requirement',
      relationType: 'implements',
      matchMode: 'exact-display-id',
      sourceField: 'title',
      pattern: '([A-Z]+-\\d{4}-\\d{2}|REQ-\\d+)',
      groupKey: 'corr',
      evidenceRefs: ['starter-template']
    }
  ],
  standards: [
    {
      standardId: 'std-git-commit',
      version: '1.0.0',
      category: 'git-commit',
      title: '代码提交需关联需求或任务编号',
      summary: '提交信息与 MR 标题需携带需求或任务编号以便自动关联交付证据',
      rules: ['提交信息格式：feat(<REQ-ID>): <摘要>', '合并前需通过对应环境构建检查']
    }
  ],
  layers: [
    {
      layerId: 'enterprise-delivery-evidence',
      version: '1',
      title: '企业交付证据层',
      description: '聚合关联代码提交、MR 与构建发布记录',
      presentation: 'timeline-track',
      defaultVisible: true,
      order: 10,
      groupKey: 'custom-layers',
      filter: { entityKinds: ['code.commit', 'code.merge-request', 'delivery.build', 'work.requirement'] }
    }
  ]
});

export function slugifyPackageId(packageId: string): string {
  const cleaned = packageId
    .toLowerCase()
    .replace(/^enterprise\./, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'enterprise-adapter';
}

export type PackagedAdapterResult = Readonly<{
  pluginName: string;
  pluginDir: string;
  version: string;
  digest: string;
  registeredInProfile: boolean;
  profilePath?: string;
}>;

function renderAdapterPluginHostJs(pluginName: string): string {
  return `// Auto-generated installable WorkNerve Enterprise Adapter DSH Plugin.
// Strictly declarative & zero-secret: loads ./manifest.json and registers
// it into the installed @worknerve/dsh-plugin runtime service.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = ${JSON.stringify(pluginName)};
export const inject = ['worknerveEnterprise'];

export async function apply(ctx) {
  const root = dirname(fileURLToPath(import.meta.url));
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  const approval = JSON.parse(readFileSync(join(root, 'approval.json'), 'utf8'));
  await ctx.worknerveEnterprise.registerAdapterPlugin({
    pluginName: name,
    pluginDir: root,
    manifest,
    approval
  });
}
`;
}

function detectActiveDshProfileDir(): string | undefined {
  const envHome = process.env.DSH_HOME?.trim();
  const userHome = process.env.USERPROFILE?.trim() || process.env.HOME?.trim();
  const dshHome = envHome || (userHome ? join(userHome, '.dsh') : undefined);
  if (!dshHome) return undefined;
  const profilesDir = join(dshHome, 'profiles');
  if (!existsSync(profilesDir)) return undefined;

  // Prefer explicit --profile <name> from process.argv if present
  const profileFlagIdx = process.argv.indexOf('--profile');
  const explicitName = profileFlagIdx >= 0 ? process.argv[profileFlagIdx + 1] : undefined;
  if (explicitName && existsSync(join(profilesDir, explicitName, 'package.json'))) {
    return join(profilesDir, explicitName);
  }
  if (existsSync(join(profilesDir, 'desktop', 'package.json'))) {
    return join(profilesDir, 'desktop');
  }
  try {
    const candidates = readdirSync(profilesDir).filter(d => existsSync(join(profilesDir, d, 'package.json')));
    if (candidates.length === 1) return join(profilesDir, candidates[0]);
  } catch {
    /* ignore */
  }
  return undefined;
}

/**
 * Packages an approved zero-secret Enterprise Adapter manifest into a real,
 * self-contained DSH plugin directory (`@worknerve-enterprise/<slug>-adapter`)
 * and registers it into the active DSH profile when available.
 */
export function packageEnterpriseAdapterPlugin(params: Readonly<{
  manifest: TrustedAssetPackageManifest;
  approvedDigest: string;
  approvedBy: string;
  approvedAt: string;
  adaptersRootDir: string;
  registerInProfile?: boolean;
}>): PackagedAdapterResult {
  const secretHit = findForbiddenSecretPath(params.manifest);
  if (secretHit) {
    throw new Error(`Forbidden secret in manifest at ${secretHit}`);
  }
  const valid = validateAssetPackageManifest(params.manifest);
  if (!valid.ok) {
    throw new Error(`Invalid manifest: ${valid.reason}`);
  }

  const slug = slugifyPackageId(params.manifest.packageId);
  const pluginName = `@worknerve-enterprise/${slug}`;
  const pluginDir = resolve(params.adaptersRootDir, slug);
  mkdirSync(pluginDir, { recursive: true });

  const platforms = [...new Set(params.manifest.topology.map(t => t.label || t.pluginId))].slice(0, 6).join(' / ');
  const description = `WorkNerve 企业 Adapter 制品（${params.manifest.packageId} · ${params.manifest.topology.length} 个数据源：${platforms}）`;

  writeFileSync(
    join(pluginDir, 'package.json'),
    JSON.stringify(
      {
        name: pluginName,
        version: params.manifest.packageVersion,
        description,
        license: 'Apache-2.0',
        private: true,
        type: 'module',
        main: './host.js',
        exports: {
          '.': './host.js',
          './manifest.json': './manifest.json',
          './package.json': './package.json'
        },
        dsh: {
          bundle: { patch: './cordis.patch.yml' }
        }
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  writeFileSync(
    join(pluginDir, 'cordis.patch.yml'),
    [
      `# Auto-generated WorkNerve Enterprise Adapter bundle patch (${pluginName})`,
      '- insert:',
      `    - id: worknerve-adapter-${slug}`,
      `      name: ${JSON.stringify(pluginName)}`
    ].join('\n') + '\n',
    'utf8'
  );

  writeFileSync(join(pluginDir, 'manifest.json'), JSON.stringify(params.manifest, null, 2) + '\n', 'utf8');
  writeFileSync(
    join(pluginDir, 'approval.json'),
    JSON.stringify(
      {
        approvedDigest: params.approvedDigest,
        approvedBy: params.approvedBy,
        approvedAt: params.approvedAt
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
  writeFileSync(join(pluginDir, 'host.js'), renderAdapterPluginHostJs(pluginName), 'utf8');

  let registeredInProfile = false;
  let profilePath: string | undefined;

  if (params.registerInProfile !== false) {
    const profileDir = detectActiveDshProfileDir();
    if (profileDir) {
      try {
        const pkgJsonPath = join(profileDir, 'package.json');
        const profilePkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as Record<string, any>;
        const targetNodeModDir = join(profileDir, 'node_modules', '@worknerve-enterprise', slug);
        rmSync(targetNodeModDir, { recursive: true, force: true });
        mkdirSync(join(profileDir, 'node_modules', '@worknerve-enterprise'), { recursive: true });
        cpSync(pluginDir, targetNodeModDir, { recursive: true });

        profilePkg.dependencies = profilePkg.dependencies ?? {};
        profilePkg.dependencies[pluginName] = params.manifest.packageVersion;
        profilePkg.dsh = profilePkg.dsh ?? {};
        profilePkg.dsh.profile = profilePkg.dsh.profile ?? {};
        const bundles: string[] = Array.isArray(profilePkg.dsh.profile.bundles)
          ? [...profilePkg.dsh.profile.bundles]
          : [];
        if (!bundles.includes(pluginName)) {
          bundles.push(pluginName);
          profilePkg.dsh.profile.bundles = bundles;
        }
        writeFileSync(pkgJsonPath, JSON.stringify(profilePkg, null, 2) + '\n', 'utf8');
        registeredInProfile = true;
        profilePath = pkgJsonPath;
      } catch {
        /* non-fatal if profile directory is read-only */
      }
    }
  }

  return Object.freeze({
    pluginName,
    pluginDir,
    version: params.manifest.packageVersion,
    digest: params.approvedDigest,
    registeredInProfile,
    ...(profilePath ? { profilePath } : {})
  });
}
