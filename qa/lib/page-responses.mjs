/** Record the JSON answers that the pages opened after this call receive. */
export async function recordJson(page, matches) {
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
