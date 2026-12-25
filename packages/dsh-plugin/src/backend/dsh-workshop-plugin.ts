// Standalone DSH Plugin entry for `@worknerve/dsh-workshop-plugin`.
// Independently installable & toggleable in DSH `插件 -> 已安装插件`:
// registers the 3 bundled WorkNerve Workshop skills, zero-Playwright pure-CDP
// browser exploration capability, L2 custom connector packaging & independent
// validation, and the Workshop LLM tools onto the running `@worknerve/dsh-plugin`
// (`worknerveEnterprise`) service.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = '@worknerve/dsh-workshop-plugin';
export const inject = ['worknerveEnterprise'];

function readPackageVersion(packageRootDir: string): string | undefined {
  const pkgJsonPath = join(packageRootDir, 'package.json');
  if (!existsSync(pkgJsonPath)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.trim().length > 0
      ? parsed.version.trim()
      : undefined;
  } catch {
    return undefined;
  }
}

export async function apply(ctx: any) {
  const packageRootDir = dirname(fileURLToPath(import.meta.url));
  const skillsDir = join(packageRootDir, 'skills');
  const cliScriptPath = join(packageRootDir, 'worknerve-enterprise.mjs');
  const packageVersion = readPackageVersion(packageRootDir);

  const runtime = ctx?.worknerveEnterprise;
  if (!runtime || typeof runtime.activateWorkshop !== 'function') {
    return;
  }

  runtime.activateWorkshop(ctx, {
    pluginName: name,
    packageRootDir,
    ...(packageVersion ? { packageVersion } : {}),
    ...(existsSync(skillsDir) ? { skillsDir } : {}),
    ...(existsSync(cliScriptPath) ? { cliScriptPath } : {})
  });
}
