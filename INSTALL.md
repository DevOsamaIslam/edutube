# Edutube Installation & Setup

> **Experimental backend:** the Express API is TypeScript in `server/`. Run `npm install` and `npm run build` inside `server/`, configure `API_KEY` and `MONGODB_URI` in `server/.env`, then start `dist/server.js` with `server/ecosystem.config.js` using pm2. MongoDB stores user API keys, persistent-cookie identities, and the 10-quiz UTC daily quota. See `server/README.md` for the API and deployment commands.

## Prerequisites

- Node.js (v22+ for the TypeScript API)
- npm or pnpm
- Docker & Docker Compose (system-level, not npm packages)
- Brave browser with Asturia profile at `projects/asturia`

## 1. Install Dependencies

```bash
cd /home/tovia/Projects/edutube
npm install
```

## 2. Download Docker LLM Image

Download the Llama lightweight LLM Docker image:

```bash
npm run docker-download
```

This pulls `llama-lm/llama-2-7b-chat-hf` (or similar) from Docker Hub.

## 3. Build the Extension

Use the Extension.js production build (the root Vite command is not an extension entry point):

```bash
npx extension build --browser=chrome
```

## 4. Install on Asturia Brave Profile

The extension is installed via `extension-dev` on the Brave profile at `projects/asturia`.

### Step 4a: Authenticate with extension.dev

```bash
extension-dev login
```

Follow the device code flow to authenticate.

### Step 4b: Create or select the Asturia workspace

```bash
extension-project create --workspace asturia --project edutube
```

### Step 4c: Install on Brave profile

```bash
extension-dev start --browser brave --profile projects/asturia
```

This loads the unpacked extension into the Brave browser using the Asturia profile.

### Step 4d: Verify Installation

1. Open Brave with the Asturia profile
2. Navigate to `brave://extensions/`
3. Enable Developer Mode
4. Verify "Youtube Educator" appears in the list
5. Navigate to YouTube and play a video
6. The overlay should appear after the video finishes (questions every 3 minutes)

## 5. Run Tests

```bash
npm test
```

## 6. Development Mode

```bash
npm run dev
```

## Project Structure

```
edutube/
├── manifest.json          # Extension manifest (v3)
├── package.json           # npm dependencies & scripts
├── tsconfig.json          # TypeScript config
├── vitest.config.ts       # Vitest config
├── INSTALL.md             # This file
├── docs/tracker.md        # Feature tracker
├── src/
│   ├── App.tsx            # Extension popup UI
│   ├── index.ts           # Extension entry point
│   ├── components/
│   │   ├── AutoplayDisable.tsx   # Auto-disable YouTube autoplay
│   │   ├── AutoplayDisable.test.tsx
│   │   ├── Overlay.tsx           # Post-video question overlay
│   │   └── Overlay.test.tsx
│   ├── services/
│   │   ├── TranscriptService.ts  # YouTube transcript fetching
│   │   ├── TranscriptService.test.ts
│   │   ├── YouTubeService.ts     # Playback event listener
│   │   └── YouTubeService.test.ts
│   └── utils/             # Utility functions (empty)
└── node_modules/
```

## Tech Stack

- React 18 + TypeScript
- MUI (Material UI) v9
- Zod for schema validation
- Vitest for testing
- youtube-transcript for transcript fetching
- Docker + Llama LLM (for question generation)

## Notes

- Docker and Docker Compose are system dependencies — install them separately.
- The `docker` npm package was replaced with proper system tooling references.
- For production, the mock questions in Overlay.tsx should be replaced with
  actual LLM calls to the Docker container.
