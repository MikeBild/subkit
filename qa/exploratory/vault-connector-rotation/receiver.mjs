import { createServer } from 'node:http';
import { appendFileSync, writeFileSync } from 'node:fs';
const [a, b] = [process.env.QA_FIXTURE_A, process.env.QA_FIXTURE_B];
if (!a || !b || a === b) throw new Error('Expected two distinct disposable fixtures');
const server = createServer((req, res) => {
  if (req.method !== 'GET' || req.url !== '/records') {
    res.writeHead(404).end();
    return;
  }
  const observed = req.headers.authorization === 'Bearer ' + a ? 'generation A'
    : req.headers.authorization === 'Bearer ' + b ? 'generation B' : null;
  if (!observed) {
    res.writeHead(401).end();
    return;
  }
  appendFileSync(process.argv[3], JSON.stringify(observed) + '\n');
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ generation: observed }));
});
server.listen(0, '127.0.0.1', () => writeFileSync(process.argv[2], String(server.address().port)));
