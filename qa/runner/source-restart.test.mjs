import { test, expect } from 'bun:test';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The standalone Linux binary restarts from its existing /proc process inputs.
test.skipIf(process.platform !== 'linux')('isolated Sources restart preserves process inputs and both log segments', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'source-restart-'));
  try {
    await writeFile(join(dir, 'engine.cjs'), `const fs=require('fs'); fs.writeSync(1, 'boot '+process.pid+'\\n'); fs.appendFileSync('starts',JSON.stringify({cwd:process.cwd(),secret:process.env.FIXTURE_SECRET,args:process.argv.slice(2)})+'\\n'); process.stdin.on('data',()=>{});`);
    const child = Bun.spawn(['bash', '-ec', `
      source qa/exploratory/cockpit-source-view-b/restart.sh
      export QA_RUNTIME="$1" QA_RESULTS="$1" QA_LOCAL_LAUNCH="$1/secret" QA_BASE=http://127.0.0.1:1
      printf synthetic > "$QA_LOCAL_LAUNCH"
      mkfifo "$QA_RUNTIME/launcher.stdin"
      exec 9<>"$QA_RUNTIME/launcher.stdin"
      (cd "$QA_RUNTIME"; exec env -i PATH="$PATH" FIXTURE_SECRET=preserved node engine.cjs original-argument) <"$QA_RUNTIME/launcher.stdin" 9>&- >"$QA_RUNTIME/engine.raw" 2>&1 &
      QA_ENGINE_PID=$!
      trap 'kill "$QA_ENGINE_PID" 2>/dev/null || true; wait "$QA_ENGINE_PID" || true' EXIT
      for i in {1..100}; do test -s "$QA_RUNTIME/starts" && break; sleep .02; done
      qa_launcher_wait_ready() { for i in {1..100}; do test "$(wc -l < "$QA_RUNTIME/starts")" = 2 && return; sleep .02; done; return 1; }
      qa_sources_restart_engine
    `, 'test', dir], { stdout: 'pipe', stderr: 'pipe' });
    const error = await new Response(child.stderr).text();
    expect(await child.exited, error).toBe(0);
    const starts = (await readFile(join(dir, 'starts'), 'utf8')).trim().split('\n').map(JSON.parse);
    expect(starts).toEqual([{ cwd: dir, secret: 'preserved', args: ['original-argument'] }, { cwd: dir, secret: 'preserved', args: ['original-argument'] }]);
    const receipt = JSON.parse(await readFile(join(dir, 'restart.json'), 'utf8'));
    const log = await readFile(join(dir, 'engine.raw'), 'utf8');
    expect(log.trim().split('\n')).toEqual([`boot ${receipt.previousPid}`, `boot ${receipt.measurementPid}`]);
    expect(receipt.previousPid).not.toBe(receipt.measurementPid);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
