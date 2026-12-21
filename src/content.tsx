import React from 'react';
import { createRoot } from 'react-dom/client';
import AutoplayDisable from './components/AutoplayDisable';
import Overlay from './components/Overlay';
import { youtubeService } from './services/YouTubeService';

function EdutubeApp() {
  return (
    <>
      <AutoplayDisable />
      <Overlay />
    </>
  );
}

function getCurrentVideoId(): string | null {
  try {
    const match = window.location.pathname.match(/^\/watch\?v=([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];
    const watch = new URLSearchParams(window.location.search).get('v');
    return watch;
  } catch {
    return null;
  }
}

function syncVideoId() {
  youtubeService.setVideoId(getCurrentVideoId());
}

function mount() {
  if (document.getElementById('edutube-root')) return;

  youtubeService.startListening();
  syncVideoId();

  // YouTube is a SPA — re-read the video ID as the route changes
  const observer = new MutationObserver(syncVideoId);
  observer.observe(document.body, { childList: true, subtree: true });

  const container = document.createElement('div');
  container.id = 'edutube-root';
  document.body.appendChild(container);
  createRoot(container).render(<EdutubeApp />);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount);
} else {
  mount();
}
