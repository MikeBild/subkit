"""Stage the signed Engine for this journey (historically v13.0.2)."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "lib"))
from staged_engine import stage_engine

stage_engine(Path(__file__).with_name("local.sh"), "v13.0.2")
