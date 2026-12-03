// Starts the local synthetic vendor API of qa/lib/retiring-vendor.mjs for this launcher.
// Usage: node vendor.mjs <port> <log>
import { startRetiringVendor } from '../../lib/retiring-vendor.mjs';

const [port, log] = process.argv.slice(2);
await startRetiringVendor({ port: Number(port), log });
console.log('vendor ready');
