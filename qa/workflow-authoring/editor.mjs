import assert from 'node:assert/strict';

export async function openBuilder(page,origin,id) {
  const detail=url=>url.origin===origin && url.pathname==='/cockpit/workflows/'+id;
  assert.ok(detail(new URL(page.url())), 'Wrong workflow before opening the builder');
  const visible=name=>page.getByTestId(name).filter({visible:true}).first();
  // The wizard already opens the full page (?tab=overview). A collection hit
  // opens the summary and requires the explicit form action.
  const full=visible('detail-workflows');
  const edit=visible('workflow-edit');
  await full.or(edit).first().waitFor();
  if (!await full.isVisible()) {
    await edit.click();
    await page.waitForURL(url=>detail(url)&&url.searchParams.get('edit')==='1');
  }
  await full.waitFor();
  const build=visible('workflow-section-build-toggle');
  await build.waitFor();
  if (await build.getAttribute('aria-expanded')==='false') await build.click();
  await visible('workflow-flow-trigger').waitFor();
  assert.ok(detail(new URL(page.url())), 'Wrong workflow in the builder');
}
