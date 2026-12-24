import { openSettings } from './ai-launcher';
import { getActiveChannel } from './channel';
import { interpolate, translate, type InterfaceKey } from '../i18n';
import { requestBackendQuota } from '../services/BackendService';
import { BACKEND_QUOTA_UPDATED_MESSAGE, type QuotaInfo } from '../services/backend-contract';
import {
  DEFAULT_PREFERENCES,
  getPreferences,
  savePreferences,
  subscribeToPreferences,
  type LanguageCode,
} from '../services/PreferencesService';
import {
  MAX_WATCHLIST_CHANNELS,
  WatchlistLimitError,
  addChannelToWatchlist,
  getWatchlist,
  isChannelInWatchlist,
  removeChannelFromWatchlist,
  subscribeToWatchlist,
  type WatchlistChannel,
} from '../services/WatchlistService';

const element = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

let channels: WatchlistChannel[] = [];
let currentChannel: WatchlistChannel | null = null;
let interfaceLanguage: LanguageCode = DEFAULT_PREFERENCES.interfaceLanguage;
let currentPreferences = DEFAULT_PREFERENCES;
let quota: QuotaInfo | null = null;
let quotaError = false;
let busy = false;
let statusMessage = '';

const t = (key: InterfaceKey) => translate(interfaceLanguage, key);

function applyLanguage() {
  document.documentElement.lang = interfaceLanguage;
  document.documentElement.dir = interfaceLanguage === 'he' ? 'rtl' : 'ltr';
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((node) => {
    node.textContent = t(node.dataset.i18n as InterfaceKey);
  });
}

function applyTheme() {
  const theme = currentPreferences.darkMode ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

function renderThemeToggle() {
  const toggle = element<HTMLButtonElement>('toggle-dark-mode');
  const label = currentPreferences.darkMode ? t('lightMode') : t('darkMode');
  toggle.setAttribute('aria-label', label);
  toggle.setAttribute('title', label);
  toggle.setAttribute('aria-pressed', String(currentPreferences.darkMode));
}

function showError(error: unknown) {
  statusMessage = error instanceof WatchlistLimitError
    ? t('limitReached')
    : t('storageError');
}

function renderQuota() {
  const value = element('quota-value');
  const detail = element('quota');
  if (currentPreferences.aiMode === 'local') {
    value.textContent = t('localAiBadge');
    detail.textContent = t('localAi');
  } else if (!currentPreferences.apiKey || quotaError) {
    value.textContent = '—';
    detail.textContent = t('quotaUnavailable');
  } else if (quota) {
    value.textContent = `${quota.remaining}/${quota.limit}`;
    detail.textContent = interpolate(interfaceLanguage, 'quotaValue', {
      remaining: quota.remaining,
      limit: quota.limit,
      resetAt: new Date(quota.resetAt).toLocaleString(),
    });
  } else {
    value.textContent = '…';
    detail.textContent = 'Loading quota…';
  }
}

async function refreshQuota() {
  if (currentPreferences.aiMode === 'local' || !currentPreferences.apiKey) {
    quota = null;
    quotaError = false;
    renderQuota();
    return;
  }
  try {
    quota = await requestBackendQuota();
    quotaError = false;
  } catch {
    quota = null;
    quotaError = true;
  }
  renderQuota();
}

function render() {
  renderQuota();
  renderThemeToggle();
  const added = isChannelInWatchlist(channels, currentChannel);
  const atLimit = currentChannel !== null && !added && channels.length >= MAX_WATCHLIST_CHANNELS;
  element('watchlist-count').textContent = interpolate(interfaceLanguage, 'guestLimit', {
    count: channels.length,
  });
  element('watchlist-empty').hidden = channels.length > 0;
  element('watchlist').hidden = channels.length === 0;
  element('watchlist-status').textContent = statusMessage || (atLimit ? t('limitReached') : '');

  const current = element('current-channel');
  const toggle = element<HTMLButtonElement>('toggle-channel');
  if (!currentChannel) {
    current.textContent = t('openVideoOrChannel');
    toggle.hidden = true;
  } else {
    current.textContent = added
      ? interpolate(interfaceLanguage, 'alreadyAdded', { channel: currentChannel.name })
      : interpolate(interfaceLanguage, 'addPrompt', { channel: currentChannel.name });
    toggle.hidden = false;
    toggle.textContent = added ? t('removeChannel') : t('addChannel');
    toggle.classList.toggle('danger', added);
    toggle.disabled = busy || atLimit;
  }

  const list = element('watchlist');
  list.replaceChildren();
  channels.forEach((channel) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = channel.url;
    link.textContent = channel.name;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'danger';
    remove.textContent = t('remove');
    remove.setAttribute('aria-label', `${t('remove')} ${channel.name}`);
    remove.disabled = busy;
    remove.addEventListener('click', () => void removeChannel(channel.id));
    item.append(link, remove);
    list.append(item);
  });
}

async function removeChannel(id: string) {
  if (busy) return;
  busy = true;
  statusMessage = '';
  render();
  try {
    channels = await removeChannelFromWatchlist(id);
  } catch (error) {
    showError(error);
  } finally {
    busy = false;
    render();
  }
}

async function toggleChannel() {
  if (!currentChannel || busy) return;
  const channel = currentChannel;
  const added = isChannelInWatchlist(channels, channel);
  busy = true;
  statusMessage = '';
  render();
  try {
    channels = added
      ? await removeChannelFromWatchlist(channel.id)
      : await addChannelToWatchlist(channel);
  } catch (error) {
    showError(error);
  } finally {
    busy = false;
    render();
  }
}

async function toggleDarkMode() {
  try {
    currentPreferences = await savePreferences({
      ...currentPreferences,
      darkMode: !currentPreferences.darkMode,
    });
    statusMessage = '';
  } catch {
    statusMessage = t('storageError');
  }
  applyTheme();
  render();
}

async function initPopup() {
  element('open-settings').addEventListener('click', () => void openSettings());
  element('toggle-dark-mode').addEventListener('click', () => void toggleDarkMode());
  element('toggle-channel').addEventListener('click', () => void toggleChannel());
  subscribeToWatchlist((next) => {
    channels = next;
    render();
  });
  subscribeToPreferences((preferences) => {
    currentPreferences = preferences;
    interfaceLanguage = preferences.interfaceLanguage;
    applyLanguage();
    applyTheme();
    render();
    void refreshQuota();
  });
  chrome.runtime.onMessage.addListener((message: unknown) => {
    if (typeof message === 'object' && message !== null &&
        (message as { type?: unknown }).type === BACKEND_QUOTA_UPDATED_MESSAGE &&
        'quota' in message) {
      quota = (message as { quota: QuotaInfo }).quota;
      quotaError = false;
      renderQuota();
    }
  });

  const [preferences, storedChannels, activeChannel] = await Promise.all([
    getPreferences(),
    getWatchlist(),
    getActiveChannel(),
  ]);
  currentPreferences = preferences;
  interfaceLanguage = preferences.interfaceLanguage;
  channels = storedChannels;
  currentChannel = activeChannel;
  applyLanguage();
  applyTheme();
  render();
  await refreshQuota();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void initPopup());
} else {
  void initPopup();
}
