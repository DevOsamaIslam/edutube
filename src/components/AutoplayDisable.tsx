import React, { useEffect } from 'react';
import { z } from 'zod';

const AutoplayPrefSchema = z.object({
  autoplayDisabled: z.boolean().default(false),
});

export const AutoplayDisable: React.FC = () => {
  useEffect(() => {
    const toggleAutoplay = () => {
      const autoplayButton = document.querySelector('button[aria-label*="Autoplay"]') as HTMLButtonElement | null;
      if (!autoplayButton) return;

      const isAutoplayOn = autoplayButton.getAttribute('aria-pressed') === 'true';
      if (isAutoplayOn) {
        autoplayButton.click();
        // Persist preference
        try {
          const prefs = AutoplayPrefSchema.parse({ autoplayDisabled: true });
          localStorage.setItem('edutube_autoplay_pref', JSON.stringify(prefs));
        } catch (e) {
          console.error('Failed to persist autoplay preference:', e);
        }
      }
    };

    // Run once after a short delay to let YouTube render
    const timer = setTimeout(toggleAutoplay, 2000);

    // Also watch for DOM changes (YouTube is a SPA)
    const observer = new MutationObserver(() => {
      toggleAutoplay();
    });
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
