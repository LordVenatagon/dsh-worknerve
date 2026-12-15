import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import { timelineFixture } from '../../fixtures/timeline.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const unavailable = { status: 'unavailable' } as const;
const origin = 'http://127.0.0.1:4177';

async function readBody(request: any): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function fixtureBridge(): Plugin {
  let closeFixture: (() => Promise<'closed' | 'unavailable'>) | undefined;
  return {
    name: 'worknerve-public-fixture',
    apply: 'serve',
    async configureServer(server) {
      const fixture = timelineFixture();
      let runtime = createManagedBackendRuntime({ ports: fixture.ports, businessTimeZone: 'Asia/Singapore' });
      if (await runtime.start() !== 'started') throw new Error('Could not start the public browser fixture');
      let available = true;
      closeFixture = () => runtime.close();

      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        if (!url.pathname.startsWith('/fixture/')) return next();
        response.setHeader('Cache-Control', 'no-store');
        const send = (data: object, status = 200) => {
          if (response.destroyed) return;
          response.writeHead(status, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify(data));
        };
        const sameOrigin = request.headers.origin === origin || request.headers.origin === 'http://' + request.headers.host;

        if (url.pathname === '/fixture/control') {
          if (request.method !== 'POST' || !sameOrigin) return send(unavailable, 403);
          void readBody(request).then(async body => {
            const action = String(body.action ?? '');
            if (action === 'reset' && !available) {
              // A previous test may have explicitly closed the synthetic data
              // source. Reset starts a fresh authorized runtime on the same
              // public fixture snapshot so tests remain isolated.
              runtime = createManagedBackendRuntime({ ports: fixture.ports, businessTimeZone: 'Asia/Singapore' });
              if (await runtime.start() !== 'started') return send(unavailable, 503);
              available = true;
            }
            const result = fixture.control(action, body.payload ?? {});
            send(result);
          }, () => send(unavailable, 400));
          return;
        }

        if (url.pathname === '/fixture/close') {
          if (request.method !== 'POST' || !sameOrigin) {
            return send(unavailable, 403);
          }
          available = false;
          void runtime.close().then(() => send(unavailable));
          return;
        }

        const subject = url.searchParams.get('subject');
        if (request.method !== 'GET' || (subject !== 'A' && subject !== 'B')) {
          return send(unavailable, 400);
        }
        const view = runtime.openView(subject);
        if (!view) return send(unavailable);

        if (url.pathname === '/fixture/events') {
          response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
          if (!available) return response.end('event: closed\ndata: {}\n\n');
          response.write(': connected\n\n');
          let closed = false;
          const end = (event: string) => {
            if (closed) return;
            closed = true;
            if (!response.destroyed) response.end('event: ' + event + '\ndata: {}\n\n');
          };
          const unsubscribe = fixture.subscribe((message: any) => {
            if (closed || response.destroyed) return;
            if (message?.subject !== undefined && message.subject !== subject) return;
            if (message.type === 'revoked' || message.type === 'changed') {
              response.write('event: ' + message.type + '\ndata: {}\n\n');
            }
          });
          const unsubscribeClose = view.onClose(() => end('closed'));
          response.once('close', () => {
            closed = true;
            unsubscribe();
            unsubscribeClose();
          });
          return;
        }

        if (url.pathname !== '/fixture/query') return send(unavailable, 404);
        const controller = new AbortController();
        response.once('close', () => controller.abort());
        const requirementId = url.searchParams.get('id') || undefined;
        const capability = url.searchParams.get('capability');
        const query = capability === 'requirements.read'
          ? view.query({ capability: 'requirements.read', requirementId }, controller.signal)
          : view.query({
              capability: 'workbench.timeline.read',
              ...(requirementId === undefined ? {} : { requirementId }),
              ...(requirementId === undefined && url.searchParams.get('scope') === 'completed'
                ? { lifecycle: 'completed' as const }
                : {})
            } as Parameters<typeof view.query>[0], controller.signal);
        void query.then(send, () => send(unavailable));
      });
    },
    async closeBundle() {
      if (await closeFixture?.() === 'unavailable') throw new Error('Could not close the public browser fixture');
    }
  };
}

export default defineConfig({
  root,
  plugins: [fixtureBridge()],
  resolve: { dedupe: ['react', 'react-dom'] },
  server: {
    host: '127.0.0.1',
    port: 4177,
    strictPort: true,
    cors: false,
    fs: {
      strict: true,
      allow: [
        root,
        resolve(root, '../../../node_modules'),
        resolve(root, '../../../packages/dsh-plugin'),
        resolve(root, '../../../packages/presentation')
      ]
    }
  }
});
