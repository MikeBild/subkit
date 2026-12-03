import { createServer } from 'node:http';
import { appendFileSync, writeFileSync } from 'node:fs';
const [, , portFile, journal] = process.argv;
const server = createServer((request, response) => {
  if (request.method !== 'GET' || !/^\/(standard|sensitive)\/records$/.test(request.url)) {
    response.writeHead(404).end();
    return;
  }
  const accepted = request.headers.authorization === 'Bearer ' + process.env.QA_ACCEPTED_KEY;
  const known = request.headers.authorization === 'Bearer ' + process.env.QA_REJECTED_KEY;
  const status = accepted ? 200 : 401;
  const mode = request.url.split('/')[1];
  appendFileSync(journal, JSON.stringify({ mode, status, fixture: accepted ? 'accepted' : known ? 'rejected' : 'unknown',
    at: new Date().toISOString() }) + '\n');
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(accepted ? { record: 'Recovered inventory', count: 17 }
    : { error: 'invalid_token', message: process.env.QA_FAILURE_SENTINEL }));
});
server.listen(0, '127.0.0.1', () => writeFileSync(portFile, String(server.address().port)));
