/** Record the JSON answers that the pages opened after this call receive. */
export async function recordJson(page, matches) {
  // An open page may still receive answers, and Chromium drops their bodies once it is left.
  await page.goto('about:blank');
  const answers = [];
  page.on('response', response => {
    if (!matches(response)) return;
    // Chromium drops earlier bodies after a while, so each one is read as it arrives.
    const body = response.json();
    body.catch(() => {});
    answers.push({response, body});
  });
  return answers;
}
