import { WatchlistChannelSchema, type WatchlistChannel } from '../services/WatchlistService';
import { CHANNEL_MESSAGE, isYoutubeUrl, parseChannelUrl } from '../utils/channel';

/** Find the channel for the tab that is active when the popup opens. */
export async function getActiveChannel(): Promise<WatchlistChannel | null> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || !isYoutubeUrl(tab.url)) return null;

    try {
      const response = await chrome.tabs.sendMessage(tab.id, { type: CHANNEL_MESSAGE });
      const parsed = WatchlistChannelSchema.safeParse(response?.channel);
      if (parsed.success) return parsed.data;
    } catch {
      // The content script may not have finished loading; a channel URL still
      // provides enough information for channel pages.
    }
    return parseChannelUrl(tab.url);
  } catch {
    return null;
  }
}
