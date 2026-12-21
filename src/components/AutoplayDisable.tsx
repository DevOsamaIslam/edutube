import React, { useEffect } from 'react';
import { z } from 'zod';

const AutoplayPrefSchema = z.object({
  autoplayDisabled: z.boolean().default(false),
});

// Matches the live YouTube player, see code-charity/youtube (ImprovedTube):
// the toggle lives inside .ytp-autonav-toggle-button (state in aria-checked),
// and the click bubbles up to the interactive button (.ytp-autonav-toggle).
const TOGGLE_SELECTOR = '.ytp-autonav-toggle-button';

export const AutoplayDisable: React.FC = () => {
  useEffect(() => {
    let lastRun = 0;

    const toggleAutoplay = () => {
      // Throttle: YouTube is a SPA and body mutations are frequent
      const now = Date.now();
      if (now - lastRun < 250) return;
      lastRun = now;

      const toggle = document.querySelector(TOGGLE_SELECTOR) as HTMLElement | null;
      if (!toggle) return;

      const isAutoplayOn = toggle.getAttribute('aria-checked') === 'true';
      if (!isAutoplayOn) return;

      // Click the interactive button (the toggle div is inside it and the
      // click bubbles up to it). Falls back to the toggle div itself.
      const button = toggle.closest('button') ?? toggle;
      button.click();
      try {
        const prefs = AutoplayPrefSchema.parse({ autoplayDisabled: true });
        localStorage.setItem('edutube_autoplay_pref', JSON.stringify(prefs));
      } catch (e) {
        console.error('Failed to persist autoplay preference:', e);
      }
    };

    // Give YouTube a chance to render the player, then apply
    const timer = setTimeout(toggleAutoplay, 1500);

    // Re-apply on SPA navigation (YouTube re-renders the player on routes)
    const observer = new MutationObserver(toggleAutoplay);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  // Restore persisted preference
  useEffect(() => {
    try {
      const stored = localStorage.getItem('edutube_autoplay_pref');
      if (stored) {
        const prefs = AutoplayPrefSchema.parse(JSON.parse(stored));
        if (prefs.autoplayDisabled) {
          console.log('Autoplay preference restored: disabled');
        }
      }
    } catch (e) {
      console.error('Failed to restore autoplay preference:', e);
    }
  }, []);

  return null;
};
export default AutoplayDisable;
