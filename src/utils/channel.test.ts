import { beforeEach, describe, expect, it } from 'vitest';
import { getChannelFromPage, isYoutubeUrl, parseChannelUrl } from './channel';

beforeEach(() => {
  document.body.innerHTML = '';
  document.title = '';
});

describe('channel detection', () => {
  it('recognizes YouTube URLs and parses handle and channel ID pages', () => {
    expect(isYoutubeUrl('https://www.youtube.com/@example')).toBe(true);
    expect(isYoutubeUrl('https://example.com/@example')).toBe(false);
    expect(parseChannelUrl('https://www.youtube.com/@MyChannel/videos')).toEqual({
      id: '@mychannel',
      name: '@mychannel',
      url: 'https://www.youtube.com/@MyChannel',
    });
    expect(parseChannelUrl('https://www.youtube.com/channel/UC123')).toMatchObject({
      id: 'channel:UC123',
      url: 'https://www.youtube.com/channel/UC123',
    });
    expect(parseChannelUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });

  it('uses the channel owner link and name on a video page', () => {
    document.body.innerHTML = `
      <ytd-video-owner-renderer>
        <a id="channel-name" href="/@MyChannel">My Channel</a>
      </ytd-video-owner-renderer>
    `;
    expect(getChannelFromPage(document, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      id: '@mychannel',
      name: 'My Channel',
      url: 'https://www.youtube.com/@MyChannel',
    });
  });

  it('uses the page title on a channel page and channel ID metadata as a fallback', () => {
    document.title = 'My Channel - YouTube';
    expect(getChannelFromPage(document, 'https://www.youtube.com/@MyChannel')).toMatchObject({
      name: 'My Channel',
    });

    document.body.innerHTML = '<meta itemprop="channelId" content="UC123">';
    expect(getChannelFromPage(document, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({
      id: 'channel:UC123',
    });
  });
});
