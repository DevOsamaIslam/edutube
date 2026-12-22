import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getActiveChannel } from './channel';

const query = vi.fn();
const sendMessage = vi.fn();
const channel = {
  id: '@mychannel',
  name: 'My Channel',
  url: 'https://www.youtube.com/@MyChannel',
};

beforeEach(() => {
  query.mockReset();
  sendMessage.mockReset();
  vi.stubGlobal('chrome', { tabs: { query, sendMessage } });
});

afterEach(() => vi.unstubAllGlobals());

describe('getActiveChannel', () => {
  it('uses channel information supplied by the content script', async () => {
    query.mockResolvedValue([{ id: 1, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }]);
    sendMessage.mockResolvedValue({ channel });

    await expect(getActiveChannel()).resolves.toEqual(channel);
    expect(sendMessage).toHaveBeenCalledWith(1, { type: 'edutube:get-channel' });
  });

  it('falls back to the channel URL if the content script is unavailable', async () => {
    query.mockResolvedValue([{ id: 1, url: 'https://www.youtube.com/@MyChannel/videos' }]);
    sendMessage.mockRejectedValue(new Error('No receiving end'));

    await expect(getActiveChannel()).resolves.toMatchObject({ id: '@mychannel' });
  });

  it('does not offer a channel action on non-YouTube pages', async () => {
    query.mockResolvedValue([{ id: 1, url: 'https://example.com' }]);

    await expect(getActiveChannel()).resolves.toBeNull();
    expect(sendMessage).not.toHaveBeenCalled();
  });
});
