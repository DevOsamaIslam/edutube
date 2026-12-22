import { openAiInterface } from './ai-launcher';

function initPopup() {
  const btn = document.getElementById('open-ai');
  if (!btn) return;
  btn.addEventListener('click', () => {
    void openAiInterface();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPopup);
} else {
  initPopup();
}
