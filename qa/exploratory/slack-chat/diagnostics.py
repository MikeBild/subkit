"""Capture only the operation and allowlisted causes for chat install failures."""
import json
import re
import sys

for line in sys.stdin:
    try:
        event = json.loads(line)
    except ValueError:
        cause = re.search(r'ERROR:\s+(column "[a-z_]+" (?:does not exist|is of type [a-z]+ but expression is of type [a-z]+)|'
                          r'function [a-z_.]+\([^)]*\) does not exist|'
                          r'relation "[a-z_.]+" does not exist|'
                          r'new row violates row-level security policy for table "[a-z_]+"|'
                          r'there is no unique or exclusion constraint matching the ON CONFLICT specification|'
                          r'invalid byte sequence for encoding "UTF8"|'
                          r'invalid input syntax for type [a-z_]+|'
                          r'null value in column "[a-z_]+" of relation "[a-z_]+" violates not-null constraint|'
                          r'permission denied for (?:table|schema) [a-z_]+)', line)
        if cause:
            print(json.dumps({"source": "postgres", "error": cause[1]}))
        continue
    if event.get("path") != "/v1/chat/workspaces" or event.get("action") != "request.failed":
        continue
    err = str(event.get("error", ""))
    stack = str(event.get("stack", ""))
    markers = ("Invalid key length", "Bad key length", "MASTER_KEY", "Failed query:",
               "encrypt", "bytea", "not supported", "Cannot", "transaction", "TypeError",
               "PostgresError", "undefined", "timestamp", "invalid", "not_a_buffer")
    markers_present = [marker for marker in markers if marker in err or marker in stack]
    first_line = err.splitlines()[0] if err else ""
    # Print only safe, recognized diagnostic text. SQL/driver parameters remain private.
    error_shape = first_line if re.fullmatch(r"(?:Not implemented|Expected [a-zA-Z ]{1,50}|"
                                             r"Unable to [a-zA-Z ]{1,70}|"
                                             r"Cannot [a-zA-Z ]{1,70}|"
                                             r"This operation [a-zA-Z ]{1,70})[.!]?", first_line) else None
    stack_symbols = re.findall(r"(?m)^ +at ([a-zA-Z0-9_.]{1,60})(?:[ (]|$)", stack)[:6]
    query = re.search(r'(insert into|update|select .*? from) "(?:subkit"\.")?(chat_workspaces|chat_identities)"', err)
    frames = [name for name in ("encryptSecret", "chatWorkspaceAad", "installChatWorkspace",
                               "PostgresError", "DrizzleQueryError") if name in stack or name in err]
    print(json.dumps({"source": "engine", "path": event["path"], "action": event["action"],
                      "operation": query[1] if query and len(query[1]) < 20 else None,
                      "relation": query[2] if query else None, "frames": frames,
                      "error_shape": error_shape, "markers": markers_present, "stack_symbols": stack_symbols}))
