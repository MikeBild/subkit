import assert from 'node:assert/strict';

export async function forecastDeals(row, runRecipe) {
  const original = await runRecipe(row, 'list-deals', {});
  row.originalResult = original.result;
  return runRecipe(row, 'list-deals', {}, {
    slot: 'edited-transform-and-owner-projection',
    edit(definition) {
      const [list, transform] = definition.steps;
      list.query.properties += ',pipeline,hubspot_owner_id';
      transform.language = 'javascript';
      transform.expression = 'const rows = input.scope.list.data; return rows.map(({id,properties}) => ({ id, name: properties.dealname, amount: properties.amount, stage: properties.dealstage, pipeline: properties.pipeline, owner: properties.hubspot_owner_id }));';
    },
  });
}

export function checkForecast(result, stages, agents, before) {
  assert.equal(before.deals.length, 3);
  assert.equal(new Set(before.deals.map(d => d.id)).size, 3);
  const mapped = result.map(d => [d.id, d.amount, d.pipeline, d.stage, d.owner,
    stages.find(s => s.id === d.stage)?.label, agents.find(o => o.id === d.owner)?.firstName]);
  assert.deepEqual(mapped, before.deals.map(({id, properties: p}) => [
    id, p.amount, p.pipeline, p.dealstage, p.hubspot_owner_id,
    before.pipelines.find(v => v.id === p.pipeline).stages.find(s => s.id === p.dealstage).label,
    before.owners.find(o => o.id === p.hubspot_owner_id).firstName,
  ]));
  return mapped;
}

export function verifyVisibleOutput(url, target, text, expected) {
  const actual = new URL(url);
  assert.equal(actual.origin, target.origin);
  assert.equal(actual.pathname, target.pathname);
  const rows = JSON.parse(text);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows, expected);
  return rows.length;
}

export async function readForecast(page, base, run) {
  assert.ok(run.id);
  const index = run.steps.findIndex(step => step.id === 'out' && step.status === 'succeeded');
  assert.ok(index >= 0);
  const target = new URL('/cockpit/runs/' + encodeURIComponent(run.id), base);
  await page.goto(target.href, {waitUntil:'domcontentloaded'});
  const steps = page.getByTestId('run-detail-steps');
  const disclosure = steps.getByTestId('run-detail-steps-toggle');
  await disclosure.waitFor({state:'visible', timeout:10000});
  if (await disclosure.getAttribute('aria-expanded') === 'false') await disclosure.click();
  assert.equal(await disclosure.getAttribute('aria-expanded'), 'true');
  await steps.getByTestId('run-detail-step-' + index).click({timeout:10000});
  const details = page.getByTestId('run-step-sheet').getByTestId('run-step-technical');
  const toggle = details.getByTestId('run-step-technical-toggle');
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  await details.getByTestId('run-step-key').getByText('out',{exact:true}).waitFor({state:'visible', timeout:7000});
  const code = details.getByTestId('run-step-output').locator('code');
  await code.waitFor({state:'visible',timeout:7000});
  const text = await code.innerText();
  const count = verifyVisibleOutput(page.url(), target, text, run.output);
  return {execution_id:run.id,step:'out',count};
}
