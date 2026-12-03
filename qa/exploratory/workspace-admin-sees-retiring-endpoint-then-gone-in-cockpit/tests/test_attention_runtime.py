"""The hosted Engine runs the selected image, sharing Linux loopback with the synthetic fixtures."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]


class HostedEngineTest(unittest.TestCase):
    def test_starts_the_pinned_image_against_the_isolated_database(self):
        with tempfile.TemporaryDirectory() as work:
            binary = Path(work, 'docker')
            binary.write_text('#!/usr/bin/env python3\nimport json, os, sys\n'
                              'print(json.dumps([sys.argv[1:], os.environ.get("DATABASE_URL")]))\n')
            binary.chmod(0o755)
            command = '''
                set -eu
                source qa/lib/attention-runtime.sh
                PATH="$1:$PATH"
                QA_PIN_ENGINE_IMAGE=image@sha256:123
                QA_DATABASE_URL=postgres://synthetic
                MASTER_KEY=synthetic SUBKIT_BOOTSTRAP_KEY=synthetic
                store_env=(OBJECT_STORAGE_ENDPOINT=http://127.0.0.1:42000 OBJECT_STORAGE_BUCKET=subkit)
                attention_start_image 42123
            '''
            result = subprocess.run(['bash', '-c', command, '_', work], cwd=ROOT,
                                    capture_output=True, text=True, check=True)
            args, db = json.loads(result.stdout)
            self.assertEqual(args[0], 'run')
            self.assertEqual(args[-1], 'image@sha256:123')
            self.assertIn('--detach', args)
            self.assertIn('--network=host', args)
            self.assertIn('ENGINE_LISTEN_HOST=127.0.0.1', args)
            self.assertIn('PORT=42123', args)
            self.assertIn('http://127.0.0.1:42123/ready', args[args.index('--health-cmd') + 1])
            self.assertIn('OBJECT_STORAGE_ENDPOINT=http://127.0.0.1:42000', args)
            self.assertNotIn('OBJECT_STORAGE_BACKEND=filesystem', args)
            self.assertIn('DATABASE_URL', args)
            self.assertEqual(db, 'postgres://synthetic')
