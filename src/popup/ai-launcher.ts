async function openSection(section: 'settings' | 'credits'): Promise<void> {
  const url = chrome.runtime.getURL(`options/index.html#${section}`);
  await chrome.tabs.create({ url });
}

/** Open the existing options page directly at its settings section. */
export async function openSettings(): Promise<void> {
  await openSection('settings');
}
