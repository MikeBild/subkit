# Prepared signed Desktop post-login journeys

This directory deliberately has no runner registration. The active sign-in/fixture
owner must first deliver an authenticated disposable native profile and a
release-bound receipt. Until then:

```bash
python3 qa/desktop/post-login/validate-journeys.py
```

only validates the contract and reports `prepared_not_executed`; it is not a
product test result.

The three contracts are independent user goals, not navigation counts:

- menu-bar reopening of an already signed app after its main window closes;
- stopping a live local run and proving its later synthetic write did not occur;
- granting one disposable folder, producing a scoped harmless file, then
  relaunching and reading back the allowance.

A future native batch may select a case only after it provides every listed
prerequisite, action, side-effect oracle, evidence file and cleanup action in
[journeys.v1.json](journeys.v1.json). The integration owner should add a
dedicated `post-login-…` stage to the existing reviewed batch only after the
signed-in fixture is stable; do not fold these into Welcome, Settings or
sign-in stage counts.
