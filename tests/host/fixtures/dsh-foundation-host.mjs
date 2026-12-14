import assert from 'node:assert/strict';
import { watchFile, unwatchFile } from 'node:fs';
import { pathToFileURL } from 'node:url';

const { WORKNERVE_PROBE_BACKEND, WORKNERVE_PROBE_FIXTURE, WORKNERVE_PROBE_UNLOAD } = process.env;
const { createManagedBackendRuntime } = await import(pathToFileURL(WORKNERVE_PROBE_BACKEND).href);
const { publicFixture } = await import(pathToFileURL(WORKNERVE_PROBE_FIXTURE).href);

export const name = 'worknerve-foundation-probe';
// DSH 0.3.0-rc.1 (Cordis 4.2.0) resolves `connection.admit` through the
// `connection.authentication` service, so it must be injected explicitly.
// Injecting only `connection` throws "cannot get property
// connection.authentication without inject" and every probe request is refused.
export const inject = ['connection', 'connection.authentication', 'loader', 'webServer'];

export async function apply(ctx) {
  const runtime = createManagedBackendRuntime({ ports: publicFixture() });
  ctx.effect(() => async () => {
    assert.equal(await runtime.close(), 'closed');
    console.log('WORKNERVE_HOST_RELEASED');
  });
  assert.equal(await runtime.start(), 'started');

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/__worknerve_foundation_probe',
    async handler(request, response) {
      // This installed Host version authenticates through Connection, not WebServer registration.
      const admission = ctx.connection.admit(request);
      if ('rejection' in admission || !admission.peer) {
        response.writeHead(admission.rejection ?? 403).end();
        return;
      }
      if (request.method !== 'GET' || request.url.includes('?')) {
        response.writeHead(400).end();
        return;
      }
      const controller = new AbortController();
      response.once('close', () => controller.abort());
      const result = await runtime.openView('A').query({ capability: 'requirements.read' }, controller.signal);
      if (response.destroyed) return;
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(result));
    }
  }));

  // Only the local test launcher can remove this throwaway Loader entry.
  ctx.effect(() => {
    const onChange = stat => {
      if (!stat.isFile()) return;
      const entry = [...ctx.loader.entries()].find(entry => entry.options.id === name);
      assert.ok(entry);
      ctx.loader.remove(entry.id);
    };
    watchFile(WORKNERVE_PROBE_UNLOAD, { interval: 100 }, onChange);
    return () => unwatchFile(WORKNERVE_PROBE_UNLOAD, onChange);
  });
  console.log('WORKNERVE_HOST_ACTIVE');
}
