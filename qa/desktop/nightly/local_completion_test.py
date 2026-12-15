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
        visible = {'Tools', 'Environment names'}  # incidental text is not the tool readback
        observed = False
        captured = False
        for step in phase[allow + 1:]:
            targets = set(step.get('any', [])) & visible
            if step['op'] == 'press' and targets == {'Tools'}:
                visible = {'Environment names'}
            elif step['op'] == 'press' and targets == {'Environment names'}:
                visible = {'Details'}
            elif step['op'] == 'press' and targets == {'Details'}:
                visible = {'env_dump'}
            elif step['op'] == 'wait_text' and step.get('assert') and targets == {'env_dump'}:
                observed = True
            elif step['op'] == 'texts' and step.get('as') == 'tool_screen':
                captured = observed
        self.assertTrue(observed and captured, 'must retain the actual server tool name')
