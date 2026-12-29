import type {
  ClientToServerMessage,
  PlayerProfile,
  ServerToClientMessage,
  UpgradeStatKey,
  WeaponId,
} from '../shared/types.ts';

type MsgListener = (msg: ServerToClientMessage) => void;
type StatusListener = (connected: boolean) => void;

const API_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'BattleArena',
};

export async function apiGetProfile(): Promise<{
  profile: PlayerProfile;
  wsTicket: string;
  onlinePlayers: number;
}> {
  const res = await fetch('/api/profile', {
    credentials: 'include',
    headers: { 'X-Requested-With': 'BattleArena' },
  });
  if (!res.ok) throw new Error('Unable to load player profile');
  return res.json();
}

export async function apiUpdateName(name: string): Promise<PlayerProfile> {
  const res = await fetch('/api/profile/name', {
    method: 'POST',
    credentials: 'include',
    headers: API_HEADERS,
    body: JSON.stringify({ name }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not update name');
  return data.profile;
}

export async function apiClaimDaily(): Promise<{ profile: PlayerProfile; reward: number }> {
  const res = await fetch('/api/rewards/daily', {
    method: 'POST',
    credentials: 'include',
    headers: API_HEADERS,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not claim daily reward');
  return data;
}

export async function apiClaimMission(
  missionId: string,
): Promise<{ profile: PlayerProfile; reward: number }> {
  const res = await fetch('/api/rewards/mission', {
    method: 'POST',
    credentials: 'include',
    headers: API_HEADERS,
    body: JSON.stringify({ missionId }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not claim mission reward');
  return data;
}

export async function apiBuyWeapon(weaponId: WeaponId): Promise<PlayerProfile> {
  const res = await fetch('/api/shop/buy', {
    method: 'POST',
    credentials: 'include',
    headers: API_HEADERS,
    body: JSON.stringify({ weaponId }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Purchase failed');
  return data.profile;
}

export async function apiEquipWeapon(weaponId: WeaponId): Promise<PlayerProfile> {
  const res = await fetch('/api/shop/equip', {
    method: 'POST',
    credentials: 'include',
    headers: API_HEADERS,
    body: JSON.stringify({ weaponId }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Equip failed');
  return data.profile;
}

export async function apiUpgradeWeapon(
  weaponId: WeaponId,
  stat: UpgradeStatKey,
): Promise<PlayerProfile> {
  const res = await fetch('/api/shop/upgrade', {
    method: 'POST',
    credentials: 'include',
    headers: API_HEADERS,
    body: JSON.stringify({ weaponId, stat }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Upgrade failed');
  return data.profile;
}

export async function apiInspectRoom(code: string): Promise<{
  exists: boolean;
  code?: string;
  mode?: string;
  isPrivate?: boolean;
  hasPin?: boolean;
  playerCount?: number;
  status?: string;
}> {
  const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`, {
    credentials: 'include',
  });
  return res.json();
}

export class GameSocket {
  private ws: WebSocket | null = null;
  private listeners = new Set<MsgListener>();
  private statusListeners = new Set<StatusListener>();
  private ticket: string | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private disposed = false;
  public connected = false;

  public connect(ticket?: string): void {
    if (ticket) this.ticket = ticket;
    if (this.disposed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      this.statusListeners.forEach((fn) => fn(true));
      if (this.ticket) {
        this.send({ type: 'auth', ticket: this.ticket });
        this.ticket = null;
      } else {
        // Attempt cookie auth or refresh ticket
        this.send({ type: 'auth' });
      }
      this.startPingLoop();
    };

    ws.onmessage = (evt) => {
      let msg: ServerToClientMessage;
      try {
        msg = JSON.parse(String(evt.data)) as ServerToClientMessage;
      } catch {
        return;
      }
      this.listeners.forEach((fn) => fn(msg));
    };

    ws.onclose = () => {
      this.connected = false;
      this.stopPingLoop();
      this.statusListeners.forEach((fn) => fn(false));
      if (!this.disposed) {
        this.scheduleReconnect();
      }
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(async () => {
      this.reconnectTimer = null;
      if (this.disposed) return;
      try {
        const fresh = await apiGetProfile();
        this.ticket = fresh.wsTicket;
      } catch {
        // Retry with cookie on next attempt
      }
      this.connect();
    }, 1800);
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping', ts: Date.now() });
    }, 2500);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public send(msg: ClientToServerMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(msg));
      } catch {
        // ignore transient errors
      }
    }
  }

  public onMessage(fn: MsgListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  public onStatus(fn: StatusListener): () => void {
    this.statusListeners.add(fn);
    fn(this.connected);
    return () => this.statusListeners.delete(fn);
  }

  public dispose(): void {
    this.disposed = true;
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
