"""Black-box release CLI checks. Invoke with verified Linux CLI path and evidence output path."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

BINARY = Path(sys.argv[1]).resolve()
OUTPUT = Path(sys.argv[2])
EXTEND = "agent-extend-project-briefing-domains"
RECOVER = "agent-recover-interrupted-client-setup"

def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def trial(goal):
    result = {"id": goal, "started": now(), "calls": [], "checks": {}}
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        proj = root / "repo"
        home = root / "home"
        project = proj / ".subkit/agent.json"
        claude = home / ".claude/settings.json"
        codex = home / ".codex/hooks.json"
        files = [project, claude, codex]
        for path in files:
            path.parent.mkdir(parents=True)
        project.write_text(json.dumps({"domains":["invoices"], "budget_tokens":1800, "team":"qa"}))
        for client in (claude, codex):
            client.write_text('{"hooks":{}}')
        env = {"PATH":os.defpath, "HOME":str(home), "NO_COLOR":"1", "NO_UPDATE_CHECK":"1"}
        def invoke(*flags):
            argv = ["agent", "init", "--domains", "inventory", *flags]
            p = subprocess.run([BINARY,*argv], cwd=proj, env=env, timeout=20, capture_output=True, text=True)
            result["calls"].append({"at":now(),"argv":argv,"exit":p.returncode,
                "stdout":p.stdout.replace(str(root),"<fixture>"),"stderr":p.stderr.replace(str(root),"<fixture>")})
            return p.returncode
        def snapshot():
            return {str(p.relative_to(root)):hashlib.sha256(p.read_bytes()).hexdigest() if p.exists() else None for p in files}
        if goal == RECOVER:
            codex.write_text('{"hooks":')
        before = snapshot()
        result["before"] = before
        checks = result["checks"]
        if goal == RECOVER:
            checks["invalid_config_rejected"] = invoke() != 0
            result["after_rejection"] = snapshot()
            checks["all_files_preserved"] = result["after_rejection"] == before
            codex.write_text('{"hooks":{}}')
            checks["repaired_setup_accepted"] = invoke() == 0
        else:
            checks["accepted"] = invoke("--skip-claude","--skip-codex") == 0
        saved = json.loads(project.read_text())
        result["saved_project"] = saved
        checks["project_settings_preserved_and_extended"] = saved == {"domains":["invoices","inventory"],"budget_tokens":1800,"team":"qa"}
        result["after"] = snapshot()
        if goal == EXTEND:
            checks["clients_untouched"] = all(result["after"][name]==before[name] for name in before if name.startswith("home/"))
        else:
            result["client_commands"] = {}
            for client in (claude,codex):
                hooks = json.loads(client.read_text()).get("hooks",{})
                commands = {event:[h.get("command") for group in groups for h in group.get("hooks",[])] for event,groups in hooks.items()}
                result["client_commands"][client.name] = commands
                for event,verb in [("SessionStart","briefing"),("UserPromptSubmit","briefing"),("SessionEnd","capture")]:
                    checks[client.name+":"+event] = any(isinstance(cmd,str) and cmd.startswith("subkit agent "+verb+" --hook") for cmd in commands.get(event,[]))
        result["status"] = "passed" if all(checks.values()) else "failed"
    result["finished"] = now()
    return result

def execute(goal):
    try:
        return trial(goal)
    except (OSError, subprocess.TimeoutExpired, ValueError, TypeError) as exc:
        return {"id":goal,"status":"inconclusive","error":type(exc).__name__,"finished":now()}

rows = []
for goal in (EXTEND, RECOVER):
    first = execute(goal)
    row = {"first":first}
    rows.append(row)
    OUTPUT.write_text(json.dumps(rows,indent=2))
    if first["status"] == "failed":
        row["retest"] = execute(goal)
        OUTPUT.write_text(json.dumps(rows,indent=2))
