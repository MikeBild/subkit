"""Mutation check for the QA-5 token journeys, the QA-7 caller-limit journeys and the QA-8 daily-quota journeys (spec AC-4 of each).

Each journey's verdict is the pure `decide(observed, expectation)` in its journey.mjs. For every
journey this test feeds the observations of a real run on the pinned release (fixtures/<id>.json,
written by the launcher's result.json) to `decide`, once with the journey's own expectation
(must be `passed`) and once with the flipped expectation (must be `failed`). A journey that stays
`passed` under its flipped expectation is not delivered.

Live variant: QA_FLIP_EXPECTATION=1 bash qa/exploratory/<id>/local.sh <results> flips the main
expectation inside the real run; result.json must then say `failed`.
"""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
JOURNEYS = {
    'app-user-runs-product-workflow-with-own-sign-in': 'refused',
    'app-token-failing-a-verification-rule-is-refused': 'accepted',
    'app-user-signs-in-again-after-expired-token': 'stuck',
    'app-user-is-refused-the-mcp-surface': 'accepted',
    'app-user-account-stays-limited-to-its-product': 'accepted',
    'app-user-with-a-workspace-email-gets-a-separate-member-account': 'linked',
    'app-retries-live-after-held-preparation-is-refused': 'stuck',
    'app-user-reads-own-daily-allowance-and-reset': 'not_counted',
    'app-user-over-daily-quota-keeps-paid-answer-and-is-refused': 'charged_again',
    'app-user-gets-unit-refunded-after-failed-run-and-asks-again': 'kept_charge',
}

# v13.2.0 answers /mcp with 403 {"code":"forbidden","message":"product_caller_forbidden"}; the chapter
# promises the refusal code product_caller_forbidden (QA-7 report, Deviations).
RECORDED_DEVIATIONS = {
    'app-user-is-refused-the-mcp-surface': (
        {'row': 'initialize: code', 'expected': 'product_caller_forbidden', 'actual': 'forbidden'},
        lambda o: [o['mcp'][call]['body'].update(code='product_caller_forbidden') for call in ('initialize', 'tools/list')]),
}


def recorded(journey: str) -> dict:
    return json.loads((HERE / 'fixtures' / f'{journey}.json').read_text())


def documented(journey: str) -> dict:
    observed = recorded(journey)
    if journey in RECORDED_DEVIATIONS:
        RECORDED_DEVIATIONS[journey][1](observed)
    return observed


def verdict(journey: str, expectation: str | None, observed: dict | None = None) -> dict:
    script = ("const m = await import(process.argv[1]); const o = JSON.parse(process.argv[2]);"
              "const e = process.argv[3] || m.EXPECTATION;"
              "console.log(JSON.stringify({id: m.ID, expectation: m.EXPECTATION, verdict: m.decide(o, e),"
              " deviation: m.firstDeviation ? m.firstDeviation(o, e) : undefined}));")
    observed = json.dumps(documented(journey) if observed is None else observed)
    module = (ROOT / 'qa/exploratory' / journey / 'journey.mjs').as_uri()
    out = subprocess.run(['node', '--input-type=module', '-e', script, module, observed, expectation or ''],
                         check=True, capture_output=True, text=True, cwd=ROOT)
    return json.loads(out.stdout)


def decide_mutated(journey: str, observed: dict) -> str:
    """The journey's verdict with its own expectation over a mutated observation."""
    with tempfile.NamedTemporaryFile('w', suffix='.json') as handle:
        json.dump(observed, handle)
        handle.flush()
        script = ("const m = await import(process.argv[1]); const fs = await import('node:fs');"
                  "console.log(m.decide(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))));")
        out = subprocess.run(['node', '--input-type=module', '-e', script,
                              (ROOT / 'qa/exploratory' / journey / 'journey.mjs').as_uri(), handle.name],
                             check=True, capture_output=True, text=True, cwd=ROOT)
    return out.stdout.strip()


class MutationTest(unittest.TestCase):
    def test_each_journey_passes_on_its_documented_run_and_fails_when_its_expectation_is_flipped(self):
        for journey, flipped in JOURNEYS.items():
            with self.subTest(journey=journey):
                own = verdict(journey, None)
                self.assertEqual(own['id'], journey)
                self.assertNotEqual(own['expectation'], flipped)
                self.assertEqual(own['verdict'], 'passed')
                self.assertEqual(verdict(journey, flipped)['verdict'], 'failed')

    def test_a_recorded_product_defect_is_a_truthful_failure_with_its_first_deviating_row(self):
        for journey, (row, _) in RECORDED_DEVIATIONS.items():
            with self.subTest(journey=journey):
                own = verdict(journey, None, recorded(journey))
                self.assertEqual(own['verdict'], 'failed')
                self.assertEqual(own['deviation'], row)

    def test_the_mcp_refusal_identifier_only_in_message_does_not_pass(self):
        journey = 'app-user-is-refused-the-mcp-surface'
        observed = documented(journey)
        observed['mcp']['tools/list']['body'].update(code='forbidden', message='product_caller_forbidden')
        own = verdict(journey, None, observed)
        self.assertEqual(own['verdict'], 'failed')
        self.assertEqual(own['deviation']['row'], 'tools/list: code')

    def test_the_held_preparation_refusal_identifier_only_in_message_does_not_pass(self):
        journey = 'app-retries-live-after-held-preparation-is-refused'
        observed = documented(journey)
        observed['held']['body'].update(code='forbidden', message='product_preparation_forbidden')
        own = verdict(journey, None, observed)
        self.assertEqual(own['verdict'], 'failed')
        self.assertEqual(own['deviation'], {'row': 'held: code', 'expected': 'product_preparation_forbidden',
                                            'actual': 'forbidden'})

    def test_a_single_deviating_row_fails_the_rejection_journey(self):
        journey = 'app-token-failing-a-verification-rule-is-refused'
        observed = json.loads((HERE / 'fixtures' / f'{journey}.json').read_text())
        observed['rules']['anonymous-subject'] = {'status': 200, 'body': {}, 'executionId': 'x', 'appReadStatus': 'succeeded'}
        self.assertEqual(decide_mutated(journey, observed), 'failed')

    def test_a_single_deviating_row_fails_each_quota_journey(self):
        def load(journey):
            return json.loads((HERE / 'fixtures' / f'{journey}.json').read_text())
        cases = []
        o = load('app-user-over-daily-quota-keeps-paid-answer-and-is-refused')
        o['replay'] = {**o['over'], 'executionId': None}  # the replay at the limit refused as rate_limited
        cases.append(('app-user-over-daily-quota-keeps-paid-answer-and-is-refused', o))
        o = load('app-user-over-daily-quota-keeps-paid-answer-and-is-refused')
        del o['over']['body']['usage']  # 429 without the documented usage
        cases.append(('app-user-over-daily-quota-keeps-paid-answer-and-is-refused', o))
        o = load('app-user-reads-own-daily-allowance-and-reset')
        o['other']['body']['usedToday'] = 1  # the second user charged for the first user's run
        cases.append(('app-user-reads-own-daily-allowance-and-reset', o))
        o = load('app-user-reads-own-daily-allowance-and-reset')
        o['before']['body']['resetsAt'] = o['before']['body']['resetsAt'].replace('T23:', 'T22:')  # not local midnight
        cases.append(('app-user-reads-own-daily-allowance-and-reset', o))
        o = load('app-user-gets-unit-refunded-after-failed-run-and-asks-again')
        o['failed']['appRead']['error'] = None  # failed run without the documented error code
        cases.append(('app-user-gets-unit-refunded-after-failed-run-and-asks-again', o))
        for journey, observed in cases:
            with self.subTest(journey=journey):
                self.assertEqual(decide_mutated(journey, observed), 'failed')

    def test_a_single_deviating_row_fails_each_caller_limit_journey(self):
        mutations = {
            'app-user-is-refused-the-mcp-surface': lambda o: o['mcp']['tools/list'].update(
                body={'code': 'forbidden', 'message': 'forbidden'}),
            'app-user-account-stays-limited-to-its-product': lambda o: o['forbidden']['api-key'].update(
                status=201, body={'plaintext_key': 'sk_x'}),
            'app-user-with-a-workspace-email-gets-a-separate-member-account': lambda o: o['admin']['newUsers'][0].update(
                email='qa-usage-reader@example.test'),
            'app-retries-live-after-held-preparation-is-refused': lambda o: o['held'].update(executionId='x'),
        }
        for journey, mutate in mutations.items():
            with self.subTest(journey=journey):
                observed = documented(journey)
                mutate(observed)
                self.assertEqual(decide_mutated(journey, observed), 'failed')

    def test_thin_launchers_keep_the_bulk_retest_shape(self):
        for journey in JOURNEYS:
            text = (ROOT / 'qa/exploratory' / journey / 'local.sh').read_text()
            for token in ('qa/release-pin.sh', 'resolve-tag "$QA_PIN_TAG"', '"$QA_PIN_COMMIT"', 'verify-log.py',
                          'reservation=${2:-', 'qa/lib/launcher.sh'):
                self.assertIn(token, text, journey)
            self.assertNotIn('stage.py', text)
            self.assertNotIn('MEMFD', text)
            self.assertNotRegex(text, r'[0-9a-f]{40}')
            self.assertIn(f"'{journey}'", (ROOT / 'qa/exploratory' / journey / 'journey.mjs').read_text())


if __name__ == '__main__':
    unittest.main()
