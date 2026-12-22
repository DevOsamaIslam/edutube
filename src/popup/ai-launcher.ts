/** Opens the AI interface page (built as the extension options page) in a new tab. */
export async function openAiInterface(): Promise<void> {
  const url = chrome.runtime.getURL('options/index.html');
  await chrome.tabs.create({ url });
}
