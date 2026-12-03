import { createServer } from 'node:http';

let count = 0;
createServer(async (request, response) => {
  const route = request.method + ' ' + request.url;
  response.setHeader('content-type', 'application/json');
  if (route === 'GET /count') {
    response.end(JSON.stringify({ count }));
  } else if (route === 'POST /notices') {
    let body = '';
    for await (const chunk of request) body += chunk;
    if (body !== '{"text":"Synthetic persona notice"}') {
      response.writeHead(422).end('{}');
      return;
    }
    count++;
    response.end(JSON.stringify({ receipt: 'persona-notice-' + count }));
  } else {
    response.writeHead(404).end('{}');
  }
}).listen(8081, '0.0.0.0');
