"""Replay sanitized AX selections from the signed connection control."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
labels = json.loads((ROOT / "normal-signin-navigation.json").read_text())
panels = json.loads((ROOT / "fixtures/native-signin-45291899248.json").read_text())

def selection(rows, key, roles, writable=False):
    matches = [row for row in rows if row["role"] in roles
               and (not writable or row["valueWritable"])
               and set(row["knownLabels"]).intersection(labels[key])]
    return matches[0] if len(matches) == 1 else None

def field(rows):
    return selection(rows, "connectField", {"AXTextField", "AXTextArea"}, True)

welcome, delayed, form, invitation = (panels[key]["elements"] for key in
                                     ("welcome", "afterAXPress", "serverForm", "invitation"))
assert selection(welcome, "welcome", {"AXButton"}) and field(welcome) is None
assert selection(delayed, "welcome", {"AXButton"}) and field(delayed) is None
assert field(form) and selection(form, "check", {"AXButton"}) and selection(form, "next", {"AXButton"})
assert field(invitation) is None
assert field(form + [field(form)]) is None
assert field([{"role": "AXTextField", "knownLabels": ["Serveradresse"], "valueWritable": True}])
assert selection([{"role": "AXButton", "knownLabels": ["Open browser"]}], "openBrowser", {"AXButton"})
print("Signed AX snapshots: welcome, delayed transition, open server form, invitation, localized and ambiguous inputs passed")
