# Battle Arena: Friends Forever — Deployment & Setup Guide

## Live HTTPS Playing (Android & iPhone)

This project runs as a full-stack **Node.js + Express + WebSocket (`ws`)** server with a **Three.js** 3D frontend on port `3000`. AI Studio automatically hosts the app behind HTTPS with a valid SSL certificate (`wss://` WebSocket upgrade supported on the same origin).

### How Two Friends Play Over the Internet
1. Open the app's **HTTPS URL** on **Player 1's Android phone** (Chrome) or **iPhone** (Safari).
2. Tap **CREATE ROOM**, pick a mode (1v1 Deathmatch, First to 10 Kills, or 5-Minute Battle), optionally set a private room PIN, and tap **Create Room & Get Code**.
3. Tap **Share Invite on WhatsApp** to send the direct invite link (`https://your-host/?room=CODE`) and 6-character room code.
4. **Player 2** opens the link on their iPhone or Android phone (or taps **JOIN ROOM** and types the 6-character code).
5. Both players enter the same 3D abandoned city arena with a 3-2-1 countdown — real-time server-authoritative multiplayer!

---

## Project Architecture

- `src/shared/types.ts` — Shared WebSocket protocol & state types
- `src/shared/weapons.ts` — Balanced 8-weapon arsenal & capped upgrade math (used identically by client & server)
- `src/shared/arena.ts` — Single-source-of-truth arena geometry, ramps, collision resolution, and raycast hit detection
- `server.ts` — Express server + Vite dev middleware + secure session cookies + REST APIs for profile, shop, upgrades, daily login, and missions
- `server/gameServer.ts` — Authoritative 20Hz WebSocket multiplayer server (private 6-char rooms, PIN verification with `scrypt`, matchmaking queue, speed/bounds checks, server-side raycast hits, headshots, spawn protection, 25s reconnect grace window)
- `server/store.ts` — Atomic persistent JSON storage (`data/players.json`) with SHA-256 hashed session tokens
- `src/game/` — Procedural PBR textures, composite 3D weapon models, abandoned modern city builder, operator avatars, Web Audio SFX/music synthesizer, and Three.js FPS engine with Auto-Shoot
- `src/components/` — Start screen, Waiting Lobby (WhatsApp share), 3D rotating Weapon Shop, Mobile FPS HUD & touch controls, Match End, Settings, Daily Rewards, and How to Play

---

## Self-Hosting / Production HTTPS Deployment

### Option A: Cloud Run / Any Node.js Host (Recommended for WebSocket Game Server)
1. Install dependencies:
   ```bash
   npm install
   ```
2. Build the Vite frontend:
   ```bash
   npm run build
   ```
3. Run the production server (requires Node.js 22+ or `npx tsx server.ts`):
   ```bash
   NODE_ENV=production PORT=3000 npx tsx server.ts
   ```
4. Place behind HTTPS (Cloud Run provides TLS/SSL and `wss://` WebSockets automatically).

### Option B: Pairing with Firebase Hosting (Optional)
If you want a custom `*.web.app` domain via Firebase Hosting while running the authoritative WebSocket server on Cloud Run:
1. Deploy the Express + WebSocket server to **Google Cloud Run** (`gcloud run deploy`).
2. Initialize Firebase Hosting (`firebase init hosting`) in a wrapper directory and configure `firebase.json` to rewrite all traffic (`**`) to your Cloud Run service.
3. Keep `data/players.json` backed by a persistent volume or switch `server/store.ts` to Firestore if scaling beyond a single instance.
   - Note: Never commit service account keys or private credentials to frontend code. Store secrets strictly in server-side environment variables.
