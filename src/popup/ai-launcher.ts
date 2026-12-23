async function openSection(section: 'preferences' | 'credits'): Promise<void> {
  const url = chrome.runtime.getURL(`options/index.html#${section}`);
  await chrome.tabs.create({ url });
}

/** Open the existing options page directly at its preferences section. */
export async function openPreferences(): Promise<void> {
  await openSection('preferences');
}

/** Open the options page directly at the SOL credit purchase section. */
export async function openCredits(): Promise<void> {
  await openSection('credits');
}
