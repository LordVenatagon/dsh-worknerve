// Defense in depth for the isolated installed-host exercise. Restrict Node's
// transports to the launcher's own synthetic source. No proxy, DNS, remote
// provider, subprocess or non-loopback listener is needed.
'use strict';
const { syncBuiltinESMExports } = require('node:module');
const net = require('node:net');
const dns = require('node:dns');
const sourcePort = process.env.WORKNERVE_DSH_TRIAL_PORT;
const loopback = '127.0.0.1';
function deny() { throw Error('Operation unavailable in isolated native trial'); }
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  const host = typeof args[0] === 'object' ? args[0]?.host : args[1];
  return host === loopback ? listen.apply(this, args) : deny();
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (!sourcePort || options?.host !== loopback || String(options.port) !== sourcePort || options.path) deny();
  return connect.apply(this, args);
};
const lookup = dns.lookup;
for (const [name, methods] of Object.entries({
  'node:tls': ['connect'], 'node:dgram': ['createSocket'],
  'node:http': ['request', 'get'], 'node:https': ['request', 'get'], 'node:http2': ['connect'],
  'node:dns': ['resolve', 'reverse'], 'node:dns/promises': ['lookup', 'resolve', 'reverse'],
  'node:child_process': ['exec', 'execFile', 'execSync', 'execFileSync', 'spawn', 'spawnSync', 'fork']
})) {
  const target = require(name);
  for (const method of methods) target[method] = deny;
}
dns.lookup = (host, ...args) => host === loopback ? lookup(host, ...args) : deny();
const fetch = globalThis.fetch;
globalThis.fetch = (path, options) => {
  const address = new URL(path);
  if (!sourcePort || address.origin !== 'http://' + loopback + ':' + sourcePort) deny();
  return fetch(address, { ...options, redirect: 'error' });
};
globalThis.WebSocket = deny;
syncBuiltinESMExports();
Object.defineProperty(globalThis, 'worknerveOffline', { value: true });
if (process.env.WORKNERVE_TRIAL_HANDOFF !== undefined) {
  const { policy, report, personal } = require('./trial-handoff.cjs');
  Object.defineProperty(globalThis, 'worknerveHandoff', { value: Object.freeze({ policy, report, read: personal }) });
}
