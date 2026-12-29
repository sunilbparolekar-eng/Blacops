import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { GameServer } from './server/gameServer.ts';
import {
  buyWeapon,
  claimDailyLogin,
  claimMissionReward,
  createPlayer,
  equipWeapon,
  getPlayerByToken,
  issueWsTicket,
  loadStore,
  toPublicProfile,
  updatePlayerName,
  upgradeWeapon,
} from './server/store.ts';

const PORT = Number(process.env.PORT) || 3000;
const SESSION_COOKIE = 'ba_session';

loadStore();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = decodeURIComponent(part.slice(idx + 1).trim());
    result[k] = v;
  }
  return result;
}

function getRequestToken(req: express.Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  return cookies[SESSION_COOKIE] ?? null;
}

function setSessionCookie(res: express.Response, token: string): void {
  const encoded = encodeURIComponent(token);
  const parts = [
    `${SESSION_COOKIE}=${encoded}`,
    'Path=/',
    'Max-Age=31536000',
    'HttpOnly',
    'SameSite=None',
    'Secure',
    'Partitioned',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

function isSameOrigin(req: express.Request): boolean {
  if (req.headers['x-requested-with'] === 'BattleArena') return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const host = forwardedHost || String(req.headers.host || '').trim();
    return Boolean(host) && originHost === host;
  } catch {
    return false;
  }
}

function requireSameOrigin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  if (!isSameOrigin(req)) {
    res.status(403).json({ error: 'Cross-origin request blocked' });
    return;
  }
  next();
}

const server = http.createServer(app);
const gameServer = new GameServer(server);

// --- PUBLIC HEALTH & ROOM PREVIEW ---
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, onlinePlayers: gameServer.getOnlineCount() });
});

app.get('/api/rooms/:code', (req, res) => {
  const code = String(req.params.code || '').toUpperCase().trim();
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    res.status(400).json({ exists: false, error: 'Invalid room code format' });
    return;
  }
  res.json(gameServer.getRoomSummary(code));
});

// --- PLAYER PROFILE & SESSION ---
app.get('/api/profile', (req, res) => {
  const existing = getPlayerByToken(getRequestToken(req));
  if (existing) {
    res.json({
      profile: toPublicProfile(existing),
      wsTicket: issueWsTicket(existing.playerId),
      onlinePlayers: gameServer.getOnlineCount(),
    });
    return;
  }
  const created = createPlayer();
  setSessionCookie(res, created.token);
  res.json({
    profile: toPublicProfile(created.record),
    wsTicket: issueWsTicket(created.record.playerId),
    onlinePlayers: gameServer.getOnlineCount(),
  });
});

app.post('/api/profile/name', requireSameOrigin, (req, res) => {
  const rec = getPlayerByToken(getRequestToken(req));
  if (!rec) {
    res.status(401).json({ error: 'Session required' });
    return;
  }
  const updated = updatePlayerName(rec.playerId, req.body?.name);
  if (!updated) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }
  res.json({ profile: updated });
});

// --- DAILY LOGIN & MISSIONS ---
app.post('/api/rewards/daily', requireSameOrigin, (req, res) => {
  const rec = getPlayerByToken(getRequestToken(req));
  if (!rec) {
    res.status(401).json({ error: 'Session required' });
    return;
  }
  const out = claimDailyLogin(rec.playerId);
  if (!out.ok) {
    res.status(400).json({ error: out.error });
    return;
  }
  res.json({ profile: out.profile, reward: out.reward });
});

app.post('/api/rewards/mission', requireSameOrigin, (req, res) => {
  const rec = getPlayerByToken(getRequestToken(req));
  if (!rec) {
    res.status(401).json({ error: 'Session required' });
    return;
  }
  const missionId = String(req.body?.missionId || '');
  const out = claimMissionReward(rec.playerId, missionId);
  if (!out.ok) {
    res.status(400).json({ error: out.error });
    return;
  }
  res.json({ profile: out.profile, reward: out.reward });
});

// --- SERVER-VALIDATED WEAPON SHOP & UPGRADES ---
app.post('/api/shop/buy', requireSameOrigin, (req, res) => {
  const rec = getPlayerByToken(getRequestToken(req));
  if (!rec) {
    res.status(401).json({ error: 'Session required' });
    return;
  }
  const out = buyWeapon(rec.playerId, String(req.body?.weaponId || ''));
  if (!out.ok) {
    res.status(400).json({ error: out.error });
    return;
  }
  res.json({ profile: out.profile });
});

app.post('/api/shop/equip', requireSameOrigin, (req, res) => {
  const rec = getPlayerByToken(getRequestToken(req));
  if (!rec) {
    res.status(401).json({ error: 'Session required' });
    return;
  }
  const out = equipWeapon(rec.playerId, String(req.body?.weaponId || ''));
  if (!out.ok) {
    res.status(400).json({ error: out.error });
    return;
  }
  res.json({ profile: out.profile });
});

app.post('/api/shop/upgrade', requireSameOrigin, (req, res) => {
  const rec = getPlayerByToken(getRequestToken(req));
  if (!rec) {
    res.status(401).json({ error: 'Session required' });
    return;
  }
  const out = upgradeWeapon(
    rec.playerId,
    String(req.body?.weaponId || ''),
    String(req.body?.stat || ''),
  );
  if (!out.ok) {
    res.status(400).json({ error: out.error });
    return;
  }
  res.json({ profile: out.profile });
});

// --- VITE DEV MIDDLEWARE OR STATIC PROD SERVING ---
async function start(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Battle Arena] Server listening on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('[Battle Arena] Startup failed:', err);
  process.exit(1);
});
