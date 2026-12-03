"""Mutation check for the QA-15 journeys of the chapter "Reference: desktop app, rules, schedules and
problem reports" (spec AC-4).

Each journey's verdict is the pure `decide(observed, expectation)` in its journey.mjs. For every
journey this test feeds the observations of a real run on the pinned release (fixtures/<id>.json,
taken from the launcher's result.json) to `decide`, once with the journey's own expectation (must be
`passed`) and once with the flipped expectation (must be `failed`). A journey that stays `passed`
under its flipped expectation is not delivered. Single-row mutations of each recording must fail too.

Live variant: QA_FLIP_EXPECTATION=1 bash qa/exploratory/<id>/local.sh <results> flips the main
expectation inside the real run; result.json must then say `failed`.
"""
import copy
import json
import re
import subprocess
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CHAPTER = 'reference-desktop-rules-schedules'
JOURNEYS = {
    'person-files-problem-report-only-from-browser-session': 'accepted',
    'system-account-is-refused-personal-setup-and-approval-rules': 'accepted',
    'member-cannot-read-schedule-history-of-a-colleagues-task': 'visible',
    'person-signs-in-to-desktop-app-by-confirming-in-browser': 'refused',
}
SCRIPT = ("const m = await import(process.argv[1]); const o = JSON.parse(process.argv[2]);"
          "const e = process.argv[3] || m.EXPECTATION;"
          "console.log(JSON.stringify({id: m.ID, expectation: m.EXPECTATION, verdict: m.decide(o, e),"
          " deviation: m.firstDeviation(o, e)}));")


def recorded(journey: str) -> dict:
    return json.loads((HERE / 'fixtures' / f'{journey}.json').read_text())


def verdict(journey: str, observed: dict, expectation: str | None = None) -> dict:
    module = (ROOT / 'qa/exploratory' / journey / 'journey.mjs').as_uri()
    out = subprocess.run(['node', '--input-type=module', '-e', SCRIPT, module, json.dumps(observed), expectation or ''],
                         check=True, capture_output=True, text=True, cwd=ROOT)
    return json.loads(out.stdout)


def mutated(journey: str, change) -> dict:
    observed = copy.deepcopy(recorded(journey))
    change(observed)
    return observed


class MutationTest(unittest.TestCase):
    def test_each_journey_passes_on_its_recorded_run_and_fails_when_its_expectation_is_flipped(self):
        for journey, flipped in JOURNEYS.items():
            with self.subTest(journey=journey):
                own = verdict(journey, recorded(journey))
                self.assertEqual(own['id'], journey)
                self.assertNotEqual(own['expectation'], flipped)
                self.assertEqual(own['verdict'], 'passed')
                self.assertIsNone(own['deviation'])
                self.assertEqual(verdict(journey, recorded(journey), flipped)['verdict'], 'failed')

    def test_a_single_deviating_row_fails_the_journey_with_that_row(self):
        report = 'person-files-problem-report-only-from-browser-session'
        setup = 'system-account-is-refused-personal-setup-and-approval-rules'
        history = 'member-cannot-read-schedule-history-of-a-colleagues-task'
        desktop = 'person-signs-in-to-desktop-app-by-confirming-in-browser'
        cases = [
            # the person's API key files the report after all
            (report, lambda o: o['refused']['person-api-key'].update(status=201, body={'id': 'x'}), 'person-api-key: HTTP status'),
            # the refusal carries another code
            (report, lambda o: o['refused']['system-account']['body'].update(code='person_required'), 'system-account: code'),
            # a refused report still reaches the inbox
            (report, lambda o: o['inbox'].append({'id': 'y', 'category': 'feedback', 'title': o['refused']['system-account']['marker'],
                                                  'body': ''}), 'system-account: reports in the inbox'),
            # the browser report is filed twice
            (report, lambda o: o['inbox'].append(dict(o['inbox'][0], id='z')), 'browser: reports in the inbox'),
            # the browser report is a replay of an earlier one
            (report, lambda o: o['browser']['body'].update(replayed=True), 'browser: not a replay'),
            # the system account reads the person's setup
            (setup, lambda o: o['system'].update({'GET setup': {'status': 200, 'body': {'first_job': None}}}), 'system GET setup: HTTP status'),
            # the dismissal is refused for another reason
            (setup, lambda o: o['system'].update({'POST dismiss': {'status': 404, 'body': {'code': 'not_found'}}}), 'system POST dismiss: HTTP status'),
            # the browser reads the system account's marker
            (setup, lambda o: o['browser']['body'].update(first_job=o['systemMarker']), 'browser readback: first_job'),
            # the system account's PUT wrote an audit entry
            (setup, lambda o: o['audit'].append({'action': 'user.setup_updated', 'actor_id': o['systemId'], 'actor_type': 'system_account'}),
             'audit user.setup_updated: actors'),
            # no rule was offered, so the refused writes had no real target
            (setup, lambda o: o['person']['rule'].update(offered=None, afterDismiss=None), 'rule offered by the chat'),
            # the refused dismiss declined the person's offered rule after all
            (setup, lambda o: o['person']['rule']['afterDismiss'].update(state='dismissed', decided_at='2026-11-28T00:00:00.000Z'),
             'rule after system dismiss: unchanged'),
            # the rule vanished from the person's list after the refused dismiss
            (setup, lambda o: o['person']['rule'].update(afterDismiss=None), 'rule after system dismiss: unchanged'),
            # the person could not store the rule in the browser
            (setup, lambda o: o['person']['rule'].update(accepted=dict(o['person']['rule']['offered'])), 'person stores the rule in the browser'),
            # the refused DELETE revoked the person's active rule after all
            (setup, lambda o: o['person']['rule']['afterDelete'].update(state='revoked', revoked_at='2026-11-28T00:00:00.000Z'),
             'rule after system DELETE: unchanged'),
            # the member gets the colleague's history
            (history, lambda o: o['member'].update(foreign=o['colleague']['own']), "member reads colleague's history: refused"),
            # refused, but the answer still lists entries
            (history, lambda o: o['member']['foreign']['body'].update(items=[]), "member reads colleague's history: no items"),
            # refused, but the answer still carries a history record under a non-array `items`
            (history, lambda o: o['member']['foreign']['body'].update(items={'id': 'qa-history', 'state': 'held'}),
             "member reads colleague's history: no items"),
            # refused, but the answer carries `items` set to null
            (history, lambda o: o['member']['foreign']['body'].update(items=None), "member reads colleague's history: no items"),
            # the member's own history lacks the paging cursor
            (history, lambda o: o['member']['own']['body'].pop('next_before_id'), 'member reads own history'),
            # the negative control does not exclude the member: the task is the member's own
            (history, lambda o: o['admin'].update(ownerId=o['member']['id']), "admin reader: owner of the colleague's task"),
            # the start does not lead to the confirmation page
            (desktop, lambda o: o['start'].update(status=200, path=None), 'start: redirect to the confirmation page'),
            # the decision returns to the app without the app's own state
            (desktop, lambda o: o['decision'].update(state='another state'), 'decision: back to the app with a code'),
            # the exchange is refused
            (desktop, lambda o: o['exchange'].update(status=401, cookie=False, body={'code': 'invalid_grant'}), 'exchange: HTTP status'),
            # the exchange hands out an API key
            (desktop, lambda o: o['exchange']['body'].update(api_key='sk_x'), 'exchange: no API key in the answer'),
            # the new session belongs to someone else
            (desktop, lambda o: o['desktop'].update(whoami='someone-else'), 'desktop session: the person'),
            # the person's browser does not list the new device
            (desktop, lambda o: o['browser']['installations']['body'].update(installations=[
                i for i in o['browser']['installations']['body']['installations'] if i['id'] != o['exchange']['body']['installation_id']]),
             'browser session: lists the desktop device'),
            # no completed sign-in in the audit log
            (desktop, lambda o: o.update(audit=[]), 'audit: completed desktop sign-in by the person'),
        ]
        for journey, change, row in cases:
            with self.subTest(journey=journey, row=row):
                result = verdict(journey, mutated(journey, change))
                self.assertEqual(result['verdict'], 'failed')
                self.assertEqual(result['deviation']['row'], row)

    def test_result_rows_cite_the_chapter_at_the_pinned_commit(self):
        for journey in JOURNEYS:
            text = (ROOT / 'qa/exploratory' / journey / 'journey.mjs').read_text()
            with self.subTest(journey=journey):
                self.assertIn(f"docChapter('{CHAPTER}', 'routes')", text)
                self.assertRegex(text, r"doc\.cite\((1[2-9]|2\d|3[0-6]),")  # a line of the spec's sections
                for field in ('persona:', 'goal:', 'action:', 'expected:', 'row.outcome_readback ='):
                    self.assertIn(field, text)

    def test_thin_launchers_keep_the_bulk_retest_shape(self):
        for journey in JOURNEYS:
            text = (ROOT / 'qa/exploratory' / journey / 'local.sh').read_text()
            with self.subTest(journey=journey):
                for token in ('qa/release-pin.sh', 'resolve-tag "$QA_PIN_TAG"', '"$QA_PIN_COMMIT"', 'verify-log.py',
                              'reservation=${2:-', 'qa/lib/launcher.sh'):
                    self.assertIn(token, text)
                self.assertNotIn('stage.py', text)
                self.assertNotIn('MEMFD', text)
                self.assertNotRegex(text, r'[0-9a-f]{40}')
                self.assertIn(f"export const ID = '{journey}'", (ROOT / 'qa/exploratory' / journey / 'journey.mjs').read_text())

    def test_design_lists_each_journey_once(self):
        design = (HERE / 'design.md').read_text()
        for journey in JOURNEYS:
            with self.subTest(journey=journey):
                self.assertEqual(len(re.findall(rf'^\| J\d `{journey}`', design, re.M)), 1)


if __name__ == '__main__':
    unittest.main()
