import { createServer } from 'node:http';

const receiver = process.env.RECEIVER;
const events = [];
function respond(req, res) {
  res.setHeader('content-type', 'application/json');
  if (req.method === 'GET' && req.url === '/count') {
    return res.end(JSON.stringify({ receiver, count: events.length, events }));
  }
  const status = req.url === '/fail' ? 503 : req.url === '/check' ? 200 : 404;
  events.push({ method: req.method, path: req.url, status });
  res.writeHead(status).end(JSON.stringify({ receiver, status }));
}
createServer(respond).listen(8081, '0.0.0.0');
