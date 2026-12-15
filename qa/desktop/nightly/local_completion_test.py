"""Regression coverage for #1446 round 2 completion observations."""
import unittest
import journeys


class LocalCompletionTest(unittest.TestCase):
    def test_workspace_opens_connectors_and_observes_its_page(self):
        phase = journeys.by_id()['desktop-local-workspace-runs-engine-and-database-without-server'].phases[0]
        done = next(i for i, step in enumerate(phase) if step.get('any') == ['Done'])
        visible = {'Settings'}
        observed = False
        for step in phase[done + 1:]:
            targets = set(step.get('any', [])) & visible
            if step['op'] == 'press' and targets == {'Settings'}:
                visible = {'Connectors'}
            elif step['op'] == 'press' and targets == {'Connectors'}:
                visible = {'Connectors', 'Add connector'}
            elif step['op'] == 'wait_text' and step.get('assert') and targets == {'Add connector'}:
                observed = True
        self.assertTrue(observed, 'must observe the Connectors page after opening it')

    def test_stdio_observes_server_tool_name_after_opening_tools(self):
        phase = journeys.by_id()['desktop-user-confirms-stdio-connector-in-local-workspace'].phases[0]
        allow = next(i for i, step in enumerate(phase) if step.get('any') == ['Allow and start command'])
        steps = phase[allow + 1:]
        self.assertEqual(steps[0].get('any'), ['Tools'])
        title = next(i for i, step in enumerate(steps)
                     if step['op'] == 'wait_text' and step.get('assert')
                     and step.get('any') == ['Environment names'])
        self.assertEqual(steps[title + 1]['op'], 'press')
        self.assertEqual(steps[title + 1].get('any'), ['Environment names'])
        self.assertEqual(steps[title + 2]['op'], 'stdio_ax_observation')
        self.assertEqual(steps[title + 3]['op'], 'stdio_tool_details')
        self.assertFalse(any(step['op'] == 'press' and step.get('any') == ['Details']
                             for step in steps))
        # Execute the registered scoped operation: exact-name capture succeeds,
        # while ambiguity, a closed disclosure and a near-match name fail.
        from stdio_details_test import StdioDetailsTest
        StdioDetailsTest().test_scoped_disclosure_is_independent_of_candidate_order_and_fails_closed()
