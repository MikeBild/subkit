"""The engine version of the subject, for shell wrappers and Python journeys.

A main subject is tagged v<version>-main.<sha12> while its binaries print the plain version, so
the runner names the version next to the tag. Both must agree, otherwise a check against the
version alone would accept a build that the tag does not name. The Node journeys apply the same
rule in qa/exploratory/subject-version.mjs.
"""
import json
import os
import re
import sys


def _named(kind, *values):
    """The one value the environment and the metadata name, or None."""
    named = {value for value in values if value}
    if len(named) > 1:
        raise ValueError(f"The subject {kind}s disagree: {', '.join(sorted(named))}")
    return next(iter(named), None)


def subject_identity(env):
    """Return the tag and the engine version; raise ValueError when they do not belong together."""
    release = json.loads(env.get("QA_RELEASE") or "{}")
    tag = _named("tag", env.get("QA_RELEASE_TAG"), release.get("tag"))
    if not tag:
        raise ValueError("The subject names no tag")
    version = _named("version", env.get("QA_VERSION"), release.get("version"))
    if not version:
        # A run started by hand may name only a published release, whose tag is v<version>.
        if "-main." in tag:
            raise ValueError(f"Main subject {tag} names no engine version")
        version = tag.removeprefix("v")
    if not re.fullmatch(rf"v{re.escape(version)}(-main\.[0-9a-f]{{12}})?", tag):
        raise ValueError(f"Subject tag {tag} does not match engine version {version}")
    return tag, version


if __name__ == "__main__":
    try:
        subject_tag, subject_version = subject_identity(os.environ)
    except ValueError as error:
        raise SystemExit(str(error))
    print(*([subject_tag] if "--with-tag" in sys.argv[1:] else []), subject_version)
