/** Opens the AI interface page (built as the extension options page) in a new tab. */
export async function openAiInterface(): Promise<void> {
  const url = chrome.runtime.getURL('options/index.html');
  await chrome.tabs.create({ url });
}

/** Open the existing options page directly at its preferences section. */
export async function openPreferences(): Promise<void> {
  const url = chrome.runtime.getURL('options/index.html#preferences');
  await chrome.tabs.create({ url });
}
