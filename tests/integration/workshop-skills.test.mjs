import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  ADAPTER_SDK_VERSION,
  findForbiddenSecretPath
} from '../../packages/contracts/src/adapter-sdk.ts';
import { BUNDLED_WORKNERVE_SKILLS } from '../../packages/dsh-plugin/src/backend/enterprise-workshop-host.ts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const skillsRoot = resolve(repoRoot, 'packages', 'dsh-plugin', 'skills');

const EXPECTED_SKILLS = [
  {
    name: 'worknerve-adapter-init',
    role: 'init',
    reference: null
  },
  {
    name: 'worknerve-platform-inspector',
    role: 'inspector',
    reference: 'references/browser-exploration-l0-l2.md'
  },
  {
    name: 'worknerve-adapter-builder',
    role: 'builder',
    reference: 'references/sdk-and-six-layers.md'
  },
  {
    name: 'worknerve-adapter-evolution',
    role: 'evolution',
    reference: 'references/updates-and-dual-network.md'
  },
  {
    name: 'worknerve-member-onboarding',
    role: 'onboarding',
    reference: 'references/member-connection-and-perception.md'
  },
  {
    name: 'worknerve-standards-curator',
    role: 'standards-curator',
    reference: null
  }
];

const SECRET_PATTERNS = [
  { label: 'embedded-url-credentials', re: /\b[a-z]+:\/\/[^/\s:@`]+:[^/\s@`]+@/i },
  { label: 'query-string-secret', re: /[?&](?:token|access_token|api_key|apikey|secret|password|sig)=[^&\s`]+/i },
  { label: 'bearer-token-value', re: /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/i },
  { label: 'github-or-gitlab-pat', re: /\b(?:ghp|gho|ghu|ghs|ghr|glpat)-[A-Za-z0-9_-]{12,}/i },
  { label: 'cookie-header-value', re: /(?:^|\s)(?:Set-)?Cookie:\s*[A-Za-z0-9_.-]+=[^;\s`]+/im },
  { label: 'private-token-header-value', re: /PRIVATE-TOKEN:\s*[A-Za-z0-9._-]{6,}/i },
  { label: 'pem-private-key', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ }
];

function parseFrontmatter(markdown, filePath) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(markdown);
  assert.ok(match, `Missing YAML frontmatter delimiters in ${filePath}`);
  const frontmatter = YAML.parse(match[1]);
  assert.ok(
    frontmatter && typeof frontmatter === 'object' && !Array.isArray(frontmatter),
    `YAML frontmatter must parse to a plain object in ${filePath}`
  );
  return { frontmatter, body: match[2] };
}

function extractRelativeMarkdownLinks(markdown) {
  const links = [];
  const linkRe = /\[[^\]]+\]\(([^)\s]+)\)/g;
  for (const match of markdown.matchAll(linkRe)) {
    const rawTarget = match[1];
    if (/^(?:https?:|mailto:|#)/i.test(rawTarget)) continue;
    const cleanPath = rawTarget.split('#')[0];
    if (cleanPath.length > 0) links.push(cleanPath);
  }
  return links;
}

async function readSkillBundle(spec) {
  const dir = resolve(skillsRoot, spec.name);
  const skillPath = resolve(dir, 'SKILL.md');
  const [skillStat, skillText] = await Promise.all([
    lstat(skillPath),
    readFile(skillPath, 'utf8')
  ]);
  assert.equal(skillStat.isSymbolicLink(), false, `${skillPath} must not be a symlink`);
  if (!spec.reference) {
    return {
      dir,
      skillPath,
      refPath: null,
      skillText,
      refText: '',
      combined: skillText
    };
  }
  const refPath = resolve(dir, spec.reference);
  const [refStat, refText] = await Promise.all([
    lstat(refPath),
    readFile(refPath, 'utf8')
  ]);
  assert.equal(refStat.isSymbolicLink(), false, `${refPath} must not be a symlink`);
  return {
    dir,
    skillPath,
    refPath,
    skillText,
    refText,
    combined: `${skillText}\n\n${refText}`
  };
}

test('all 6 WorkNerve Workshop SKILL.md files (with worknerve-adapter-init first) and progressive-disclosure references exist with valid YAML frontmatter and concise structure', async () => {
  assert.equal(BUNDLED_WORKNERVE_SKILLS.length, 6);
  assert.equal(BUNDLED_WORKNERVE_SKILLS[0], 'worknerve-adapter-init');
  assert.deepEqual(
    [...BUNDLED_WORKNERVE_SKILLS],
    EXPECTED_SKILLS.map(s => s.name)
  );
  for (const spec of EXPECTED_SKILLS) {
    const bundle = await readSkillBundle(spec);
    const { frontmatter, body } = parseFrontmatter(bundle.skillText, bundle.skillPath);

    assert.equal(frontmatter.name, spec.name, `Frontmatter name must match directory ${spec.name}`);
    assert.match(frontmatter.name, /^[a-z0-9-]+$/, 'Skill name must be kebab-case');
    assert.equal(typeof frontmatter.description, 'string');
    assert.ok(frontmatter.description.trim().length >= 40, `Description too short in ${spec.name}`);

    assert.ok(
      frontmatter.metadata && typeof frontmatter.metadata === 'object' && !Array.isArray(frontmatter.metadata),
      `Frontmatter metadata object is required in ${spec.name}`
    );
    assert.equal(frontmatter.metadata['worknerve-role'], spec.role);
    assert.equal(frontmatter.metadata['worknerve-sdk-version'], ADAPTER_SDK_VERSION);
    assert.ok(frontmatter.metadata['worknerve-asset-revision'], `Missing worknerve-asset-revision in ${spec.name}`);
    assert.equal(findForbiddenSecretPath(frontmatter), undefined, `Secret-like key in frontmatter of ${spec.name}`);

    // Concise progressive-disclosure SKILL.md structure (detail lives in references/)
    const lines = bundle.skillText.split(/\r?\n/);
    assert.ok(lines.length <= 120, `${spec.name}/SKILL.md should stay concise (<= 120 lines, got ${lines.length})`);
    assert.ok(
      bundle.skillText.length <= 7500,
      `${spec.name}/SKILL.md should stay concise (<= 7500 chars, got ${bundle.skillText.length})`
    );
    assert.match(body, /^##\s+Scope/m, `${spec.name}/SKILL.md missing Scope section`);
    assert.match(body, /^##\s+Hard Safety Boundaries/m, `${spec.name}/SKILL.md missing Hard Safety Boundaries section`);

    if (spec.reference) {
      const links = extractRelativeMarkdownLinks(bundle.skillText);
      assert.ok(
        links.includes(spec.reference),
        `${spec.name}/SKILL.md must link to ${spec.reference}`
      );
    }
  }
});

test('all referenced relative paths across all 6 Skills and references resolve strictly inside each skill directory', async () => {
  for (const spec of EXPECTED_SKILLS) {
    const bundle = await readSkillBundle(spec);
    const files = [
      { path: bundle.skillPath, text: bundle.skillText },
      ...(bundle.refPath ? [{ path: bundle.refPath, text: bundle.refText }] : [])
    ];

    for (const file of files) {
      const links = extractRelativeMarkdownLinks(file.text);
      for (const link of links) {
        const resolved = resolve(dirname(file.path), link);
        const relToSkill = relative(bundle.dir, resolved);
        assert.ok(
          relToSkill && !relToSkill.startsWith('..') && !resolve(relToSkill).startsWith('..'),
          `Path traversal outside skill root is forbidden: ${link} in ${file.path}`
        );
        const st = await lstat(resolved);
        assert.equal(st.isFile(), true, `Referenced path is not a regular file: ${link} in ${file.path}`);
        assert.equal(st.isSymbolicLink(), false, `Referenced file must not be a symlink: ${link}`);
      }
    }
  }
});

test('zero secret or credential patterns appear in any Workshop Skill or reference file', async () => {
  for (const spec of EXPECTED_SKILLS) {
    const bundle = await readSkillBundle(spec);
    const entries = [
      ['SKILL.md', bundle.skillText],
      ...(spec.reference ? [[spec.reference, bundle.refText]] : [])
    ];
    for (const [label, text] of entries) {
      for (const { label: patLabel, re } of SECRET_PATTERNS) {
        assert.equal(
          re.test(text),
          false,
          `Detected forbidden secret pattern (${patLabel}) in ${spec.name}/${label}`
        );
      }
    }
  }
});

test('explicit safety boundaries are documented across all 6 Workshop Skills', async () => {
  const init = await readSkillBundle(EXPECTED_SKILLS[0]);
  const inspector = await readSkillBundle(EXPECTED_SKILLS[1]);
  const builder = await readSkillBundle(EXPECTED_SKILLS[2]);
  const evolution = await readSkillBundle(EXPECTED_SKILLS[3]);
  const onboarding = await readSkillBundle(EXPECTED_SKILLS[4]);
  const curator = await readSkillBundle(EXPECTED_SKILLS[5]);

  // No self-approval across workflow/authoring/evolution/curation Skills
  for (const [name, bundle] of [['init', init], ['inspector', inspector], ['builder', builder], ['evolution', evolution], ['curator', curator]]) {
    assert.match(bundle.combined, /no self-approval|never self-approve/i, `${name} must prohibit self-approval`);
    assert.match(bundle.combined, /Auth-B/i, `${name} must address Auth-B cookie boundary`);
    assert.match(bundle.combined, /cookie/i, `${name} must mention cookie isolation`);
  }
  assert.match(curator.combined, /readOnly:\s*true/);
  assert.match(curator.combined, /findForbiddenSecretPath/);
  assert.match(curator.combined, /standard-refresh/);
  assert.match(init.combined, /worknerve_workshop_workflow/);
  assert.match(init.combined, /S0_DISCOVER[\s\S]*S1_PROBE[\s\S]*S2_AUTHOR[\s\S]*S3_DRY_RUN[\s\S]*S4_APPROVE[\s\S]*S5_MEMBER_VERIFY/);
  assert.match(onboarding.combined, /Auth-B/i);
  assert.match(onboarding.combined, /worknerve_connect_source/);
  assert.match(onboarding.combined, /PER-002/);
  assert.match(onboarding.combined, /leaveSpace/);

  // L2 write guard and readOnly: true boundary
  assert.match(inspector.combined, /L2-write-guard|L2 write guard/i);
  assert.match(inspector.combined, /readOnly:\s*true/);
  assert.match(inspector.combined, /stays strictly local|local Credential Broker/i);

  assert.match(builder.combined, /readOnly:\s*true/);
  assert.match(builder.combined, /L2 write/i);
  assert.match(builder.combined, /SHA-256/i);
  assert.match(builder.combined, /never modify|contract tampering|hidden.*oracle/i);

  assert.match(evolution.combined, /KnowledgeGuard/);
  assert.match(evolution.combined, /SHA-256/i);
  assert.match(evolution.combined, /never.*restore revoked|revoked authorization/i);
  assert.match(evolution.combined, /known-bad/i);
});

test('Inspector Skill covers business-goal inspection, Auth-A/B/C, L0-L2 browser exploration, POST queries, offline bundle, and grouped questions', async () => {
  const inspector = await readSkillBundle(EXPECTED_SKILLS[1]);

  assert.match(inspector.combined, /business.*goal|consumption goal/i);
  assert.match(inspector.combined, /Auth-A/i);
  assert.match(inspector.combined, /Auth-B/i);
  assert.match(inspector.combined, /Auth-C/i);
  assert.match(inspector.combined, /L0-passive|L0 passive/i);
  assert.match(inspector.combined, /L1-read-probe|L1 allow-listed read/i);
  assert.match(inspector.combined, /POST.*query|POST.*read/i);
  assert.match(inspector.combined, /L2-write-guard|L2 write/i);
  assert.match(inspector.combined, /SanitizedObservationBundle/);
  assert.match(inspector.combined, /air-gapped|dual-network/i);
  assert.match(inspector.combined, /findForbiddenSecretPath/);
  assert.match(inspector.combined, /standalone todo/i);
  assert.match(inspector.combined, /requirementRef/);
  assert.match(inspector.combined, /Jenkins[\s\S]*branch[\s\S]*(?:MR|commit)/i);
  assert.match(inspector.combined, /candidate/i);
});

test('Builder Skill covers public plugins, targetPlatformVersion, custom SDK Connector/Mapper, 6-layer zero-secret substrate, and holdout verification', async () => {
  const builder = await readSkillBundle(EXPECTED_SKILLS[2]);

  assert.match(builder.combined, /public\.gitlab/);
  assert.match(builder.combined, /public\.jenkins/);
  assert.match(builder.combined, /multi-instance/i);
  assert.match(builder.combined, /public\.ical/);
  assert.match(builder.combined, /public\.github/);
  assert.match(builder.combined, /targetPlatformVersion/);
  assert.match(builder.combined, /@worknerve\/contracts\/adapter-sdk/);
  assert.match(builder.combined, /SourceConnector/);
  assert.match(builder.combined, /SemanticMapper/);
  assert.match(builder.combined, /ReadPort/);
  assert.match(builder.combined, /TrustedAssetPackageManifest/);
  for (let layer = 1; layer <= 6; layer += 1) {
    assert.match(builder.combined, new RegExp(`Layer ${layer}`, 'i'), `Missing Layer ${layer} documentation`);
  }
  assert.match(builder.combined, /git-commit/i);
  assert.match(builder.combined, /branch-naming/i);
  assert.match(builder.combined, /calendarPolicy/);
  assert.match(builder.combined, /enterprise-freeze[\s\S]*enterprise-workday[\s\S]*public-statutory/);
  assert.match(builder.combined, /holdout verification/i);
});

test('Evolution Skill covers all 4 update scenarios and dual-network offline upgrade + safe rollback workflow', async () => {
  const evolution = await readSkillBundle(EXPECTED_SKILLS[3]);

  // (1) Platform upgrade / field drift -> mapping-correction + KnowledgeGuard
  assert.match(evolution.combined, /mapping-correction/);
  assert.match(evolution.combined, /KnowledgeGuard/);
  assert.match(evolution.combined, /groupKey/);

  // (2) Incremental instance topology add/remove preserving untouched instances
  assert.match(evolution.combined, /addedInstances/);
  assert.match(evolution.combined, /removedInstances/);
  assert.match(evolution.combined, /preservedInstances/);
  assert.match(evolution.combined, /cursors[\s\S]*credentials[\s\S]*(?:never|preserved|without reset)/i);

  // (3) Enterprise standards / calendar refresh -> standard-refresh, zero fact quarantine
  assert.match(evolution.combined, /standard-refresh/);
  assert.match(evolution.combined, /refreshRegistryOnly/);
  assert.match(evolution.combined, /zero.*fact quarantine|zero business-fact quarantine/i);

  // (4) Dual-network offline upgrade & safe rollback
  assert.match(evolution.combined, /dual-network/i);
  assert.match(evolution.combined, /rebindSubstrateForIntranet/);
  assert.match(evolution.combined, /new SHA-256 digest/i);
  assert.match(evolution.combined, /buildMemberOnboardingChecklist/);
  assert.match(evolution.combined, /validateSafeRollback/);
  assert.match(evolution.combined, /known-bad/i);
  assert.match(evolution.combined, /accessEpoch/);
});
