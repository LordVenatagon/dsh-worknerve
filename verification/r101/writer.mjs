import { open, reschedule } from './fixture.mjs';

// A one-shot child controlled solely by the parent test's private IPC channel.
// The marker contains neither a receipt nor a business response.
process.once('message', ({ path, stopAt }) => {
  const db = open(path);
  const request = reschedule(db);
  let step;
  do {
    step = request.next();
    if (step.done) throw new Error('did not reach the requested barrier');
  } while (step.value !== stopAt);
  // Keep the generator suspended, but never orphan a writer if the test parent dies.
  process.once('disconnect', () => {
    request.return();
    db.close();
  });
  const progress = db.prepare(`
    SELECT current, seq, (SELECT count(*) FROM evidence) AS proofs,
      (SELECT count(*) FROM event) AS events, (SELECT count(*) FROM receipt) AS receipts,
      (SELECT count(*) FROM journal) AS entries
    FROM fact CROSS JOIN checkpoint WHERE fact.id='R-101' AND checkpoint.id='fixture'
  `).get();
  process.send({ phase: step.value, transaction: db.isTransaction, progress });
});
