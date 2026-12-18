"""Replay the production navigation branch with deterministic native boundaries."""
from pathlib import Path
import subprocess
import tempfile
import unittest

HERE = Path(__file__).resolve().parent


class SettingsNavigationReplayTest(unittest.TestCase):
    def test_marker_free_entry_uses_unique_enabled_menu_and_requires_settings(self):
        driver = (HERE / 'driver.swift').read_text()
        start = driver.index('func entrySurfaceReady(')
        readiness = driver[start:driver.index('\nif CommandLine.arguments', start)]
        start = driver.index('    if op == "navigate_settings" {')
        branch = driver[start:driver.index('    if op == "verify_settings"', start)]
        source = (HERE / 'tests/language_settings_navigation.swift').read_text() + readiness
        source += '\nfunc executeNavigation() -> (Bool, [String: Any]) {\nlet op = "navigate_settings"\nlet timeout = 10.0\n'
        source += branch + '\nreturn (false, [:])\n}\n'
        source += '''
recoveryReplay("recovered")
recoveryReplay("persistent-empty", works: false)
recoveryReplay("identity-lost", valid: false)
recoveryReplay("write-failed", fails: true)
recoveryReplay("unrelated", works: false, unrelated: true)
recoveryReplay("expired", expired: true)
recoveryReplay("identity-lost-after-off", lost: true)
recoveryReplay("on-failed", onFails: true)
replay("stable")
replay("open-failed", activation: false)
replay("wrong-process", same: false)
replay("wrong-bundle", bundle: false)
replay("hidden", window: false)
replay("empty-ax", content: false)
replay("background", front: false)
replay("missing-menu", content: false, count: 0)
replay("ambiguous-menu", content: false, count: 2)
replay("disabled-menu", content: false, enabled: false)
replay("missing-settings", content: false, renderSettings: false)
replay("press-failed", content: false, pressWorks: false)
'''
        with tempfile.TemporaryDirectory() as tmp:
            script = Path(tmp) / 'settings.swift'
            script.write_text(source)
            result = subprocess.run(['bash', str(HERE / 'tests/run-swift-replay.sh'), str(script)],
                                    capture_output=True, text=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.splitlines(), [
            'recovered|pass|none|open-entry|activate|menu|ax-off|ax-on',
            'persistent-empty|inconclusive|settings-surface|open-entry|activate|menu|ax-off|ax-on|ax-off|ax-on|ax-off|ax-on',
            'identity-lost|inconclusive|recovery-identity|open-entry|activate|menu',
            'write-failed|inconclusive|recovery-write|open-entry|activate|menu|ax-off|ax-on',
            'unrelated|inconclusive|settings-surface|open-entry|activate|menu|ax-off|ax-on',
            'expired|inconclusive|settings-surface|open-entry|activate',
            'identity-lost-after-off|inconclusive|recovery-identity|open-entry|activate|menu|ax-off',
            'on-failed|inconclusive|recovery-write|open-entry|activate|menu|ax-off|ax-on',
            'stable|pass|none|open-entry|activate|menu',
            'open-failed|inconclusive|entry-open|open-entry',
            'wrong-process|inconclusive|entry-process|open-entry',
            'wrong-bundle|inconclusive|entry-process|open-entry',
            'hidden|inconclusive|entry-window|open-entry|activate',
            'empty-ax|pass|none|open-entry|activate|menu',
            'background|inconclusive|frontmost|open-entry|activate',
            'missing-menu|inconclusive|settings-menu-missing|open-entry|activate|menu',
            'ambiguous-menu|inconclusive|settings-menu-ambiguous|open-entry|activate|menu',
            'disabled-menu|inconclusive|settings-menu-disabled|open-entry|activate|menu',
            'missing-settings|inconclusive|settings-surface|open-entry|activate|menu|ax-off|ax-on|ax-off|ax-on|ax-off|ax-on',
            'press-failed|inconclusive|settings-menu-press-failed|open-entry|activate|menu',
        ])
