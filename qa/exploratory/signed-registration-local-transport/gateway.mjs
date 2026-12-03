import { createServer, connect } from 'node:net';

createServer(client => {
  const engine = connect(3000, 'engine');
  client.on('error', () => engine.destroy());
  engine.on('error', () => client.destroy());
  client.pipe(engine).pipe(client);
}).listen(9080, '0.0.0.0');
