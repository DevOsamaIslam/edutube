import type { WatchlistChannel } from '../services/WatchlistService';

const CHANNEL_MESSAGE = 'edutube:get-channel';
export { CHANNEL_MESSAGE };

export function isYoutubeUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      (url.hostname === 'youtube.com' || url.hostname.endsWith('.youtube.com'))
    );
  } catch {
    return false;
  }
}

function makeChannel(
  id: string,
  name: string | undefined,
  url: string,
): WatchlistChannel {
  return { id, name: name?.trim() || id, url };
}

/** Parse only real channel pages; watch pages need their linked channel instead. */
export function parseChannelUrl(value: string, name?: string): WatchlistChannel | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!isYoutubeUrl(url.href)) return null;

  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }

  const handle = path.match(/^\/@([^/]+)(?:\/.*)?\/?$/);
  if (handle) {
    const handleName = handle[1];
    if (!handleName) return null;
    return makeChannel(
      `@${handleName.toLowerCase()}`,
      name,
      `https://www.youtube.com/@${handleName}`,
    );
  }

  const channelId = path.match(/^\/channel\/([A-Za-z0-9_-]+)(?:\/.*)?\/?$/);
  if (channelId) {
    const id = channelId[1];
    return makeChannel(
      `channel:${id}`,
      name,
      `https://www.youtube.com/channel/${id}`,
    );
  }

  const legacy = path.match(/^\/(c|user)\/([^/]+)(?:\/.*)?\/?$/);
  if (legacy) {
    const type = legacy[1];
    const legacyName = legacy[2];
    return makeChannel(
      `legacy:${type}:${legacyName.toLowerCase()}`,
      name,
      `https://www.youtube.com/${type}/${legacyName}`,
    );
  }

  return null;
}

function pageTitle(document: Document): string | undefined {
  const title = document.title.replace(/\s+[-|]\s+YouTube\s*$/i, '').trim();
  return title || undefined;
}

/** Read the channel from a channel page or from the owner link on a video page. */
export function getChannelFromPage(
  document: Document,
  pageUrl: string,
): WatchlistChannel | null {
  const fromUrl = parseChannelUrl(pageUrl);
  if (fromUrl) return { ...fromUrl, name: pageTitle(document) || fromUrl.name };

  const selectors = [
    'ytd-video-owner-renderer a#channel-name',
    'ytd-video-owner-renderer a[href*="/@"]',
    'ytd-video-owner-renderer a[href*="/channel/"]',
    'a#channel-name',
    'ytd-channel-name a',
  ];
  let fallbackName: string | undefined;

  for (const selector of selectors) {
    const anchor = document.querySelector<HTMLAnchorElement>(selector);
    if (!anchor) continue;
    const text = anchor.textContent?.trim();
    fallbackName = fallbackName || text || anchor.getAttribute('title') || undefined;
    const href = anchor.getAttribute('href');
    if (!href) continue;
    try {
      const channel = parseChannelUrl(new URL(href, pageUrl).href, text || fallbackName);
      if (channel) return channel;
    } catch {
      // Ignore malformed links and continue looking for the owner link.
    }
  }

  const channelId = document
    .querySelector('meta[itemprop="channelId"]')
    ?.getAttribute('content')?.trim();
  if (channelId) {
    return parseChannelUrl(
      `https://www.youtube.com/channel/${encodeURIComponent(channelId)}`,
      fallbackName,
    );
  }

  return null;
}
