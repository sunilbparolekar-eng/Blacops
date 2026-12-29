import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Coins,
  Crosshair,
  Gift,
  HelpCircle,
  KeyRound,
  Loader2,
  Play,
  Plus,
  Settings,
  ShoppingBag,
  Target,
  UserCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  ClientSettings,
  GameMode,
  MatchRewardSummary,
  PlayerProfile,
  RoomSnapshot,
  ServerToClientMessage,
  UpgradeStatKey,
  WeaponId,
} from './shared/types.ts';
import { soundEngine } from './game/audio.ts';
import { FpsEngine } from './game/engine.ts';
import {
  apiBuyWeapon,
  apiClaimDaily,
  apiClaimMission,
  apiEquipWeapon,
  apiGetProfile,
  apiUpdateName,
  apiUpgradeWeapon,
  GameSocket,
} from './game/network.ts';
import { GameHUD } from './components/GameHUD.tsx';
import { CreateRoomModal, JoinRoomModal, WaitingLobby } from './components/LobbyModal.tsx';
import { HowToPlayModal, MatchEndModal, RewardsModal, SettingsModal } from './components/Modals.tsx';
import { WeaponShop } from './components/WeaponShop.tsx';

const DEFAULT_SETTINGS: ClientSettings = {
  mouseSensitivity: 1.0,
  touchSensitivity: 1.0,
  autoShoot: true,
  mobileControls: 'auto',
  sfxVolume: 0.75,
  musicVolume: 0.25,
  graphicsQuality: 'high',
  invertY: false,
};

const SETTINGS_KEY = 'ba_ff_settings_v1';

function loadSettings(): ClientSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return {
      ...DEFAULT_SETTINGS,
      ...(JSON.parse(raw) as Partial<ClientSettings>),
      autoShoot: true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface KillBanner {
  id: number;
  killerName: string;
  victimName: string;
  weaponId: WeaponId;
  headshot: boolean;
}

type ActiveModal =
  | 'none'
  | 'create'
  | 'join'
  | 'shop'
  | 'settings'
  | 'help'
  | 'rewards';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<FpsEngine | null>(null);
  const socketRef = useRef<GameSocket | null>(null);

  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [pingMs, setPingMs] = useState(0);
  const [onlineCount, setOnlineCount] = useState(1);

  const [settings, setSettings] = useState<ClientSettings>(loadSettings);
  const [modal, setModal] = useState<ActiveModal>('none');
  const [joinInitialCode, setJoinInitialCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinPinRequired, setJoinPinRequired] = useState(false);

  const [searchingQueue, setSearchingQueue] = useState(false);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [myPlayerId, setMyPlayerId] = useState<string | null>(null);
  const [matchReward, setMatchReward] = useState<MatchRewardSummary | null>(null);

  const [pointerLocked, setPointerLocked] = useState(false);
  const [hudDynamic, setHudDynamic] = useState({
    autoTargetLocked: false,
    crouching: false,
    sprinting: false,
    ads: false,
    spreadPx: 12,
  });
  const [hitmarker, setHitmarker] = useState({ active: false, headshot: false });
  const [damageFlash, setDamageFlash] = useState(0);
  const [killBanners, setKillBanners] = useState<KillBanner[]>([]);
  const [disconnectedNotice, setDisconnectedNotice] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const myPlayerIdRef = useRef<string | null>(null);
  const modalRef = useRef<ActiveModal>('none');
  const prevCountdownRef = useRef<number>(0);

  useEffect(() => {
    modalRef.current = modal;
  }, [modal]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Persist user preferences only (never auth tokens); Auto-Shoot stays always ON
  const updateSettings = useCallback((next: ClientSettings) => {
    const enforced: ClientSettings = { ...next, autoShoot: true };
    setSettings(enforced);
    engineRef.current?.updateSettings(enforced);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(enforced));
    } catch {
      // ignore
    }
  }, []);

  // Fade red damage flash smoothly
  useEffect(() => {
    if (damageFlash <= 0) return;
    const t = window.setInterval(() => {
      setDamageFlash((v) => (v <= 0.04 ? 0 : v * 0.8));
    }, 45);
    return () => clearInterval(t);
  }, [damageFlash > 0]);

  // Initialize Three.js engine once in isolated container
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;
    const engine = new FpsEngine(mount, settings, {
      onSendState: (st) => socketRef.current?.send({ type: 'state', ...st }),
      onShoot: (payload) => socketRef.current?.send({ type: 'shoot', ...payload }),
      onReload: () => {
        soundEngine.playReload();
        socketRef.current?.send({ type: 'reload' });
      },
      onSwitchWeapon: (weaponId) => {
        soundEngine.playUiClick();
        socketRef.current?.send({ type: 'switch_weapon', weaponId });
      },
      onPointerLockChange: (locked) => setPointerLocked(locked),
      onHudTick: (info) => setHudDynamic(info),
    });
    engineRef.current = engine;
    soundEngine.setVolumes(settings.sfxVolume, settings.musicVolume);
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync unlocked weapons & upgrades into engine whenever profile changes
  useEffect(() => {
    if (!profile) return;
    engineRef.current?.setProfileWeapons(profile.unlockedWeapons, profile.upgrades);
  }, [profile]);

  // Load server profile, connect WebSocket, and detect ?room=CODE invite URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room');
    if (inviteCode && /^[a-zA-Z0-9]{6}$/.test(inviteCode)) {
      setJoinInitialCode(inviteCode.toUpperCase());
      setModal('join');
    }

    const sock = new GameSocket();
    socketRef.current = sock;

    const offStatus = sock.onStatus((c) => setWsConnected(c));
    const offMsg = sock.onMessage((msg: ServerToClientMessage) => {
      switch (msg.type) {
        case 'authed':
          setMyPlayerId(msg.playerId);
          myPlayerIdRef.current = msg.playerId;
          break;
        case 'pong':
          setPingMs(msg.pingMs);
          break;
        case 'queue_status':
          setSearchingQueue(msg.searching);
          break;
        case 'room_joined':
          setRoom(msg.room);
          setMyPlayerId(msg.yourPlayerId);
          myPlayerIdRef.current = msg.yourPlayerId;
          setMatchReward(null);
          setSearchingQueue(false);
          setJoinError(null);
          setJoinPinRequired(false);
          setModal('none');
          setDisconnectedNotice(null);
          engineRef.current?.enterMatch(msg.yourPlayerId, msg.room);
          soundEngine.startMusic();
          break;
        case 'room_update':
          setRoom(msg.room);
          engineRef.current?.applyRoomSnapshot(msg.room);
          if (msg.room.status === 'countdown' && msg.room.countdown !== prevCountdownRef.current) {
            prevCountdownRef.current = msg.room.countdown;
            soundEngine.playCountdownBeep(msg.room.countdown === 0);
          }
          break;
        case 'room_left':
          setRoom(null);
          setMatchReward(null);
          setDisconnectedNotice(null);
          engineRef.current?.exitMatch();
          soundEngine.stopMusic();
          break;
        case 'position_correction':
          engineRef.current?.applyPositionCorrection(msg.x, msg.y, msg.z);
          break;
        case 'shot_event': {
          engineRef.current?.spawnShotEffects(msg.shooterId, msg.weaponId, msg.origin, msg.impacts);
          if (msg.shooterId === myPlayerIdRef.current) {
            const hit = msg.impacts.find((i) => i.hitType === 'player' || i.hitType === 'target');
            if (hit) {
              soundEngine.playHitmarker(Boolean(hit.headshot));
              setHitmarker({ active: true, headshot: Boolean(hit.headshot) });
              window.setTimeout(() => setHitmarker({ active: false, headshot: false }), 150);
            }
          }
          break;
        }
        case 'damage_event':
          if (msg.victimId === myPlayerIdRef.current) {
            soundEngine.playDamageTaken();
            setDamageFlash(0.65);
            engineRef.current?.applyDamageFeedback();
          }
          break;
        case 'kill_event': {
          const id = Date.now() + Math.random();
          setKillBanners((prev) => [
            ...prev.slice(-3),
            {
              id,
              killerName: msg.killerName,
              victimName: msg.victimName,
              weaponId: msg.weaponId,
              headshot: msg.headshot,
            },
          ]);
          window.setTimeout(() => {
            setKillBanners((prev) => prev.filter((b) => b.id !== id));
          }, 3600);
          if (msg.killerId === myPlayerIdRef.current) {
            soundEngine.playElimination();
          }
          // Spawn burst explosion at victim position
          setRoom((curr) => {
            const victim = curr?.players.find((p) => p.playerId === msg.victimId);
            if (victim) engineRef.current?.spawnEliminationBurst(victim.x, victim.y, victim.z);
            return curr;
          });
          break;
        }
        case 'match_end':
          setRoom(msg.room);
          setMatchReward(msg.reward);
          engineRef.current?.releaseLock();
          if (msg.reward.won) soundEngine.playVictory();
          else if (!msg.reward.isDraw) soundEngine.playDefeat();
          // Refresh persistent server profile (coins, stats, daily missions)
          void apiGetProfile()
            .then((data) => setProfile(data.profile))
            .catch(() => {});
          break;
        case 'player_connection':
          if (!msg.connected) {
            setDisconnectedNotice(`${msg.name} lost connection — waiting for reconnect...`);
          } else {
            setDisconnectedNotice(null);
            showToast(`${msg.name} reconnected`);
          }
          break;
        case 'error':
          if (msg.code === 'PIN_REQUIRED') {
            setJoinPinRequired(true);
            setJoinError(msg.message);
            setModal('join');
          } else if (modal === 'join') {
            setJoinError(msg.message);
          } else {
            showToast(msg.message);
          }
          break;
      }
    });

    apiGetProfile()
      .then((data) => {
        setProfile(data.profile);
        setNameInput(data.profile.name);
        setMyPlayerId(data.profile.playerId);
        myPlayerIdRef.current = data.profile.playerId;
        setOnlineCount(data.onlinePlayers);
        sock.connect(data.wsTicket);
      })
      .catch(() => {
        showToast('Could not connect to game server. Retrying...');
        sock.connect();
      });

    return () => {
      offStatus();
      offMsg();
      sock.dispose();
      soundEngine.stopMusic();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveName = async () => {
    soundEngine.unlock();
    const cleaned = nameInput.trim();
    if (cleaned.length < 2) return;
    try {
      const updated = await apiUpdateName(cleaned);
      setProfile(updated);
      setEditingName(false);
      showToast('Player name saved');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update name');
    }
  };

  const handleCreateRoom = (mode: GameMode, isPrivate: boolean, pin: string) => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    socketRef.current?.send({ type: 'create_room', mode, isPrivate, pin });
  };

  const handleJoinRoom = (code: string, pin: string) => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    setJoinError(null);
    socketRef.current?.send({ type: 'join_room', code, pin });
  };

  const handlePlayOnline = () => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    if (searchingQueue) {
      socketRef.current?.send({ type: 'cancel_queue' });
      return;
    }
    socketRef.current?.send({ type: 'queue_online', mode: 'duel_1v1' });
  };

  const handlePractice = () => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    socketRef.current?.send({ type: 'create_room', mode: 'practice', isPrivate: true });
  };

  const handleLeaveMatch = () => {
    soundEngine.playUiClick();
    socketRef.current?.send({ type: 'leave_room' });
    setRoom(null);
    setMatchReward(null);
    engineRef.current?.exitMatch();
    soundEngine.stopMusic();
  };

  const handleBuyWeapon = async (weaponId: WeaponId) => {
    try {
      const updated = await apiBuyWeapon(weaponId);
      setProfile(updated);
      showToast('Weapon unlocked & saved!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Purchase failed');
    }
  };

  const handleEquipWeapon = async (weaponId: WeaponId) => {
    try {
      const updated = await apiEquipWeapon(weaponId);
      setProfile(updated);
      showToast('Weapon equipped');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Equip failed');
    }
  };

  const handleUpgradeWeapon = async (weaponId: WeaponId, stat: UpgradeStatKey) => {
    try {
      const updated = await apiUpgradeWeapon(weaponId, stat);
      setProfile(updated);
      showToast('Upgrade installed!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upgrade failed');
    }
  };

  const handleClaimDaily = async () => {
    try {
      const res = await apiClaimDaily();
      setProfile(res.profile);
      showToast(`Claimed +${res.reward} daily login coins!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not claim bonus');
    }
  };

  const handleClaimMission = async (missionId: string) => {
    try {
      const res = await apiClaimMission(missionId);
      setProfile(res.profile);
      showToast(`Mission reward: +${res.reward} coins!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not claim reward');
    }
  };

  const claimableRewards =
    (profile?.dailyLogin.canClaim ? 1 : 0) +
    (profile?.missions.filter((m) => !m.claimed && m.progress >= m.target).length ?? 0);

  const inWaitingLobby = room && room.status === 'waiting';
  const inGameCanvas = room && (room.status === 'countdown' || room.status === 'playing' || room.status === 'finished');

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-950 text-slate-100">
      {/* Isolated WebGL 3D Canvas Container */}
      <div ref={canvasMountRef} className="fixed inset-0 z-0" />

      {/* START SCREEN (when not in a room) */}
      {!room && modal !== 'shop' && (
        <div className="fixed inset-0 z-10 flex flex-col justify-between pointer-events-none bg-gradient-to-t from-slate-950/88 via-slate-950/32 to-slate-950/72">
          {/* Top Bar */}
          <div className="safe-top px-4 sm:px-6 flex items-center justify-between gap-3 pointer-events-auto">
            {/* Callsign / Profile */}
            <div className="flex items-center gap-2 bg-slate-950/82 border border-slate-700/80 rounded-xl px-3 py-2">
              {editingName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSaveName();
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    maxLength={18}
                    autoFocus
                    className="w-28 sm:w-36 bg-slate-900 border border-amber-400 rounded px-2 py-0.5 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 text-xs font-bold cursor-pointer"
                  >
                    Save
                  </button>
                </form>
              ) : (
                <button
                  onClick={() => {
                    setNameInput(profile?.name ?? '');
                    setEditingName(true);
                  }}
                  className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-white hover:text-amber-300 cursor-pointer"
                >
                  <UserCheck className="w-4 h-4 text-amber-400" />
                  <span className="truncate max-w-[110px] sm:max-w-[160px]">
                    {profile?.name ?? 'Loading...'}
                  </span>
                </button>
              )}
            </div>

            {/* Coins, Rewards, Connection */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  soundEngine.unlock();
                  setModal('rewards');
                }}
                className="relative px-3 py-2 rounded-xl bg-slate-950/82 hover:bg-slate-900 border border-slate-700/80 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Gift className="w-4 h-4 text-amber-400" />
                <span className="hidden sm:inline">Daily</span>
                {claimableRewards > 0 && (
                  <span className="font-mono-tabular text-[11px] font-bold text-amber-300">
                    ({claimableRewards})
                  </span>
                )}
              </button>

              <button
                onClick={() => {
                  soundEngine.unlock();
                  setModal('shop');
                }}
                className="px-3 py-2 rounded-xl bg-slate-950/82 border border-amber-500/45 text-amber-300 font-mono-tabular text-xs sm:text-sm font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Coins className="w-4 h-4" />
                {(profile?.coins ?? 0).toLocaleString()}
              </button>

              <div className="hidden md:flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-950/82 border border-slate-700/80 text-xs text-slate-300 font-mono-tabular">
                {wsConnected ? (
                  <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5 text-rose-400" />
                )}
                <span>{wsConnected ? `${onlineCount} online` : 'Connecting'}</span>
              </div>
            </div>
          </div>

          {/* Center Hero Title & Action Menu */}
          <div className="px-4 sm:px-6 pb-8 safe-bottom flex flex-col items-center text-center pointer-events-auto">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-amber-400 mb-2">
              <Crosshair className="w-4 h-4" />
              <span>Real-Time 3D Multiplayer FPS · Android &amp; iPhone</span>
            </div>

            <h1 className="font-display text-4xl sm:text-6xl font-extrabold tracking-tight text-white leading-none drop-shadow-[0_6px_22px_rgba(0,0,0,0.85)]">
              BATTLE ARENA
            </h1>
            <div className="font-display text-lg sm:text-2xl font-bold tracking-[0.26em] text-amber-400 mt-1 mb-7 drop-shadow-[0_4px_12px_rgba(0,0,0,0.8)]">
              FRIENDS FOREVER
            </div>

            {/* Primary Actions */}
            <div className="w-full max-w-md flex flex-col gap-2.5">
              <button
                onClick={handlePlayOnline}
                disabled={!wsConnected}
                className="w-full py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-display text-lg font-extrabold tracking-wide flex items-center justify-center gap-2.5 shadow-lg cursor-pointer transition-colors"
              >
                {searchingQueue ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    Searching Opponent... (Cancel)
                  </>
                ) : (
                  <>
                    <Play className="w-5 h-5 fill-current" />
                    PLAY ONLINE
                  </>
                )}
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playUiClick();
                    setModal('create');
                  }}
                  disabled={!wsConnected}
                  className="py-3 rounded-xl bg-slate-950/88 hover:bg-slate-900 border border-slate-600 text-white font-display font-bold text-sm tracking-wide flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-4 h-4 text-amber-400" />
                  CREATE ROOM
                </button>
                <button
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playUiClick();
                    setJoinError(null);
                    setJoinPinRequired(false);
                    setModal('join');
                  }}
                  disabled={!wsConnected}
                  className="py-3 rounded-xl bg-slate-950/88 hover:bg-slate-900 border border-slate-600 text-white font-display font-bold text-sm tracking-wide flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  JOIN ROOM
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                <button
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playUiClick();
                    setModal('shop');
                  }}
                  className="py-2.5 px-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-amber-500/45 text-amber-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  SHOP
                </button>
                <button
                  onClick={handlePractice}
                  disabled={!wsConnected}
                  className="py-2.5 px-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Target className="w-3.5 h-3.5 text-sky-400" />
                  PRACTICE
                </button>
                <button
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playUiClick();
                    setModal('settings');
                  }}
                  className="py-2.5 px-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Settings className="w-3.5 h-3.5 text-slate-400" />
                  SETTINGS
                </button>
                <button
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playUiClick();
                    setModal('help');
                  }}
                  className="py-2.5 px-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
                  HOW TO PLAY
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WAITING LOBBY (6-char room code & WhatsApp share) */}
      {inWaitingLobby && myPlayerId && (
        <WaitingLobby room={room} myPlayerId={myPlayerId} onLeave={handleLeaveMatch} />
      )}

      {/* ACTIVE 3D FPS HUD */}
      {inGameCanvas && myPlayerId && (
        <GameHUD
          room={room}
          myPlayerId={myPlayerId}
          settings={settings}
          wsConnected={wsConnected}
          pingMs={pingMs}
          pointerLocked={pointerLocked}
          hudDynamic={hudDynamic}
          hitmarker={hitmarker}
          damageFlash={damageFlash}
          killBanners={killBanners}
          disconnectedNotice={disconnectedNotice}
          onLeaveMatch={handleLeaveMatch}
          onRequestLock={() => engineRef.current?.requestLock()}
          onTouchMove={(nx, ny) => engineRef.current?.setTouchMove(nx, ny)}
          onTouchLook={(dx, dy) => engineRef.current?.applyTouchLook(dx, dy)}
          onTouchFire={(held) => engineRef.current?.setTouchFire(held)}
          onJump={() => engineRef.current?.triggerJump()}
          onToggleCrouch={() => engineRef.current?.toggleCrouch()}
          onToggleAds={() => engineRef.current?.toggleAds()}
          onReload={() => {
            soundEngine.playReload();
            socketRef.current?.send({ type: 'reload' });
          }}
          onCycleWeapon={() => engineRef.current?.cycleWeapon()}
        />
      )}

      {/* MATCH END OVERLAY */}
      {room?.status === 'finished' && myPlayerId && matchReward && (
        <MatchEndModal
          room={room}
          myPlayerId={myPlayerId}
          reward={matchReward}
          onRematch={() => socketRef.current?.send({ type: 'start_rematch' })}
          onOpenShop={() => {
            handleLeaveMatch();
            setModal('shop');
          }}
          onHome={handleLeaveMatch}
        />
      )}

      {/* MODALS */}
      {modal === 'create' && (
        <CreateRoomModal onCreate={handleCreateRoom} onClose={() => setModal('none')} />
      )}
      {modal === 'join' && (
        <JoinRoomModal
          initialCode={joinInitialCode}
          initialError={joinError}
          pinRequired={joinPinRequired}
          onJoin={handleJoinRoom}
          onClose={() => {
            setModal('none');
            setJoinError(null);
            setJoinPinRequired(false);
          }}
        />
      )}
      {modal === 'shop' && profile && (
        <WeaponShop
          profile={profile}
          onClose={() => setModal('none')}
          onBuy={handleBuyWeapon}
          onEquip={handleEquipWeapon}
          onUpgrade={handleUpgradeWeapon}
        />
      )}
      {modal === 'settings' && (
        <SettingsModal
          settings={settings}
          onChange={updateSettings}
          onClose={() => setModal('none')}
        />
      )}
      {modal === 'help' && <HowToPlayModal onClose={() => setModal('none')} />}
      {modal === 'rewards' && profile && (
        <RewardsModal
          profile={profile}
          onClaimDaily={handleClaimDaily}
          onClaimMission={handleClaimMission}
          onClose={() => setModal('none')}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-lg bg-slate-900 border border-amber-400/70 text-amber-200 text-xs font-semibold shadow-xl pointer-events-none">
          {toast}
        </div>
      )}
    </div>
  );
}
