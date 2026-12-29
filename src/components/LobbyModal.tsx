import { useState } from 'react';
import { Copy, Check, Lock, MessageCircle, Users, X, Loader2 } from 'lucide-react';
import type { GameMode, RoomSnapshot } from '../shared/types.ts';

interface CreateRoomModalProps {
  onCreate: (mode: GameMode, isPrivate: boolean, pin: string) => void;
  onClose: () => void;
}

const MODES: Array<{ id: GameMode; name: string; desc: string }> = [
  { id: 'duel_1v1', name: '1v1 Deathmatch', desc: 'First to 7 kills or highest score in 4 min' },
  { id: 'first_to_10', name: 'First to 10 Kills', desc: 'Classic extended duel up to 10 eliminations' },
  { id: 'timed_5m', name: '5-Minute Battle', desc: 'Most eliminations when the 5:00 clock ends' },
];

export function CreateRoomModal({ onCreate, onClose }: CreateRoomModalProps) {
  const [mode, setMode] = useState<GameMode>('duel_1v1');
  const [isPrivate, setIsPrivate] = useState(true);
  const [pin, setPin] = useState('');

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/88 flex items-center justify-center p-4" data-ui-interactive>
      <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-xl p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-white">Create Private Room</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-col gap-2">
          <div className="text-xs font-semibold text-slate-400">Select Match Mode</div>
          {MODES.map((m) => (
            <button
              key={m.id}
              onClick={() => setMode(m.id)}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                mode === m.id
                  ? 'bg-slate-800 border-amber-400 text-white'
                  : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-600'
              }`}
            >
              <div className="text-sm font-bold">{m.name}</div>
              <div className="text-xs text-slate-400">{m.desc}</div>
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between py-1">
          <div>
            <div className="text-sm font-semibold text-white">Private Room</div>
            <div className="text-xs text-slate-400">Invite only via 6-character code</div>
          </div>
          <button
            onClick={() => setIsPrivate((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
              isPrivate ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'
            }`}
          >
            {isPrivate ? 'Private ON' : 'Public'}
          </button>
        </div>

        {isPrivate && (
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">
              Optional Room PIN (extra lock)
            </label>
            <input
              type="text"
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/[^a-zA-Z0-9]/g, ''))}
              placeholder="Leave blank for code-only access"
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm font-mono-tabular focus:outline-none focus:border-amber-400"
            />
          </div>
        )}

        <button
          onClick={() => onCreate(mode, isPrivate, pin)}
          className="w-full py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm tracking-wide cursor-pointer"
        >
          Create Room & Get Code
        </button>
      </div>
    </div>
  );
}

interface JoinRoomModalProps {
  initialCode?: string;
  initialError?: string | null;
  pinRequired?: boolean;
  onJoin: (code: string, pin: string) => void;
  onClose: () => void;
}

export function JoinRoomModal({
  initialCode = '',
  initialError,
  pinRequired,
  onJoin,
  onClose,
}: JoinRoomModalProps) {
  const [code, setCode] = useState(initialCode.toUpperCase().slice(0, 6));
  const [pin, setPin] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim().length !== 6) return;
    onJoin(code.trim().toUpperCase(), pin.trim());
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/88 flex items-center justify-center p-4" data-ui-interactive>
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-xl p-5 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-white">Join Room</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-400 mb-1.5">
            Enter 6-Character Room Code
          </label>
          <input
            type="text"
            autoFocus
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            placeholder="ABCDEF"
            className="w-full px-4 py-3 rounded-lg bg-slate-950 border border-slate-700 text-center text-2xl font-mono-tabular font-bold tracking-[0.25em] text-amber-300 focus:outline-none focus:border-amber-400"
          />
        </div>

        {pinRequired && (
          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-amber-300 mb-1">
              <Lock className="w-3.5 h-3.5" />
              Room PIN Required
            </label>
            <input
              type="password"
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Enter friend's room PIN"
              className="w-full px-3 py-2.5 rounded-lg bg-slate-950 border border-amber-500/60 text-white text-sm font-mono-tabular focus:outline-none focus:border-amber-400"
            />
          </div>
        )}

        {initialError && (
          <div className="text-xs font-medium text-rose-300 bg-rose-950/70 border border-rose-500/40 rounded-lg px-3 py-2">
            {initialError}
          </div>
        )}

        <button
          type="submit"
          disabled={code.length !== 6}
          className="w-full py-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-display font-bold text-sm tracking-wide cursor-pointer"
        >
          Join Battle
        </button>
      </form>
    </div>
  );
}

interface WaitingLobbyProps {
  room: RoomSnapshot;
  myPlayerId: string;
  onLeave: () => void;
}

export function WaitingLobby({ room, myPlayerId, onLeave }: WaitingLobbyProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const shareUrl = `${window.location.origin}/?room=${room.code}`;
  const whatsappText = encodeURIComponent(
    `Join my 3D 1v1 match in Battle Arena: Friends Forever! Room Code: ${room.code}\nPlay directly in your phone browser: ${shareUrl}`,
  );
  const whatsappHref = `https://wa.me/?text=${whatsappText}`;

  const copyText = async (val: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(val);
      if (kind === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      }
    } catch {
      // Fallback ignored gracefully
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-slate-950/90 flex items-center justify-center p-4" data-ui-interactive>
      <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-xl p-6 flex flex-col gap-5">
        <div className="text-center">
          <div className="text-xs font-semibold text-amber-400 mb-1">
            {room.isPrivate ? 'Private Room' : 'Public Room'} · {room.mode === 'first_to_10' ? 'First to 10' : room.mode === 'timed_5m' ? '5-Min Battle' : '1v1 Deathmatch'}
          </div>
          <h2 className="font-display text-2xl font-bold text-white">Waiting for Friend</h2>
        </div>

        {/* 6-char room code card */}
        <div className="bg-slate-950 border border-amber-500/40 rounded-xl p-4 text-center">
          <div className="text-[11px] text-slate-400 font-semibold mb-1">Room Code</div>
          <div className="font-mono-tabular text-4xl font-bold tracking-[0.28em] text-amber-300 pl-2">
            {room.code}
          </div>
          {room.hasPin && (
            <div className="text-xs text-slate-400 mt-1 flex items-center justify-center gap-1">
              <Lock className="w-3 h-3 text-amber-400" />
              PIN protected
            </div>
          )}
        </div>

        {/* Share actions */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            onClick={() => void copyText(room.code, 'code')}
            className="px-3 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            {copiedCode ? 'Copied!' : 'Copy Code'}
          </button>
          <button
            onClick={() => void copyText(shareUrl, 'link')}
            className="px-3 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            {copiedLink ? 'Link Copied' : 'Copy Link'}
          </button>
        </div>

        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
        >
          <MessageCircle className="w-4 h-4" />
          Share Invite on WhatsApp
        </a>

        {/* Players List */}
        <div className="flex flex-col gap-2">
          <div className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" />
            Players ({room.players.length}/2)
          </div>
          {room.players.map((p) => (
            <div
              key={p.playerId}
              className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-950/70 border border-slate-800 text-sm"
            >
              <span className="font-semibold text-white">
                {p.name} {p.playerId === myPlayerId ? '(You)' : ''}
              </span>
              <span className="text-xs font-mono-tabular text-emerald-400">
                {p.connected ? `${p.pingMs}ms` : 'Connecting'}
              </span>
            </div>
          ))}
          {room.players.length < 2 && (
            <div className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-700 text-xs text-slate-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
              Share the code above with your friend on Android or iPhone
            </div>
          )}
        </div>

        <button
          onClick={onLeave}
          className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold cursor-pointer"
        >
          Cancel & Leave Room
        </button>
      </div>
    </div>
  );
}
