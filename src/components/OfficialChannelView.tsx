import { useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Film,
  Lock,
  Megaphone,
  Plus,
} from 'lucide-react';
import {
  canAccessFounderDashboard,
  createCommunityRequest,
  getBrandName,
  getOfficialAnnouncements,
  isGhostUser,
  OFFICIAL_AVATAR,
  OFFICIAL_HANDLE,
  publishOfficialAnnouncement,
  toggleUpvoteRequest,
  updateCommunityRequestStatus,
  type AuthUser,
  type CommunityRequest,
  type OfficialAnnouncement,
} from '@/store';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { timeAgo } from '@/utils/format';

interface OfficialChannelViewProps {
  user: AuthUser;
  requests: CommunityRequest[];
  onBack: () => void;
  onLaunchWatchParty: (videoUrl?: string, title?: string) => void;
  onRequestsChanged: () => void;
}

export function OfficialChannelView({
  user,
  requests,
  onBack,
  onLaunchWatchParty,
  onRequestsChanged,
}: OfficialChannelViewProps) {
  const [subTab, setSubTab] = useState<'feed' | 'pedidos'>('feed');
  const [announcements, setAnnouncements] = useState<OfficialAnnouncement[]>(() =>
    getOfficialAnnouncements()
  );

  // Official announcement composer (visible ONLY when logged in as @synq.official)
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annTag, setAnnTag] = useState<'Announcement' | 'Trailer' | 'Cinema'>('Announcement');
  const [annVideoUrl, setAnnVideoUrl] = useState('');

  // Community request form
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<'Movie' | 'Series' | 'Anime'>('Movie');
  const [note, setNote] = useState('');

  const brandName = getBrandName();
  const canPublishOfficial = Boolean(user.isOfficial);
  const isGhost = isGhostUser(user);
  const [ghostCinemaNotice, setGhostCinemaNotice] = useState(false);

  const submitAnnouncement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPublishOfficial || !annTitle.trim() || !annBody.trim()) return;
    setAnnouncements(
      publishOfficialAnnouncement({
        title: annTitle,
        body: annBody,
        tag: annTag,
        videoUrl: annVideoUrl,
      })
    );
    setAnnTitle('');
    setAnnBody('');
    setAnnVideoUrl('');
  };

  const submitRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    createCommunityRequest({ title, category, note, user });
    setTitle('');
    setNote('');
    onRequestsChanged();
  };

  return (
    <div className="min-h-[calc(100dvh-64px)] bg-[#0B0B0D] pb-20">
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between bg-[#0B0B0D]/95 px-3 backdrop-blur-md hairline-b">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Voltar às Comunidades"
            className="flex h-10 w-10 items-center justify-center rounded-full text-text-2 hover:bg-white/5 hover:text-white"
          >
            <ArrowLeft size={20} />
          </button>
          <Avatar name={`${brandName} Oficial`} src={OFFICIAL_AVATAR} size={34} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-bold text-white">{brandName} Oficial</span>
              <VerifiedBadge tier="platinum" isOfficial size={15} holderHandle={OFFICIAL_HANDLE} />
            </div>
            <div className="text-[11px] text-text-3">Canal Oficial Fixado</div>
          </div>
        </div>

        {isGhost ? (
          <button
            type="button"
            onClick={() => setGhostCinemaNotice(true)}
            className="flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 text-xs font-medium text-text-3 hairline whitespace-nowrap shrink-0"
          >
            <Lock size={12} />
            Cinema bloqueado
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onLaunchWatchParty('', `Cinema Oficial ${brandName}`)}
            className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-black whitespace-nowrap shrink-0"
          >
            <Film size={13} />
            Abrir Watch Party
          </button>
        )}
      </header>

      {isGhost && ghostCinemaNotice && (
        <div className="mx-4 mt-3 rounded-xl bg-surface-2 px-3.5 py-2.5 text-xs text-text-2 hairline">
          Cinema / Watch Party não está disponível para usuários do Ghost ID. Crie uma conta gratuita para assistir.
        </div>
      )}

      <div className="grid grid-cols-2 hairline-b">
        <button
          type="button"
          onClick={() => setSubTab('feed')}
          className={`flex min-h-[44px] items-center justify-center gap-1.5 text-xs font-medium ${
            subTab === 'feed'
              ? 'border-b-2 border-white text-white'
              : 'text-text-3 hover:text-text-2'
          }`}
        >
          <Megaphone size={14} />
          Comunicados
        </button>
        <button
          type="button"
          onClick={() => setSubTab('pedidos')}
          className={`flex min-h-[44px] items-center justify-center gap-1.5 text-xs font-medium ${
            subTab === 'pedidos'
              ? 'border-b-2 border-white text-white'
              : 'text-text-3 hover:text-text-2'
          }`}
        >
          <Film size={14} />
          Pedidos & Votação
        </button>
      </div>

      {subTab === 'feed' ? (
        <div className="space-y-4 p-4">
          {canPublishOfficial && (
            <form onSubmit={submitAnnouncement} className="space-y-2.5 rounded-2xl bg-surface-1 p-4 hairline">
              <div className="text-xs font-semibold text-up">
                Publicar como {OFFICIAL_HANDLE}
              </div>
              <input
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Título do comunicado ou sessão de cinema"
                className="w-full rounded-xl bg-surface-2 px-3 py-2 text-xs text-white outline-none placeholder:text-text-3"
              />
              <textarea
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="Escreva a mensagem oficial…"
                rows={2}
                className="w-full resize-none rounded-xl bg-surface-2 px-3 py-2 text-xs text-white outline-none placeholder:text-text-3"
              />
              <input
                value={annVideoUrl}
                onChange={(e) => setAnnVideoUrl(e.target.value)}
                placeholder="URL de vídeo ou YouTube opcional para Watch Party"
                className="w-full rounded-xl bg-surface-2 px-3 py-2 text-xs text-white outline-none placeholder:text-text-3"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  {(['Announcement', 'Trailer', 'Cinema'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setAnnTag(t)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                        annTag === t ? 'bg-white text-black' : 'bg-surface-2 text-text-2'
                      }`}
                    >
                      {t === 'Announcement' ? 'Comunicado' : t}
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  disabled={!annTitle.trim() || !annBody.trim()}
                  className="rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black disabled:opacity-40"
                >
                  Publicar
                </button>
              </div>
            </form>
          )}

          {announcements.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
              <Megaphone size={24} className="text-text-3" />
              <p className="text-sm font-medium text-text-2">Nenhum comunicado oficial ainda</p>
              <p className="text-xs text-text-3">
                Transmissões oficiais e estreias do Watch Party aparecem aqui quando publicadas por {OFFICIAL_HANDLE}.
              </p>
            </div>
          ) : (
            announcements.map((ann) => (
              <div key={ann.id} className="overflow-hidden rounded-2xl bg-surface-1 p-4 hairline">
                <div className="flex items-center justify-between text-[11px] text-text-3">
                  <span className="font-medium text-up">
                    {ann.tag === 'Announcement' ? 'Comunicado' : ann.tag}
                  </span>
                  <span>{timeAgo(ann.createdAt)}</span>
                </div>
                <h3 className="mt-1.5 text-sm font-bold text-white">{ann.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-text-2">{ann.body}</p>
                {ann.videoUrl && (
                  isGhost ? (
                    <button
                      type="button"
                      onClick={() => setGhostCinemaNotice(true)}
                      className="mt-3 flex items-center gap-1.5 rounded-full bg-surface-2 px-3.5 py-2 text-xs font-medium text-text-3 hairline"
                    >
                      <Lock size={12} />
                      Cinema indisponível no Ghost ID
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onLaunchWatchParty(ann.videoUrl, ann.title)}
                      className="mt-3 flex items-center gap-1.5 rounded-full bg-surface-2 px-3.5 py-2 text-xs font-semibold text-white hairline hover:bg-surface-3"
                    >
                      <Film size={13} />
                      Abrir Watch Party
                    </button>
                  )
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="space-y-4 p-4">
          <form onSubmit={submitRequest} className="space-y-2.5 rounded-2xl bg-surface-1 p-4 hairline">
            <div className="text-xs font-semibold text-white">Pedir Filme, Série ou Anime</div>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Título (ex: Cyberpunk Edgerunners)"
              maxLength={80}
              className="w-full rounded-xl bg-surface-2 px-3.5 py-2.5 text-xs text-white outline-none placeholder:text-text-3"
            />
            <div className="flex gap-1.5">
              {(['Movie', 'Series', 'Anime'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded-lg px-3 py-1.5 text-[11px] font-medium ${
                    category === cat ? 'bg-white text-black' : 'bg-surface-2 text-text-2'
                  }`}
                >
                  {cat === 'Movie' ? 'Filme' : cat === 'Series' ? 'Série' : 'Anime'}
                </button>
              ))}
            </div>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Observação opcional…"
              maxLength={120}
              className="w-full rounded-xl bg-surface-2 px-3.5 py-2 text-xs text-white outline-none placeholder:text-text-3"
            />
            <button
              type="submit"
              disabled={!title.trim()}
              className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-full bg-white py-2 text-xs font-semibold text-black disabled:opacity-40"
            >
              <Plus size={14} />
              Enviar Pedido
            </button>
          </form>

          {requests.length === 0 ? (
            <p className="py-10 text-center text-xs text-text-3">
              Nenhum pedido enviado ainda. Sugira um título acima.
            </p>
          ) : (
            <div className="space-y-2.5">
              {requests.map((req) => {
                const upvoted = req.upvoterIds.includes(user.id);
                return (
                  <div key={req.id} className="rounded-2xl bg-surface-1 p-3.5 hairline">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-white">{req.title}</div>
                        <div className="mt-0.5 text-[11px] text-text-3">
                          {req.category} · {req.authorHandle} ·{' '}
                          <span
                            className={
                              req.status === 'Added'
                                ? 'font-medium text-up'
                                : req.status === 'Approved'
                                  ? 'font-medium text-white'
                                  : 'text-text-2'
                            }
                          >
                            {req.status}
                          </span>
                        </div>
                        {req.note && <p className="mt-1.5 text-xs text-text-2">{req.note}</p>}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          toggleUpvoteRequest(req.id, user.id);
                          onRequestsChanged();
                        }}
                        className={`flex min-h-[44px] min-w-[48px] flex-col items-center justify-center rounded-xl px-2.5 py-1.5 text-xs font-semibold tabular-nums transition hairline ${
                          upvoted ? 'bg-white text-black' : 'bg-surface-2 text-text-2 hover:text-white'
                        }`}
                      >
                        <ArrowUp size={14} />
                        <span>{req.upvoterIds.length}</span>
                      </button>
                    </div>

                    {canAccessFounderDashboard(user) && (
                      <div className="mt-2.5 flex items-center gap-1.5 pt-2.5 hairline-t">
                        <span className="mr-auto text-[11px] text-text-3">Status do Fundador:</span>
                        {(['Pending', 'Approved', 'Added'] as const).map((status) => (
                          <button
                            key={status}
                            type="button"
                            onClick={() => {
                              updateCommunityRequestStatus(req.id, status);
                              onRequestsChanged();
                            }}
                            className={`rounded-md px-2 py-1 text-[10px] font-medium ${
                              req.status === status
                                ? 'bg-up text-black'
                                : 'bg-surface-2 text-text-2 hover:text-white'
                            }`}
                          >
                            {status === 'Pending' ? 'Pendente' : status === 'Approved' ? 'Aprovado' : 'Adicionado'}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
