import { Check, Coins, Gift, RotateCcw, ShoppingBag, Home, X, Trophy, ShieldAlert } from 'lucide-react';
import type { ClientSettings, MatchRewardSummary, PlayerProfile, RoomSnapshot } from '../shared/types.ts';

interface MatchEndModalProps {
  room: RoomSnapshot;
  myPlayerId: string;
  reward: MatchRewardSummary;
  onRematch: () => void;
  onOpenShop: () => void;
  onHome: () => void;
}

export function MatchEndModal({
  room,
  myPlayerId,
  reward,
  onRematch,
  onOpenShop,
  onHome,
}: MatchEndModalProps) {
  const me = room.players.find((p) => p.playerId === myPlayerId);
  const opp = room.players.find((p) => p.playerId !== myPlayerId);
  const accuracy =
    me && me.shotsFired > 0 ? Math.round((me.shotsHit / me.shotsFired) * 100) : 0;

  const heading = reward.isDraw ? 'Match Draw' : reward.won ? 'Victory' : 'Defeat';
  const headingColor = reward.isDraw
    ? 'text-slate-100'
    : reward.won
      ? 'text-amber-400'
      : 'text-rose-400';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4" data-ui-interactive>
      <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-xl p-6 flex flex-col gap-5">
        <div className="text-center">
          <div className="flex justify-center mb-2">
            {reward.won ? (
              <Trophy className="w-10 h-10 text-amber-400" />
            ) : (
              <ShieldAlert className="w-10 h-10 text-rose-400" />
            )}
          </div>
          <h2 className={`font-display text-4xl font-extrabold tracking-wide ${headingColor}`}>
            {heading}
          </h2>
          {room.endReason && (
            <div className="text-xs text-slate-400 mt-1">{room.endReason}</div>
          )}
        </div>

        {/* Score Summary */}
        <div className="grid grid-cols-3 gap-2 text-center bg-slate-950/80 border border-slate-800 rounded-xl p-3">
          <div>
            <div className="text-[11px] text-slate-400">Kills</div>
            <div className="font-mono-tabular text-2xl font-bold text-white">{me?.kills ?? 0}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Deaths</div>
            <div className="font-mono-tabular text-2xl font-bold text-white">{me?.deaths ?? 0}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Accuracy</div>
            <div className="font-mono-tabular text-2xl font-bold text-amber-300">{accuracy}%</div>
          </div>
        </div>

        {opp && (
          <div className="flex items-center justify-between text-xs text-slate-300 px-1">
            <span>Opponent: <strong className="text-white">{opp.name}</strong></span>
            <span className="font-mono-tabular">{opp.kills} K · {opp.damageDealt} DMG</span>
          </div>
        )}

        {/* Coins Earned Breakdown */}
        {room.mode !== 'practice' && (
          <div className="bg-slate-950/80 border border-amber-500/35 rounded-xl p-3.5 flex flex-col gap-1.5 text-xs">
            <div className="flex items-center justify-between font-bold text-amber-300 text-sm pb-1 border-b border-slate-800">
              <span className="flex items-center gap-1.5">
                <Coins className="w-4 h-4" />
                Coins Earned
              </span>
              <span className="font-mono-tabular">+{reward.coinsEarned}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Match Bonus</span>
              <span className="font-mono-tabular text-slate-200">+{reward.participationBonus}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Eliminations</span>
              <span className="font-mono-tabular text-slate-200">+{reward.killBonus}</span>
            </div>
            {reward.winBonus > 0 && (
              <div className="flex justify-between text-slate-400">
                <span>Victory Bonus</span>
                <span className="font-mono-tabular text-amber-300">+{reward.winBonus}</span>
              </div>
            )}
          </div>
        )}

        {/* Actions */}
        <div className="grid grid-cols-3 gap-2">
          <button
            onClick={onRematch}
            className="py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Rematch
          </button>
          <button
            onClick={onOpenShop}
            className="py-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4" />
            Shop
          </button>
          <button
            onClick={onHome}
            className="py-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Home className="w-4 h-4" />
            Home
          </button>
        </div>
      </div>
    </div>
  );
}

interface SettingsModalProps {
  settings: ClientSettings;
  onChange: (next: ClientSettings) => void;
  onClose: () => void;
}

export function SettingsModal({ settings, onChange, onClose }: SettingsModalProps) {
  const update = <K extends keyof ClientSettings>(key: K, val: ClientSettings[K]) => {
    onChange({ ...settings, [key]: val });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/88 flex items-center justify-center p-4" data-ui-interactive>
      <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-xl p-5 flex flex-col gap-4 max-h-[90vh] overflow-y-auto tactical-scroll">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-white">Settings</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Auto-Shoot */}
        <div className="flex items-center justify-between py-2 border-b border-slate-800">
          <div>
            <div className="text-sm font-semibold text-white">Auto-Shoot</div>
            <div className="text-xs text-slate-400">
              Always fires automatically when an enemy enters your crosshair
            </div>
          </div>
          <span className="px-3.5 py-1.5 rounded-lg text-xs font-bold shrink-0 bg-amber-500 text-slate-950">
            Always ON
          </span>
        </div>

        {/* Aiming Sensitivities */}
        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="text-slate-300 font-semibold">Touch Aim Sensitivity (Mobile)</span>
            <span className="font-mono-tabular text-amber-400">{settings.touchSensitivity.toFixed(1)}×</span>
          </div>
          <input
            type="range"
            min={0.3}
            max={2.5}
            step={0.1}
            value={settings.touchSensitivity}
            onChange={(e) => update('touchSensitivity', Number(e.target.value))}
            className="w-full tactical-range"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="text-slate-300 font-semibold">Mouse Aim Sensitivity (Desktop)</span>
            <span className="font-mono-tabular text-amber-400">{settings.mouseSensitivity.toFixed(1)}×</span>
          </div>
          <input
            type="range"
            min={0.3}
            max={2.5}
            step={0.1}
            value={settings.mouseSensitivity}
            onChange={(e) => update('mouseSensitivity', Number(e.target.value))}
            className="w-full tactical-range"
          />
        </div>

        {/* Volumes */}
        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="text-slate-300 font-semibold">Sound Effects Volume</span>
            <span className="font-mono-tabular text-amber-400">{Math.round(settings.sfxVolume * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.sfxVolume}
            onChange={(e) => update('sfxVolume', Number(e.target.value))}
            className="w-full tactical-range"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="text-slate-300 font-semibold">Background Music Volume</span>
            <span className="font-mono-tabular text-amber-400">{Math.round(settings.musicVolume * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.musicVolume}
            onChange={(e) => update('musicVolume', Number(e.target.value))}
            className="w-full tactical-range"
          />
        </div>

        {/* Mobile Controls Mode */}
        <div>
          <div className="text-xs font-semibold text-slate-300 mb-1.5">Mobile Touch Controls</div>
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-950 rounded-lg border border-slate-800">
            {(['auto', 'always', 'off'] as const).map((opt) => (
              <button
                key={opt}
                onClick={() => update('mobileControls', opt)}
                className={`py-1.5 rounded-md text-xs font-semibold capitalize cursor-pointer ${
                  settings.mobileControls === opt
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>

        {/* Graphics Quality */}
        <div>
          <div className="text-xs font-semibold text-slate-300 mb-1.5">Graphics Quality</div>
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-950 rounded-lg border border-slate-800">
            {(['low', 'medium', 'high'] as const).map((q) => (
              <button
                key={q}
                onClick={() => update('graphicsQuality', q)}
                className={`py-1.5 rounded-md text-xs font-semibold capitalize cursor-pointer ${
                  settings.graphicsQuality === q
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* Invert Y */}
        <div className="flex items-center justify-between pt-1">
          <span className="text-sm font-semibold text-slate-200">Invert Vertical Look</span>
          <button
            onClick={() => update('invertY', !settings.invertY)}
            className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
              settings.invertY ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'
            }`}
          >
            {settings.invertY ? 'ON' : 'OFF'}
          </button>
        </div>

        <button
          onClick={onClose}
          className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer mt-1"
        >
          Done
        </button>
      </div>
    </div>
  );
}

export function HowToPlayModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/88 flex items-center justify-center p-4" data-ui-interactive>
      <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-xl p-5 flex flex-col gap-4 max-h-[88vh] overflow-y-auto tactical-scroll">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-white">How to Play</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3 text-sm text-slate-300">
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5">
            <div className="font-bold text-amber-300 mb-1">1. Play With Your Friend (Android + iPhone)</div>
            <p className="text-xs leading-relaxed">
              Tap <strong>Create Room</strong> to generate a unique 6-character room code. Tap{' '}
              <strong>Share Invite on WhatsApp</strong> to send the link directly to your friend. When
              they open it in Chrome (Android) or Safari (iPhone), they join your exact 3D arena in real time.
            </p>
          </div>

          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5">
            <div className="font-bold text-amber-300 mb-1">2. Mobile Touch Controls</div>
            <ul className="text-xs space-y-1 list-disc list-inside text-slate-300">
              <li>Left thumb: drag virtual joystick to walk and sprint</li>
              <li>Right thumb: swipe anywhere on the right side to look and aim</li>
              <li>Buttons: Fire, Scope/ADS, Jump, Crouch, Reload, and Switch Weapon</li>
              <li><strong>Auto-Shoot is always ON</strong> and fires automatically when your crosshair locks on an opponent</li>
            </ul>
          </div>

          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5">
            <div className="font-bold text-amber-300 mb-1">3. Desktop Controls</div>
            <p className="text-xs leading-relaxed">
              WASD to move · Shift to sprint · Space to jump · C to crouch · Left-click to shoot ·
              Right-click to aim · R to reload · Q or 1–8 to switch unlocked weapons.
            </p>
          </div>

          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5">
            <div className="font-bold text-amber-300 mb-1">4. Earn Coins & Unlock Weapons</div>
            <p className="text-xs leading-relaxed">
              Earn coins from wins, eliminations, daily login streaks, and daily missions. Visit the{' '}
              <strong>3D Weapon Shop</strong> to inspect, unlock, and upgrade all 8 weapons. All purchases
              are validated and saved securely on the server.
            </p>
          </div>
        </div>

        <button
          onClick={onClose}
          className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
        >
          Got It
        </button>
      </div>
    </div>
  );
}

interface RewardsModalProps {
  profile: PlayerProfile;
  onClaimDaily: () => Promise<void>;
  onClaimMission: (id: string) => Promise<void>;
  onClose: () => void;
}

export function RewardsModal({
  profile,
  onClaimDaily,
  onClaimMission,
  onClose,
}: RewardsModalProps) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/88 flex items-center justify-center p-4" data-ui-interactive>
      <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-xl p-5 flex flex-col gap-4 max-h-[88vh] overflow-y-auto tactical-scroll">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
            <Gift className="w-5 h-5 text-amber-400" />
            Daily Rewards & Missions
          </h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Daily Login Bonus */}
        <div className="bg-slate-950/80 border border-amber-500/40 rounded-xl p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-white">Daily Login Bonus</div>
            <div className="text-xs text-slate-400 mt-0.5">
              Streak: <span className="text-amber-300 font-semibold">{profile.dailyLogin.streak} day(s)</span>
            </div>
          </div>
          {profile.dailyLogin.canClaim ? (
            <button
              onClick={() => void onClaimDaily()}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Coins className="w-3.5 h-3.5" />
              Claim +{profile.dailyLogin.nextReward}
            </button>
          ) : (
            <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1 whitespace-nowrap">
              <Check className="w-4 h-4" />
              Claimed
            </span>
          )}
        </div>

        {/* Daily Missions */}
        <div className="flex flex-col gap-2.5">
          <div className="text-xs font-semibold text-slate-400">Daily Missions (Multiplayer)</div>
          {profile.missions.map((m) => {
            const pct = Math.min(100, Math.round((m.progress / m.target) * 100));
            const done = m.progress >= m.target;
            return (
              <div
                key={m.id}
                className="bg-slate-950/65 border border-slate-800 rounded-xl p-3.5 flex flex-col gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-white">{m.title}</div>
                    <div className="text-xs text-slate-400">{m.description}</div>
                  </div>
                  <div className="text-xs font-mono-tabular font-bold text-amber-300 shrink-0">
                    +{m.rewardCoins} c
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-amber-400" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="text-[11px] font-mono-tabular text-slate-300">
                    {m.progress}/{m.target}
                  </span>
                  {m.claimed ? (
                    <span className="text-xs text-emerald-400 font-semibold">Done</span>
                  ) : done ? (
                    <button
                      onClick={() => void onClaimMission(m.id)}
                      className="px-2.5 py-1 rounded-md bg-amber-500 text-slate-950 text-xs font-bold cursor-pointer"
                    >
                      Claim
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
