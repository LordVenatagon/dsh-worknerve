// An explicit pipe is the only capture source. Reject malformed UTF-8 before
// it can be replaced with other text and take on a different identity.
export async function readCaptureText(limit) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    if ((bytes += chunk.length) > limit) throw Error('Capture too large');
    chunks.push(chunk);
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
}
