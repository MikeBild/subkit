"""Verify fresh and repeated agent init against two disposable repositories."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

binary = Path(sys.argv[1]).resolve()
output = Path(sys.argv[2]).resolve()
receipt = {"calls": [], "projects": {}}
events = {"SessionStart": "briefing", "UserPromptSubmit": "briefing", "SessionEnd": "capture"}

with tempfile.TemporaryDirectory(prefix="subkit-agent-qa-") as name:
    fixture = Path(name)
    home = fixture / "home"
    clients = [home / ".claude/settings.json", home / ".codex/hooks.json"]
    unrelated = {"matcher": "", "hooks": [{"type": "command", "command": "printf qa-unrelated"}]}
    seed = {"hooks": {event: [unrelated] for event in events}}
    for client in clients:
        client.parent.mkdir(parents=True)
        client.write_text(json.dumps(seed))
    env = {"PATH": os.defpath, "HOME": str(home), "XDG_CONFIG_HOME": str(home / ".config"),
           "CODEX_HOME": str(home / ".codex"), "NO_COLOR": "1"}

    def setup(repo, domains):
        args = ["agent", "init", "--domains", domains]
        result = subprocess.run([binary, *args], cwd=repo, env=env, text=True,
                                capture_output=True, timeout=20)
        receipt["calls"].append({"repo": repo.name, "args": args, "status": result.returncode,
                                 "stdout": result.stdout.replace(name, "<fixture>"),
                                 "stderr": result.stderr.replace(name, "<fixture>")})
        assert result.returncode == 0, result.stderr.replace(name, "<fixture>")
        project = json.loads((repo / ".subkit/agent.json").read_text())
        receipt["projects"].setdefault(repo.name, []).append(project)
        hooks = {}
        for client in clients:
            hooks[client.name] = saved = json.loads(client.read_text())["hooks"]
            for event, command in events.items():
                groups = saved[event]
                assert groups.count(unrelated) == 1, (client.name, event, "unrelated hook")
                commands = [hook.get("command", "") for group in groups for hook in group["hooks"]]
                assert sum(line.startswith("subkit agent " + command + " --hook") for line in commands) == 1
        receipt["hooks"] = hooks
        return project["domains"]

    try:
        primary, other = fixture / "inventory-project", fixture / "research-project"
        for repo in (primary, other):
            repo.mkdir()
            subprocess.run(["git", "init", "-q"], cwd=repo, env=env, check=True)
        assert setup(primary, "inventory") == ["inventory"]
        assert setup(other, "research") == ["research"]
        assert setup(primary, "inventory,supply") == ["inventory", "supply"]
        assert setup(primary, "supply") == ["inventory", "supply"]
        assert json.loads((other / ".subkit/agent.json").read_text())["domains"] == ["research"]
        receipt["status"] = "passed"
    except Exception as error:
        receipt["status"] = "failed"
        receipt["error"] = str(error).replace(name, "<fixture>")
        raise
    finally:
        output.write_text(json.dumps(receipt, indent=2) + "\n")
