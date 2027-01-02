import { readFileSync } from 'node:fs';

const german = readFileSync(new URL('../../../apps/clipper/src/i18n.ts', import.meta.url), 'utf8').split(/^  de: \{$/m)[1];
const germanMessage = key => german.match(new RegExp(`^    ${key}:\\s*"([^"]+)"`, 'm'))[1];

// The guide sentences (web-clipper.en.md) each journey tests and the Clipper messages it expects.
export const EN = {
  permissionDenied: 'Allow access to this engine to save the connection.',
  connectionVerified: 'Connection checked. Categories loaded and collection permission confirmed.',
  invalidEngine: 'Use an HTTP or HTTPS address.',
  retryPending: 'Saving is not confirmed yet. Retry; your draft remains available.',
  needsSettings: 'Sign in through the connection settings to collect pages.',
  missingWrite: 'Your account cannot collect clips. Ask for the intake:write permission. Your draft is still saved.',
  categoryMessages: ['Choose a valid category before collecting.', 'Enter a valid category.'],
  notKnowledge: 'Not yet admitted as knowledge or a skill.',
  menuPage: 'Save page to SubKit',
  menuSelection: 'Save selection to SubKit',
  tryAgain: 'Try again',
};
export const DE = {
  connectionVerified: germanMessage('connectionVerified'),
  menuPage: 'Seite in SubKit sichern',
  save: 'Sammeln',
};

export const BASIS = {
  'clipper-connect-denied-host-access-then-allowed': [
    '2. Select **Sign in with browser** and allow Chrome to access that address.',
    'The sign-in window closes and the Clipper checks the connection.',
    'For an older engine, enter an API key under **Advanced settings** and select **Save connection**.',
    '| "Allow access to this engine to save the connection." | Save again and allow access when Chrome asks. |',
  ],
  'clipper-rejects-unsupported-engine-address': [
    '| "Use an HTTP or HTTPS address." | Use `http://` or `https://`. The address must not contain a user name, a password, a `?query` or a `#fragment`. |',
  ],
  'clipper-shortcut-collects-clean-article-with-source-facts': [
    '- **A page:** the main article text as Markdown, links as absolute addresses, without navigation and recommendations.',
    'It also keeps the source address, author and publish date when the page provides them.',
    'On success, the popup says for example "Collected: research. Not yet admitted as knowledge or a skill." **Review in chat** starts the review right away.',
  ],
  'clipper-context-menu-saves-only-the-selection': [
    'It is quicker to right-click and select **Save page to SubKit** or **Save selection to SubKit**, or to press **Alt+Shift+K**. Change the shortcut at `chrome://extensions/shortcuts`.',
    '- **A selection:** only the selected text. From the toolbar or the shortcut, the Web Clipper uses your selection if there is one, otherwise the whole article.',
  ],
  'clipper-new-category-validated-then-reused': [
    '4. Pick a **Category**, or select **New category**. Names use lowercase letters, digits and hyphens, up to 40 characters.',
    '| "Choose a valid category before collecting." or "Enter a valid category." | Use lowercase letters, digits and hyphens, at most 40 characters. |',
  ],
  'clipper-edited-clip-keeps-original-capture': [
    '6. Optional: open **Details and edit content** to see author and date and to edit the Markdown.',
    '- **Originals stay:** the engine keeps the original captured snapshot. Later edits do not overwrite it, and the item stays linked to the knowledge or skill made from it.',
  ],
  'clipper-image-links-kept-without-upload': [
    'It also keeps the source address, author and publish date when the page provides them. Image links stay in the text; the Web Clipper uploads no image files and no screenshots.',
  ],
  'clipper-redacts-credentials-before-saving': [
    '- **Credentials are redacted:** before saving, SubKit replaces recognizable credentials (API keys, tokens, private keys, signed-link signatures) with a marker. The values are never stored. Personal data is kept, so don\'t clip pages that show passwords or keys.',
  ],
  'clipper-review-in-chat-opens-the-collected-item': [
    'On success, the popup says for example "Collected: research. Not yet admitted as knowledge or a skill." **Review in chat** starts the review right away.',
  ],
  'clipper-toolbar-popup-collects-with-a-note': [
    '1. In the toolbar, select the "SubKit Clipper" icon.',
    '3. Optional: fill in **Why is this interesting?**.',
    '7. Select **Collect**.',
  ],
  'clipper-same-page-is-never-collected-twice': [
    'If you collect a page whose item is still open in the **Inbox**, SubKit adds the new capture to that item instead of creating another one.',
  ],
  'clipper-unreachable-engine-keeps-draft-and-retries-once': [
    'If saving fails, your draft stays in the Web Clipper. Trying again never creates a second item.',
    '| "Saving is not confirmed yet. Retry; your draft remains available." | The network or the engine failed. Select **Try again**. |',
  ],
  'clipper-key-without-collect-right-is-refused-with-guidance': [
    '| “Your account cannot read categories” or “Your account cannot collect clips” | Ask your workspace administrator for `intake:read` and `intake:write`. Your draft stays saved. |',
  ],
  'clipper-help-opens-the-guide-on-the-engine': [
    'The Web Clipper shows messages in the selected language. **Help** in the popup and in the settings opens this chapter on your engine.',
  ],
  'clipper-shows-the-selected-language': [
    'The Web Clipper shows messages in the selected language. **Help** in the popup and in the settings opens this chapter on your engine.',
  ],
  'clipper-key-is-session-only-across-browser-restart': [
    '- **Your credentials** stay in the browser’s session storage. Sign in again after restarting the browser.',
    '- **What the key can reach:** the **Web Clipper** preset grants only viewing and editing collected items (`intake:read`, `intake:write`), including other people\'s clips in your workspace. Revoke the key in the Cockpit when you no longer need it.',
    '| “Sign in through the connection settings” | Open settings (⚙), check the address and select **Sign in with browser**. |',
  ],
};
