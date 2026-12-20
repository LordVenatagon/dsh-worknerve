// Verify a captured synthetic edition without starting the host or a writer.
import { parseStrictJson } from '@worknerve/contracts/delta';
import { previewReleaseMapping } from '../packages/worknerve/src/domains/adapter/release-mapping.ts';
import { trialReleasePages } from './trial-release-log.mjs';

const [tenant, mode, ...extra] = process.argv.slice(2);
if (!['orchid', 'cedar'].includes(tenant) || (mode !== undefined && mode !== '--stdin') || extra.length) {
  console.error('node scripts/replay-r101.mjs orchid|cedar [--stdin]');
  process.exitCode = 2;
} else {
  try {
    let pages;
    if (mode === '--stdin') {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of process.stdin) {
        if ((bytes += chunk.length) > 64 * 1024) throw Error();
        chunks.push(chunk);
      }
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
      const parsed = parseStrictJson(text);
      if (!parsed.ok) throw Error();
      pages = parsed.value;
    }
    const inputs = mode ? [pages] : [7, 8].map(sequence => trialReleasePages(tenant, sequence));
    for (const input of inputs) {
      const result = await previewReleaseMapping(tenant, input);
      console.log(JSON.stringify(result));
      if (result.status !== 'ok') process.exitCode = 1;
    }
  } catch {
    console.error('Invalid synthetic release capture');
    process.exitCode = 2;
  }
}
