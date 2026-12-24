# Edutube Tracker

## Overview
Extension named **Edutube - learn while you watch** aims to educate users while watching YouTube videos. Key features:
- Disable autoplay next if enabled.
- Listen to YouTube video playback.
- When video finishes, overlay player screen with several MCP questions (1 question per 3 minutes).
- Questions derived from video transcript.
- On download, also download a Docker image containing Llama lightweight LLM.
- Running extension runs Docker and connects to it.
- Transcript fed to LLM to generate questions.
- Installed and run on Asturia Brave profile `projects/asturia`.
- Tech stack: React, TypeScript, MUI, Zod, Vitest.

---

## Feature Breakdown & Tasks

### 1. Autoplay Disable
- [x] Detect autoplay next element on YouTube page.
- [x] Toggle `autoplay="false"` when autoplay is enabled.
- [x] Persist preference across sessions.

### 2. YouTube Playback Listener
- [x] Implement `YouTubeService` to capture `play`, `pause`, `seek`, `finished`, `ended`.
- [ ] Fetch video transcript via YouTube Data API (`youtube-transcript.mp4` placeholder).
- [x] Store transcript locally/cache.

### 3. Transcript Service
- [x] Build `TranscriptService` to retrieve transcript text for a given video ID/URL.
- [x] Handle rate limits, errors.

### 4. Overlay Component
- [x] Create `Overlay.tsx` that shows generated questions after video finish.
- [x] Timer: trigger overlay every 3 minutes (or after each finished event).
- [x] Display multiple questions (one per 3 min).

### 5. Question Generation via LLM
- [ ] Download Docker image with Llama lightweight LLM (e.g., `llama-lm/llama-2-7b-chat-hf` or similar).
- [ ] In extension runtime, start container, connect to it (e.g., via HTTP API).
- [ ] Feed transcript into LLM prompt → ask for questions.
- [ ] Return top N questions.

### 6. Docker Integration
- [ ] Add script to download image on install.
- [ ] At runtime, run `docker pull ` and `docker run -it ...`.
- [ ] Ensure connection to LLM inside container.

### 7. UI Components
- [x] Update `App.tsx` to navigate to YouTube tab.
- [x] Add `AutoplayDisable.tsx` to prevent autoplay.
- [x] Wire `Overlay.tsx` to appear after video ends.

### 8. Manifest Updates
- [x] Extend `manifest.json`:
  - [x] Add required permissions (`youtube`, `audio`, `storage`).
  - [x] Set `webPageUrl` for YouTube.
  - [x] Include `resources` for `youtube-transcript.mp4`.
  - [x] Enable service worker commit.
  - [x] Set `background.serviceWorkerCommit`.

### 9. Testing (Vitest)
- [x] Write unit/integration tests for services and components.
- [x] Configure `vitest.config.ts` with test paths.
- [x] Use Zod schemas for request/response validation.

### 10. Installation & Run on Asturia Brave Profile
- [ ] Provide instructions to install via `extension-dev` on Brave profile `projects/asturia`.
- [ ] Verify login/auth flow.

---

## Dependencies
- Node.js, npm/pnpm.
- `@mui/material` (MUI), `@types/react`, `typescript`.
- `youtube-transcript` (installed).
- `docker`, `docker-compose` (system-level, not npm packages).
- `zod` for validation.
- `vitest` for testing.

---

## Next Steps
1. Initialize git repo (already untracked). ✅
2. Create `package.json`, `vitest.config.ts`, `tsconfig.json`. ✅
3. Implement services first (`YouTubeService`, `TranscriptService`). ✅
4. Build overlay timer logic. ✅
5. Integrate Docker LLM. (pending)
6. Test end-to-end with a sample YouTube video. (pending)
7. Publish to extension.dev on Brave. (pending)

---

*Last updated: 2026-12-21*
