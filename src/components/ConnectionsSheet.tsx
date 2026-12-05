import { useEffect, useState } from 'react';
import { Check, ExternalLink, Link2, RefreshCw, Unlink } from 'lucide-react';
import {
  DEFAULT_CONNECTIONS,
  EMPTY_SPOTIFY_ACTIVITY,
  updateUser,
  type AuthUser,
  type ConnectionPlatform,
  type SpotifyActivity,
  type UserConnection,
} from '@/store';
import { Sheet } from '@/components/Sheet';
import { PLATFORM_META, PlatformIcon } from '@/components/BrandIcons';
import {
  connectSpotifyOAuth,
  disconnectSpotifySession,
  fetchSpotifyProfileAndPlaying,
  isSpotifyConfigured,
} from '@/services/spotify';
import { sanitizeExternalUrl } from '@/utils/format';

interface ConnectionsSheetProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  onSaved: (user: AuthUser) => void;
}

function mergeConnections(existing: UserConnection[] | undefined): UserConnection[] {
  const byPlatform = new Map((existing || []).map((c) => [c.platform, c]));
  return DEFAULT_CONNECTIONS.map((def) => byPlatform.get(def.platform) ?? def);
}

export function ConnectionsSheet({ open, onClose, user, onSaved }: ConnectionsSheetProps) {
  const [connections, setConnections] = useState<UserConnection[]>(() =>
    mergeConnections(user.connections)
  );
  const [spotifyActivity, setSpotifyActivity] = useState<SpotifyActivity>(
    () => user.spotifyActivity || EMPTY_SPOTIFY_ACTIVITY
  );
  const [spotifyBusy, setSpotifyBusy] = useState(false);
  const [spotifyStatusMsg, setSpotifyStatusMsg] = useState('');
  const [spotifyError, setSpotifyError] = useState('');

  useEffect(() => {
    if (open) {
      setConnections(mergeConnections(user.connections));
      setSpotifyActivity(user.spotifyActivity || EMPTY_SPOTIFY_ACTIVITY);
      setSpotifyError('');
      setSpotifyStatusMsg('');
    }
  }, [open, user]);

  const patchConn = (platform: ConnectionPlatform, patch: Partial<UserConnection>) => {
    setConnections((prev) =>
      prev.map((c) => (c.platform === platform ? { ...c, ...patch } : c))
    );
  };

  const applyAndPersist = (
    nextConns: UserConnection[],
    nextSpot: SpotifyActivity
  ) => {
    const next = updateUser(user.id, {
      connections: nextConns,
      spotifyActivity: nextSpot,
    });
    if (next) onSaved(next);
  };

  const handleConnectSpotify = async () => {
    setSpotifyError('');
    setSpotifyStatusMsg('');
    setSpotifyBusy(true);
    try {
      const live = await connectSpotifyOAuth();
      const nextSpot: SpotifyActivity = live.track ?? EMPTY_SPOTIFY_ACTIVITY;
      const nextConns = connections.map((c) =>
        c.platform === 'spotify'
          ? {
              ...c,
              connected: true,
              username: live.connectedUser.displayName,
              showOnProfile: true,
            }
          : c
      );
      setConnections(nextConns);
      setSpotifyActivity(nextSpot);
      applyAndPersist(nextConns, nextSpot);
      setSpotifyStatusMsg(
        live.track?.active
          ? `Sincronizado: ouvindo ${live.track.title}`
          : 'Spotify conectado. Nenhuma música tocando agora.'
      );
    } catch (err) {
      setSpotifyError(
        err instanceof Error ? err.message : 'Não foi possível conectar ao Spotify.'
      );
    } finally {
      setSpotifyBusy(false);
    }
  };

  const handleSyncSpotifyNow = async () => {
    setSpotifyError('');
    setSpotifyStatusMsg('');
    setSpotifyBusy(true);
    try {
      const live = await fetchSpotifyProfileAndPlaying();
      if (!live) {
        setSpotifyError('Sessão do Spotify expirada. Clique em Vincular novamente.');
        return;
      }
      const nextSpot: SpotifyActivity = live.track ?? EMPTY_SPOTIFY_ACTIVITY;
      const nextConns = connections.map((c) =>
        c.platform === 'spotify'
          ? {
              ...c,
              connected: true,
              username: live.connectedUser.displayName || c.username,
            }
          : c
      );
      setConnections(nextConns);
      setSpotifyActivity(nextSpot);
      applyAndPersist(nextConns, nextSpot);
      setSpotifyStatusMsg(
        live.track?.active
          ? `Ouvindo agora: ${live.track.title}`
          : 'Nenhuma faixa em reprodução no momento.'
      );
    } catch {
      setSpotifyError('Erro ao consultar o Spotify Web API.');
    } finally {
      setSpotifyBusy(false);
    }
  };

  const handleDisconnectSpotify = () => {
    disconnectSpotifySession();
    const nextConns = connections.map((c) =>
      c.platform === 'spotify'
        ? { ...c, connected: false, username: '' }
        : c
    );
    setConnections(nextConns);
    setSpotifyActivity(EMPTY_SPOTIFY_ACTIVITY);
    setSpotifyError('');
    setSpotifyStatusMsg('');
    applyAndPersist(nextConns, EMPTY_SPOTIFY_ACTIVITY);
  };

  const saveAll = () => {
    applyAndPersist(connections, spotifyActivity);
    onClose();
  };

  const spotifyConfigured = isSpotifyConfigured();

  return (
    <Sheet open={open} onClose={onClose} title="Conexões" maxHeight="90vh">
      <div className="space-y-3.5 p-4 pb-8">
        <p className="text-xs leading-relaxed text-text-2">
          Vincule suas contas reais para exibir emblemas oficiais, música em tempo real no Spotify e status &ldquo;Jogando agora&rdquo; no seu perfil.
        </p>

        {connections.map((conn) => {
          const meta = PLATFORM_META[conn.platform];
          const isSpotify = conn.platform === 'spotify';

          return (
            <div
              key={conn.platform}
              className="space-y-2.5 rounded-2xl bg-surface-1 p-3.5 hairline"
            >
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl hairline"
                    style={{ backgroundColor: meta.bgTint }}
                  >
                    <PlatformIcon platform={conn.platform} size={20} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white">{meta.label}</div>
                    <div className="truncate text-[11px] text-text-3">
                      {conn.connected
                        ? conn.username?.trim() || 'Conta vinculada'
                        : 'Não vinculado'}
                    </div>
                  </div>
                </div>

                {isSpotify ? (
                  conn.connected ? (
                    <button
                      type="button"
                      onClick={handleDisconnectSpotify}
                      className="flex items-center gap-1.5 rounded-full bg-surface-2 px-3.5 py-1.5 text-[11px] font-semibold text-text-2 hairline transition hover:border-down/40 hover:text-down whitespace-nowrap shrink-0"
                    >
                      <Unlink size={12} />
                      Desvincular
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={spotifyBusy || !spotifyConfigured}
                      onClick={handleConnectSpotify}
                      className="flex items-center gap-1.5 rounded-full border border-white/15 bg-[#16161B] px-3.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#22222A] disabled:opacity-45 whitespace-nowrap shrink-0"
                    >
                      <Link2 size={12} />
                      {spotifyBusy ? 'Conectando…' : 'Vincular'}
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      patchConn(conn.platform, {
                        connected: !conn.connected,
                        playingNow: !conn.connected ? conn.playingNow : false,
                        currentGame: !conn.connected ? conn.currentGame : '',
                      })
                    }
                    className={
                      conn.connected
                        ? 'flex items-center gap-1.5 rounded-full bg-surface-2 px-3.5 py-1.5 text-[11px] font-semibold text-text-2 hairline transition hover:border-down/40 hover:text-down whitespace-nowrap shrink-0'
                        : 'flex items-center gap-1.5 rounded-full border border-white/15 bg-[#16161B] px-3.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#22222A] whitespace-nowrap shrink-0'
                    }
                  >
                    {conn.connected ? <Unlink size={12} /> : <Link2 size={12} />}
                    {conn.connected ? 'Desvincular' : 'Vincular'}
                  </button>
                )}
              </div>

              {isSpotify && !spotifyConfigured && !conn.connected && (
                <p className="rounded-xl bg-surface-2 px-3 py-2 text-[11px] leading-relaxed text-text-3 hairline">
                  Integração oficial via Spotify Web API OAuth aguarda a variável{' '}
                  <code className="font-mono text-white">VITE_SPOTIFY_CLIENT_ID</code> no ambiente.
                </p>
              )}

              {isSpotify && spotifyError && (
                <p className="rounded-xl bg-down/10 px-3 py-2 text-[11px] text-down">
                  {spotifyError}
                </p>
              )}

              {isSpotify && spotifyStatusMsg && !spotifyError && (
                <p className="rounded-xl bg-up/10 px-3 py-2 text-[11px] text-up">
                  {spotifyStatusMsg}
                </p>
              )}

              {isSpotify && conn.connected && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 px-3 py-2.5 hairline">
                    {spotifyActivity.active && spotifyActivity.title ? (
                      <div className="flex min-w-0 items-center gap-2.5">
                        {spotifyActivity.cover && (
                          <img
                            src={spotifyActivity.cover}
                            alt={spotifyActivity.title}
                            referrerPolicy="no-referrer"
                            className="h-10 w-10 shrink-0 rounded-lg object-cover hairline"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-white">
                            {spotifyActivity.title}
                          </div>
                          <div className="truncate text-[11px] text-text-2">
                            {spotifyActivity.artist}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <span className="text-[11px] text-text-3">
                        Nenhuma faixa tocando no Spotify agora.
                      </span>
                    )}

                    <div className="flex items-center gap-1.5 shrink-0">
                      {(() => {
                        const safeSpotUrl = spotifyActivity.externalUrl
                          ? sanitizeExternalUrl(spotifyActivity.externalUrl)
                          : null;
                        return safeSpotUrl ? (
                          <a
                            href={safeSpotUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Abrir no Spotify"
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-3 text-text-2 hover:text-white"
                          >
                            <ExternalLink size={13} />
                          </a>
                        ) : null;
                      })()}
                      <button
                        type="button"
                        disabled={spotifyBusy}
                        onClick={handleSyncSpotifyNow}
                        className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#16161B] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#22222A] disabled:opacity-50"
                      >
                        <RefreshCw size={12} className={spotifyBusy ? 'animate-spin' : ''} />
                        Sincronizar agora
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center justify-between rounded-xl bg-surface-2 px-3 py-2 text-[11px] text-text-2 hairline">
                    <span>Exibir conta Spotify no perfil</span>
                    <input
                      type="checkbox"
                      checked={conn.showOnProfile}
                      onChange={(e) =>
                        patchConn('spotify', { showOnProfile: e.target.checked })
                      }
                      className="h-4 w-4 accent-up"
                    />
                  </label>
                </div>
              )}

              {!isSpotify && conn.connected && (
                <div className="space-y-2 pt-1">
                  <input
                    value={conn.username}
                    onChange={(e) => patchConn(conn.platform, { username: e.target.value })}
                    placeholder={meta.placeholder}
                    className="w-full rounded-xl bg-surface-2 px-3 py-2 text-xs text-white outline-none hairline placeholder:text-text-3 focus:border-white/25"
                  />

                  <div className="flex items-center gap-2">
                    <input
                      value={conn.currentGame || ''}
                      onChange={(e) =>
                        patchConn(conn.platform, { currentGame: e.target.value })
                      }
                      placeholder="Jogo atual (ex: Valorant, Elden Ring, CS2)"
                      className="flex-1 rounded-xl bg-surface-2 px-3 py-2 text-xs text-white outline-none hairline placeholder:text-text-3 focus:border-white/25"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const nextPlaying = !conn.playingNow;
                        patchConn(conn.platform, {
                          playingNow: nextPlaying,
                          startedAt: nextPlaying ? Date.now() : undefined,
                        });
                      }}
                      className={`rounded-xl px-3 py-2 text-[11px] font-semibold whitespace-nowrap shrink-0 transition ${
                        conn.playingNow
                          ? 'bg-up text-black'
                          : 'border border-white/15 bg-[#16161B] text-white hover:bg-[#22222A]'
                      }`}
                    >
                      {conn.playingNow ? 'Jogando Agora' : 'Ativar Status'}
                    </button>
                  </div>

                  <label className="flex items-center justify-between rounded-xl bg-surface-2 px-3 py-2 text-[11px] text-text-2 hairline">
                    <span>Exibir no perfil e no chat</span>
                    <input
                      type="checkbox"
                      checked={conn.showOnProfile}
                      onChange={(e) =>
                        patchConn(conn.platform, { showOnProfile: e.target.checked })
                      }
                      className="h-4 w-4 accent-up"
                    />
                  </label>
                </div>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={saveAll}
          className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-white py-3 text-sm font-semibold text-black transition active:scale-[0.99]"
        >
          <Check size={16} />
          Salvar Conexões
        </button>
      </div>
    </Sheet>
  );
}
