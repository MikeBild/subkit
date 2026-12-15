"""#1446: execute registered handoffs against the v14.11.7 navigation boundary.

66e7e17fd moved Connectors from the rail into Settings. This controlled
boundary is not a native signed-app retest.
"""
import unittest
import journeys
from local_onboarding_test import CASES


class LocalCockpitHandoffTest(unittest.TestCase):
    def test_registered_handoffs_reach_released_cockpit_and_connector_pages(self):
        phases = [(name, journeys.by_id()[name].phases[0]) for name in CASES]
        phases.append(('shared', journeys.local_workspace_setup('QA Owner')))
        for name, phase in phases:
            done = next(i for i, s in enumerate(phase) if s.get('any') == ['Done'])
            end = next((i + 1 for i in range(done + 1, len(phase))
                        if phase[i].get('any') == ['Add connector'] or
                        phase[i].get('label') == 'local Cockpit open'), len(phase))
            for ready in (True, False):
                with self.subTest(case=name, ready=ready):
                    visible = {'Settings', 'Chat'} if ready else {'Loading'}
                    completed = True
                    for step in phase[done + 1:end]:
                        op = step['op']
                        if op in ('attach', 'key'):
                            continue
                        self.assertIn(op, ('press', 'wait_text'))
                        targets = set(step.get('any', [])) & visible
                        if not targets:
                            if step.get('optional'):
                                continue
                            completed = False
                            break
                        if op == 'press':
                            if 'Settings' in targets:
                                visible = {'Settings', 'Connectors'}
                            elif 'Connectors' in targets:
                                visible = {'Settings', 'Add connector'}
                    self.assertEqual(completed, ready)
