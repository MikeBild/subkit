"""Probe the released files journey without starting Docker or making requests."""
import importlib.util
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


class FilesCompose(unittest.TestCase):
    def test_only_compose_up_opts_into_the_mock(self):
        path = Path(__file__).resolve().parents[1] / "cli/files-lifecycle.py"
        for ambient in (None, "0"):
            with self.subTest(ambient=ambient), tempfile.TemporaryDirectory() as runtime:
                env = dict(QA_RUNTIME=runtime, QA_PROJECT="files-test", QA_RELEASE_TAG="test",
                           SUBKIT_IMAGE="fixture", SUBKIT_BOOTSTRAP_KEY="fixture",
                           SUBKIT_DB_PASSWORD="fixture", MASTER_KEY="fixture")
                if ambient:
                    env["SUBKIT_ALLOW_MOCK"] = ambient
                with patch.dict(os.environ, env, clear=True):
                    spec = importlib.util.spec_from_file_location("files", path)
                    files = importlib.util.module_from_spec(spec)
                    spec.loader.exec_module(files)
                    with patch.object(files, "run") as run, patch.object(
                        files, "wait_ready", side_effect=RuntimeError("stop after up")
                    ):
                        with self.assertRaisesRegex(RuntimeError, "stop after up"):
                            files.main()
                    download, up, down = run.call_args_list
                    self.assertIn("up", up.args[0])
                    self.assertIn("down", down.args[0])
                    self.assertEqual(up.kwargs.get("env", {}), {**env, "SUBKIT_ALLOW_MOCK": "1"})
                    self.assertNotIn("env", download.kwargs)
                    self.assertNotIn("env", down.kwargs)
                    self.assertEqual(dict(os.environ), env)


if __name__ == "__main__":
    unittest.main()
