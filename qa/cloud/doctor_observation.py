"""Restrict a stopped support baseline to named status fields and the process exit."""


def baseline_observation(data):
    if not isinstance(data, dict) or type(data.get("exit")) is not int:
        return None
    result = {"exit": data["exit"]}
    for field, names in (
        ("checks", ("config", "profile", "reachability", "authn", "setup", "schema_drift",
                    "version_match", "integrations", "update_channel", "agent_hooks", "dictation")),
        ("sections", ("auth", "llm", "datastore", "storage", "crypto", "public_urls")),
    ):
        values = data.get(field)
        if isinstance(values, dict):
            result[field] = {name: values[name] for name in names if values.get(name) in ("ok", "warn", "blocked")}
    return {"baseline": result}
