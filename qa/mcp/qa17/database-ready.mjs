// Match the launcher's external reset connection, without changing any data.
import { SQL } from "bun";

const sql = new SQL({ url: process.env.QA_EXTERNAL_DATABASE_URL, max: 1, prepare: false });
// Include connection, query and close in the deadline, even for a silent server.
const timer = setTimeout(() => process.exit(77), 10000);
try {
  await sql.unsafe("SELECT 1");
} catch {
  // Readiness errors may contain credentials; expose only the dependency in local.sh.
  process.exitCode = 77;
} finally {
  await sql.close();
  clearTimeout(timer);
}
