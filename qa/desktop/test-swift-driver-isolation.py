"""Exercise the actual reviewed runner and Swift wrapper with a synthetic failure."""
import importlib.util
import json
import os
from pathlib import Path
import shutil
import tempfile
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("reviewed", HERE / "run-reviewed-batch.py")
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)

with tempfile.TemporaryDirectory(prefix="qa-swift-isolation-") as name:
    root = Path(name)
    runtime = root / "runtime"
    evidence = runtime / "evidence"
    evidence.mkdir(parents=True)
    (evidence / "release.json").write_text(json.dumps({"tag": "v12.1.6", "version": "12.1.6", "release_id": 1}))
    scripts = root / "qa/desktop"
    scripts.mkdir(parents=True)
    shutil.copy(HERE / "compile-swift-driver.sh", scripts)
    (root / "bad.sh").write_text("""set -euo pipefail
mkdir -p "$QA_RUNTIME/Synthetic.app/Contents"
touch "$QA_RUNTIME/Synthetic.app/Contents/Info.plist" "$QA_RUNTIME/evidence/desktop-launch.log"
bash qa/desktop/compile-swift-driver.sh qa/desktop/diagnostics.swift "$QA_RUNTIME/driver" 2>"$QA_RUNTIME/expected-error"
""")
    (root / "independent.sh").write_text('touch "$QA_RUNTIME/evidence/independent.json"\n')
    swift = root / "swiftc"
    swift.write_text("""#!/bin/sh
test "$1" = -typecheck || exit 99
echo 'qa/desktop/diagnostics.swift:67:1: error: raw sentinel must not be stored' >&2
exit 1
""")
    swift.chmod(0o700)
    env = {
        "QA_RUNTIME": str(runtime), "QA_VERSION": "12.1.6", "QA_RELEASE_TAG": "v12.1.6",
        "QA_NATIVE_BATCH_REVIEWED": "true", "PATH": str(root) + os.pathsep + os.environ["PATH"],
    }
    plan = {"deferred": [], "stages": [
        {"id": "bad", "command": ["bad.sh"], "timeout_seconds": 5, "evidence": []},
        {"id": "independent", "command": ["independent.sh"], "timeout_seconds": 5,
         "requires_app": True, "evidence": ["independent.json"]},
    ]}
    with (patch.object(runner, "ROOT", root), patch.object(runner.platform, "system", return_value="Darwin"),
          patch.object(runner.platform, "machine", return_value="arm64"), patch.dict(os.environ, env)):
        assert runner.run(plan) == 1
    stages = json.loads((evidence / "native-reviewed-batch.json").read_text())["stages"]
    assert stages[0]["status"] == "harness_error"
    raw = (evidence / stages[0]["driver_errors"][0]).read_text()
    assert "raw sentinel" not in raw
    assert json.loads(raw)["error_locations"] == [{"line": 67, "column": 1}]
    assert stages[1]["status"] == "returned" and stages[1]["exit_code"] == 0
    assert stages[1]["evidence"] == ["independent.json"]
print("Swift typecheck failure recorded and independent native stage continued")
