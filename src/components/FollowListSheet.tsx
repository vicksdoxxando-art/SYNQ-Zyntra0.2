import { useEffect, useState } from 'react';
import { Search, UserCheck, UserPlus, Users, X } from 'lucide-react';
import { type AuthUser } from '@/store';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { normalizeText } from '@/utils/exploreSearch';

interface FollowListSheetProps {
  open: boolean;
  onClose: () => void;
  targetUser: AuthUser | null;
  initialTab: 'followers' | 'following';
  currentUser: AuthUser;
  accounts: AuthUser[];
  onToggleFollow: (targetUserId: string) => void;
  onRemoveFollower?: (followerId: string) => void;
  onSelectAccount?: (account: AuthUser) => void;
  zIndexClass?: string;
}

export function FollowListSheet({
  open,
  onClose,
  targetUser,
  initialTab,
  currentUser,
  accounts,
  onToggleFollow,
  onRemoveFollower,
  onSelectAccount,
  zIndexClass = 'z-[80]',
}: FollowListSheetProps) {
  const [tab, setTab] = useState<'followers' | 'following'>(initialTab);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setQuery('');
    }
  }, [open, initialTab, targetUser?.id]);

  if (!targetUser) return null;

  const isOwnProfile = targetUser.id === currentUser.id;
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const liveTarget = accountMap.get(targetUser.id) ?? targetUser;

  const followerIdSet = new Set<string>(liveTarget.followersList || []);
  for (const acc of accounts) {
    if ((acc.followingList || []).includes(liveTarget.id)) {
      followerIdSet.add(acc.id);
    }
  }

  const followerUsers = Array.from(followerIdSet)
    .map((id) => accountMap.get(id))
    .filter((u): u is AuthUser => Boolean(u && !u.suspended));

  const followingUsers = Array.from(new Set(liveTarget.followingList || []))
    .map((id) => accountMap.get(id))
    .filter((u): u is AuthUser => Boolean(u && !u.suspended));

  const rawList = tab === 'followers' ? followerUsers : followingUsers;
  const normQuery = normalizeText(query);
  const visibleList = normQuery
    ? rawList.filter((u) => {
        const hay = normalizeText(`${u.name} ${u.handle} ${u.bio || ''}`);
        return hay.includes(normQuery);
      })
    : rawList;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={liveTarget.handle}
      maxHeight="85vh"
      zIndexClass={zIndexClass}
    >
      <div className="space-y-3 p-4 pb-8">
        {/* Tabs: Seguidores vs Seguindo */}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 hairline">
          <button
            type="button"
            onClick={() => setTab('followers')}
            className={`rounded-lg py-2 text-xs font-semibold transition ${
              tab === 'followers' ? 'bg-white text-black' : 'text-text-2 hover:text-white'
            }`}
          >
            Seguidores ({followerUsers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('following')}
            className={`rounded-lg py-2 text-xs font-semibold transition ${
              tab === 'following' ? 'bg-white text-black' : 'text-text-2 hover:text-white'
            }`}
          >
            Seguindo ({followingUsers.length})
          </button>
        </div>

        {/* Search bar inside list */}
        {rawList.length > 0 && (
          <div className="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 hairline">
            <Search size={14} className="shrink-0 text-text-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrar por nome ou @handle…"
              className="w-full bg-transparent text-xs text-text outline-none placeholder:text-text-3"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpar filtro"
                className="text-text-3 hover:text-white"
              >
                <X size={13} />
              </button>
            )}
          </div>
        )}

        {/* List */}
        {visibleList.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-surface-2/60 py-12 text-center hairline">
            <Users size={22} className="text-text-3" />
            <p className="text-xs font-medium text-text-2">
              {query
                ? `Nenhum resultado para "${query}"`
                : tab === 'followers'
                  ? isOwnProfile
                    ? 'Você ainda não tem seguidores.'
                    : 'Nenhum seguidor ainda.'
                  : isOwnProfile
                    ? 'Você ainda não segue ninguém.'
                    : 'Não está seguindo ninguém ainda.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {visibleList.map((acct) => {
              const isMe = acct.id === currentUser.id;
              const isFollowing = currentUser.followingList.includes(acct.id);
              const followsMe = currentUser.followersList.includes(acct.id);

              return (
                <div
                  key={acct.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (!isMe && onSelectAccount) {
                      onClose();
                      onSelectAccount(acct);
                    }
                  }}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !isMe && onSelectAccount) {
                      e.preventDefault();
                      onClose();
                      onSelectAccount(acct);
                    }
                  }}
                  className={`flex items-center justify-between gap-3 rounded-2xl bg-surface-2 px-3 py-2.5 hairline transition ${
                    !isMe && onSelectAccount ? 'cursor-pointer hover:bg-surface-3' : ''
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <Avatar
                      name={acct.name}
                      src={acct.avatar}
                      size={40}
                      ring={Boolean(acct.isOfficial)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-white">
                          {acct.name}
                        </span>
                        <VerifiedBadge
                          tier={acct.badgeTier}
                          verified={acct.verified}
                          isOfficial={acct.isOfficial}
                          size={14}
                          holderHandle={acct.handle}
                        />
                        {acct.isOfficial && (
                          <span className="rounded bg-up/15 px-1.5 py-0.5 text-[9px] font-semibold text-up">
                            Oficial
                          </span>
                        )}
                      </div>
                      <div className="truncate text-xs text-text-3">
                        {acct.handle}
                        {acct.bio ? ` · ${acct.bio}` : ''}
                      </div>
                    </div>
                  </div>

                  {isMe ? (
                    <span className="rounded-full bg-surface-3 px-3 py-1 text-[11px] font-medium text-text-2">
                      Você
                    </span>
                  ) : (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFollow(acct.id);
                        }}
                        className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                          isFollowing ? 'bg-surface-3 text-white' : 'bg-white text-black'
                        }`}
                      >
                        {isFollowing ? <UserCheck size={12} /> : <UserPlus size={12} />}
                        {isFollowing
                          ? 'Seguindo'
                          : followsMe
                            ? 'Seguir de volta'
                            : 'Seguir'}
                      </button>

                      {isOwnProfile && tab === 'followers' && onRemoveFollower && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveFollower(acct.id);
                          }}
                          aria-label={`Remover ${acct.handle}`}
                          title="Remover seguidor"
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-3 text-text-3 hover:text-down"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Sheet>
  );
}
