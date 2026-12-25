// Standalone DSH Plugin entry for `@worknerve/dsh-workshop-plugin`.
// Independently installable & toggleable in DSH `插件 -> 已安装插件`:
// registers the 3 bundled WorkNerve Workshop skills, starter base enterprise
// template, browser exploration probe runner, and the 6 Workshop LLM tools
// directly onto the running `@worknerve/dsh-plugin` (`worknerveEnterprise`) service.

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = '@worknerve/dsh-workshop-plugin';
export const inject = ['worknerveEnterprise'];

export async function apply(ctx: any) {
  const packageRootDir = dirname(fileURLToPath(import.meta.url));
  const skillsDir = join(packageRootDir, 'skills');
  const cliScriptPath = join(packageRootDir, 'worknerve-enterprise.mjs');

  const runtime = ctx.worknerveEnterprise;
  if (!runtime || typeof runtime.activateWorkshop !== 'function') {
    return;
  }

  runtime.activateWorkshop(ctx, {
    pluginName: name,
    packageRootDir,
    skillsDir,
    ...(existsSync(cliScriptPath) ? { cliScriptPath } : {})
  });
}
