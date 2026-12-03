import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

// Keep the target network internal. Relay only host loopback to the engine's own port.
const [container, port] = process.argv.slice(2);
if (!/^[a-f0-9]{12,64}$/.test(container) || !/^\d{1,5}$/.test(port)) process.exit(2);

createServer(socket => {
  socket.on('error', () => {});
  const stream = spawn('docker', ['exec', '-i', container, 'bash', '-c',
    'exec 3<>/dev/tcp/127.0.0.1/3000; cat <&0 >&3 & writer=$!; cat <&3; kill "$writer" 2>/dev/null || true'],
    {stdio:['pipe','pipe','ignore']});
  socket.pipe(stream.stdin);
  stream.stdout.pipe(socket);
  stream.stdin.on('error', () => socket.destroy());
  stream.on('error', () => socket.destroy());
  stream.on('close', () => socket.end());
  socket.on('close', () => stream.kill());
}).listen(Number(port), '127.0.0.1');
