/** Open the existing options page directly at its preferences section. */
export async function openPreferences(): Promise<void> {
  const url = chrome.runtime.getURL('options/index.html#preferences');
  await chrome.tabs.create({ url });
}
