import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Plus,
  SquarePen,
  Video,
} from 'lucide-react';
import {
  APP_LOGO,
  DEFAULT_CONNECTIONS,
  EMPTY_SPOTIFY_ACTIVITY,
  acknowledgeAccountWarning,
  applyDocumentTheme,
  applyIncomingChatMessageDelta,
  applyProfileBadgeDelta,
  buildNewUser,
  canModerateUsers,
  createChatThread,
  deleteChatMessage,
  deletePost,
  getAccounts,
  getBrandName,
  getChatNotes,
  getChats,
  getCommunityRequests,
  getCryptoAssets,
  getCurrentUser,
  getCurrentUserId,
  getHighlights,
  getLoginActivity,
  getNotifications,
  getPosts,
  getReports,
  getReturnOwnerId,
  getSentinelaAlerts,
  getStarredCryptoIds,
  getStoredThemeMode,
  getStories,
  hydratePostsFromMediaVault,
  isFounderUser,
  isOfficialAccountId,
  markChatRead,
  resolveBadgeTier,
  returnFromOfficialAccount,
  saveCryptoAssets,
  sendChatMessage,
  setCurrentUserId,
  toggleCryptoStar,
  toggleFollowUser,
  togglePostLike,
  togglePostSave,
  updateUser,
  upsertSyncedAccount,
  verifyUserPin,
  type AuthUser,
  type ChatNote,
  type ChatThread,
  type CommunityRequest,
  type CryptoAsset,
  type LoginActivityEntry,
  type NotificationItem,
  type Post,
  type PreparedMedia,
  type ProfileHighlight,
  type ReportEntry,
  type SentinelaAlert,
  type StoryItem,
} from '@/store';
import { supabase } from '@/lib/supabase';
import {
  CloudAuthError,
  bootstrapFromCloud,
  cloudLogout,
  cloudUpdatePassword,
  connectCloudSocket,
  getDeviceVaultAccounts,
  onAccountDeletedByAdmin,
  reconnectCloudRealtime,
  restoreCloudSession,
  setSupabaseAuthToken,
  syncChatsFromCloud,
  syncOwnE2eePublicKey,
  syncProfilesFromCloud,
  upsertDeviceVaultEntry,
  type CloudDeltaEvent,
} from '@/services/cloudSync';
import { fetchDirectLiveCryptoMarkets } from '@/services/cryptoClientFallback';
import {
  fetchSpotifyProfileAndPlaying,
  getStoredSpotifyToken,
} from '@/services/spotify';
import { LoginView } from '@/components/LoginView';
import { FeedView } from '@/components/FeedView';
import { ReelsView } from '@/components/ReelsView';
import { ChatView } from '@/components/ChatView';
import { CryptoView } from '@/components/CryptoView';
import { ProfileView } from '@/components/ProfileView';
import { AccountSwitcherSheet } from '@/components/AccountSwitcherSheet';
import { Composer } from '@/components/Composer';
import { CommentSheet } from '@/components/CommentSheet';
import { EditProfileSheet } from '@/components/EditProfileSheet';
import { OwnerPanelSheet } from '@/components/OwnerPanelSheet';
import { SettingsSheet } from '@/components/SettingsSheet';
import { ConnectionsSheet } from '@/components/ConnectionsSheet';
import { MusicPickerSheet } from '@/components/MusicPickerSheet';
import { MusicView } from '@/components/MusicView';
import { MusicPlayerOverlay, SidebarMusicDock, type RepeatMode } from '@/components/MusicPlayerOverlay';
import { getRecentPlayedTracks, recordRecentPlayedTrack } from '@/services/musicCatalog';
import type { CatalogTrack } from '@/types/music';
import { QrShareModal } from '@/components/QrShareModal';
import { PhotoPostModal } from '@/components/PhotoPostModal';
import { ReportModal, type ReportTarget } from '@/components/ReportModal';
import { CallOverlay, type ActiveCallSession } from '@/components/CallOverlay';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { sendCallSignal, subscribeCallInbox } from '@/services/callSignaling';
import { NotificationsSheet } from '@/components/NotificationsSheet';
import { AppLockScreen } from '@/components/AppLockScreen';
import { AppIntroOverlay } from '@/components/AppIntroOverlay';
import { AnimatedIcon } from '@/components/AnimatedIcon';
import { GlassNavIcon } from '@/components/GlassNavIcon';
import { UserProfileSheet } from '@/components/UserProfileSheet';
import {
  HighlightComposerSheet,
  StoryComposerSheet,
  StoryViewerModal,
} from '@/components/StoryModals';
import { unlockCallAudioInGesture } from '@/utils/callAudio';
import {
  installNotificationAudioUnlockListeners,
  playNotificationChime,
  showDeviceNotification,
  startIncomingCallRingtone,
  unlockNotificationAudio,
} from '@/utils/deviceNotifications';
import {
  LegalComplianceModal,
  readCookiePreferences,
  saveCookiePreferences,
  type CookiePreferences,
} from '@/components/LegalComplianceModal';

type TabKey = 'feed' | 'reels' | 'music' | 'chat' | 'crypto' | 'profile';

export default function App() {
  const [accounts, setAccounts] = useState<AuthUser[]>(() => getAccounts());
  const [user, setUser] = useState<AuthUser | null>(() => getCurrentUser());
  const [tab, setTab] = useState<TabKey>('profile');

  const [posts, setPosts] = useState<Post[]>(() => getPosts());
  const [stories, setStories] = useState<StoryItem[]>(() => getStories());
  const [highlights, setHighlights] = useState<ProfileHighlight[]>(() => getHighlights());
  const [chats, setChats] = useState<ChatThread[]>(() => getChats());
  const [chatNotes, setChatNotes] = useState<ChatNote[]>(() => getChatNotes());
  const [crypto, setCrypto] = useState<CryptoAsset[]>(() => getCryptoAssets());
  const [cryptoLoading, setCryptoLoading] = useState(false);
  const [cryptoError, setCryptoError] = useState('');
  const [cryptoUpdatedAt, setCryptoUpdatedAt] = useState<number | null>(null);
  const [reports, setReports] = useState<ReportEntry[]>(() => getReports());
  const [requests, setRequests] = useState<CommunityRequest[]>(() => getCommunityRequests());
  const [sentinelaAlerts, setSentinelaAlerts] = useState<SentinelaAlert[]>(() => getSentinelaAlerts());
  const [notifications, setNotifications] = useState<NotificationItem[]>(() =>
    getNotifications(getCurrentUserId() ?? undefined)
  );
  const [loginActivity, setLoginActivity] = useState<LoginActivityEntry[]>(() => getLoginActivity());

  const [composerOpen, setComposerOpen] = useState(false);
  const [composerKind, setComposerKind] = useState<'reel' | 'post'>('post');
  const [composerNiche, setComposerNiche] = useState<string>('');
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [commentPostId, setCommentPostId] = useState<string | null>(null);
  const [photoPostId, setPhotoPostId] = useState<string | null>(null);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [accountSwitcherOpen, setAccountSwitcherOpen] = useState(false);
  const [initialLoginIdentifier, setInitialLoginIdentifier] = useState('');
  const [connectionsOpen, setConnectionsOpen] = useState(false);
  const [bioMusicPickerOpen, setBioMusicPickerOpen] = useState(false);
  const [storyComposerOpen, setStoryComposerOpen] = useState(false);
  const [highlightComposerOpen, setHighlightComposerOpen] = useState(false);
  const [ownerPanelOpen, setOwnerPanelOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [qrShareOpen, setQrShareOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const activeCallIdRef = useRef<string | null>(null);
  activeCallIdRef.current = activeCall?.callId ?? null;
  const [incomingCall, setIncomingCall] = useState<{
    callId: string;
    fromId: string;
    fromName: string;
    fromAvatar?: string;
    video: boolean;
    chatId?: string;
  } | null>(null);
  const [targetReelId, setTargetReelId] = useState<string | null>(null);
  const [inspectingCommentAuthorState, setInspectingCommentAuthorState] = useState<AuthUser | null>(null);
  const [accountDeletedNotice, setAccountDeletedNotice] = useState<string>('');
  const [navVisible, setNavVisible] = useState<boolean>(true);
  const navTimerRef = useRef<number | null>(null);
  const [appLocked, setAppLocked] = useState<boolean>(() => {
    const initial = getCurrentUser();
    return Boolean(initial?.settings?.appLockEnabled && initial.security?.pinHash);
  });
  const [chatCryptoUnlocked, setChatCryptoUnlocked] = useState(false);
  const [screenVeiled, setScreenVeiled] = useState(false);
  const [tabPinDraft, setTabPinDraft] = useState('');
  const [tabPinError, setTabPinError] = useState('');
  const [tabPinBusy, setTabPinBusy] = useState(false);
  const [introDone, setIntroDone] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [cookiePrefs, setCookiePrefs] = useState<CookiePreferences | null>(() =>
    readCookiePreferences()
  );
  const [returnUserBeforeAddLogin, setReturnUserBeforeAddLogin] = useState<AuthUser | null>(null);

  // Global Spotify-style Music Player State
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentTrack, setCurrentTrack] = useState<CatalogTrack | null>(null);
  const [musicQueue, setMusicQueue] = useState<CatalogTrack[]>([]);
  const [recentTracks, setRecentTracks] = useState<CatalogTrack[]>(() => getRecentPlayedTracks());
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [musicProgressSec, setMusicProgressSec] = useState(0);
  const [musicDurationSec, setMusicDurationSec] = useState(30);
  const [musicShuffle, setMusicShuffle] = useState(false);
  const [musicRepeat, setMusicRepeat] = useState<RepeatMode>('off');
  const [musicMuted, setMusicMuted] = useState(false);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [chatThreadOpen, setChatThreadOpen] = useState(false);

  const tabRef = useRef<TabKey>(tab);
  tabRef.current = tab;
  const tabHistoryRef = useRef<TabKey[]>([]);
  const navigatingBackRef = useRef(false);
  const prevTrackedTabRef = useRef<TabKey>(tab);
  const openChatThreadRef = useRef<string | null>(null);
  const watchedUserIdRef = useRef<string | null>(null);
  const seenMessageIdsRef = useRef<Set<string> | null>(null);
  const seenNotifIdsRef = useRef<Set<string> | null>(null);
  const dismissedCallIdsRef = useRef<Map<string, number>>(new Map());

  // Track user-initiated tab transitions for mobile hardware Back button history
  useEffect(() => {
    if (tab !== 'chat') setChatThreadOpen(false);
    if (prevTrackedTabRef.current === tab) return;
    const prev = prevTrackedTabRef.current;
    prevTrackedTabRef.current = tab;
    if (navigatingBackRef.current) {
      navigatingBackRef.current = false;
      return;
    }
    const hist = tabHistoryRef.current;
    if (hist[hist.length - 1] !== prev) {
      hist.push(prev);
      if (hist.length > 12) hist.shift();
    }
  }, [tab]);

  const scheduleNavHide = (delayMs = 3000) => {
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
    }
    navTimerRef.current = window.setTimeout(() => {
      setNavVisible(false);
    }, delayMs);
  };

  const revealNav = () => {
    setNavVisible(true);
    scheduleNavHide(3400);
  };

  useEffect(() => {
    scheduleNavHide(2600);
    const unlockHandler = () => unlockNotificationAudio();
    window.addEventListener('pointerdown', unlockHandler, { passive: true });
    return () => {
      if (navTimerRef.current !== null) window.clearTimeout(navTimerRef.current);
      window.removeEventListener('pointerdown', unlockHandler);
    };
  }, []);

  // Cortina de privacidade automática quando o usuário alterna de aba/app
  useEffect(() => {
    if (!user?.settings?.privacyScreenBlur) {
      setScreenVeiled(false);
      return;
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        setScreenVeiled(true);
      }
    };
    const onBlur = () => {
      setScreenVeiled(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
    };
  }, [user?.settings?.privacyScreenBlur]);

  const [recoveryOpen, setRecoveryOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.location.hash.includes('type=recovery') ||
      window.location.search.includes('type=recovery')
    );
  });
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');
  const [recoveryShowPass, setRecoveryShowPass] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);

  const [storyViewer, setStoryViewer] = useState<{
    open: boolean;
    items: StoryItem[];
    index: number;
    title?: string;
    highlightId?: string | null;
  }>({ open: false, items: [], index: 0, highlightId: null });

  const refreshAll = () => {
    setAccounts(getAccounts());
    setUser(getCurrentUser());
    setPosts(getPosts());
    setStories(getStories());
    setHighlights(getHighlights());
    setChats(getChats());
    setChatNotes(getChatNotes());
    setReports(getReports());
    setRequests(getCommunityRequests());
    setSentinelaAlerts(getSentinelaAlerts());
    setNotifications(getNotifications(getCurrentUserId() ?? undefined));
    setLoginActivity(getLoginActivity());
  };

  useEffect(() => {
    let active = true;
    let syncTimer: number | null = null;

    void hydratePostsFromMediaVault().then((restored) => {
      if (restored && active) setPosts(getPosts());
    });

    const syncNow = async () => {
      try {
        const sessionUser = await restoreCloudSession();
        await bootstrapFromCloud();
        if (!active) return;
        if (sessionUser) {
          const currentId = getCurrentUserId();
          const vaultAccounts = getDeviceVaultAccounts();
          const preserveSwitched = Boolean(
            (getReturnOwnerId() && currentId && isOfficialAccountId(currentId)) ||
              (currentId && vaultAccounts.some((v) => v.userId === currentId))
          );
          upsertSyncedAccount(sessionUser, { setAsCurrent: !preserveSwitched });
        }
        await hydratePostsFromMediaVault();
        if (active) refreshAll();
      } catch (err) {
        if (err instanceof CloudAuthError && err.code === 'ACCOUNT_DELETED') {
          if (!active) return;
          setCurrentUserId(null);
          setUser(null);
          setAccountDeletedNotice(err.message || 'Sua conta foi excluída permanentemente pela administração.');
          refreshAll();
        }
      }
    };
    void syncNow();

    const unsubDeleted = onAccountDeletedByAdmin((reason) => {
      if (!active) return;
      setOwnerPanelOpen(false);
      setAccountSwitcherOpen(false);
      setCommentPostId(null);
      setPhotoPostId(null);
      setInspectingCommentAuthorState(null);
      setAppLocked(false);
      setCurrentUserId(null);
      setUser(null);
      setAccountDeletedNotice(reason || 'Sua conta foi excluída permanentemente pela administração.');
      refreshAll();
    });

    const handleChatsUpdated = () => {
      if (active) setChats(getChats());
    };
    window.addEventListener('synq:chats-updated', handleChatsUpdated);

    const authSub = supabase?.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (session?.access_token) {
        setSupabaseAuthToken(session.access_token);
      }
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryOpen(true);
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        if (session?.user && session.access_token) {
          const current = getAccounts().find((a) => a.id === session.user.id);
          if (current) {
            upsertDeviceVaultEntry(current, {
              accessToken: session.access_token,
              refreshToken: session.refresh_token || undefined,
            });
          }
          void syncOwnE2eePublicKey(session.user.id);
        }
        void bootstrapFromCloud().then(() => {
          if (active) refreshAll();
        });
      } else if (event === 'SIGNED_OUT') {
        setSupabaseAuthToken(null);
      }
    });

    const handleRealtimeDelta = (delta: CloudDeltaEvent) => {
      if (!active) return;
      if (delta.type === 'chat_message_delta') {
        const changed = applyIncomingChatMessageDelta({
          chatId: delta.chatId,
          message: delta.message,
          threadMeta: delta.threadMeta,
          currentUserId: getCurrentUserId() ?? undefined,
          activeOpenChatId: openChatThreadRef.current,
        });
        if (changed) {
          setChats(getChats());
        }
      } else if (delta.type === 'profile_badge_delta') {
        const changed = applyProfileBadgeDelta(delta.userId, delta.badgeTier);
        if (changed) {
          setAccounts(getAccounts());
          setUser(getCurrentUser());
          setPosts(getPosts());
          setStories(getStories());
        }
      }
    };

    const disconnect = connectCloudSocket((scope) => {
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(() => {
        syncTimer = null;
        if (scope === 'chats') {
          void syncChatsFromCloud().then((changed) => {
            if (active && changed) setChats(getChats());
          });
          return;
        }
        if (scope === 'profiles') {
          void syncProfilesFromCloud().then((changed) => {
            if (active && changed) refreshAll();
          });
          return;
        }
        void bootstrapFromCloud()
          .then(() => hydratePostsFromMediaVault())
          .then(() => {
            if (active) refreshAll();
          });
      }, 180);
    }, handleRealtimeDelta);

    let lastFocusSyncAt = 0;
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return;
      reconnectCloudRealtime();
      const now = Date.now();
      if (now - lastFocusSyncAt < 2500) return;
      lastFocusSyncAt = now;
      void syncChatsFromCloud().then((changed) => {
        if (active && changed) setChats(getChats());
      });
      void bootstrapFromCloud()
        .then(() => hydratePostsFromMediaVault())
        .then(() => {
          if (active) refreshAll();
        });
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('online', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      active = false;
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      window.removeEventListener('synq:chats-updated', handleChatsUpdated);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      unsubDeleted();
      authSub?.data.subscription.unsubscribe();
      disconnect();
    };
  }, []);

  // Mobile / Android hardware Back button interception: close overlays, sub-views, or return tab history before exiting
  const backStateRef = useRef({
    user,
    appLocked,
    legalOpen,
    recoveryOpen,
    ownerPanelOpen,
    settingsOpen,
    reportTarget,
    storyViewerOpen: storyViewer.open,
    inspectingAuthor: Boolean(inspectingCommentAuthorState),
    commentPostId,
    photoPostId,
    composerOpen,
    editProfileOpen,
    accountSwitcherOpen,
    connectionsOpen,
    bioMusicPickerOpen,
    storyComposerOpen,
    highlightComposerOpen,
    qrShareOpen,
    notificationsOpen,
    nowPlayingOpen,
    hasIncomingCall: Boolean(incomingCall),
    hasActiveCall: Boolean(activeCall),
  });
  backStateRef.current = {
    user,
    appLocked,
    legalOpen,
    recoveryOpen,
    ownerPanelOpen,
    settingsOpen,
    reportTarget,
    storyViewerOpen: storyViewer.open,
    inspectingAuthor: Boolean(inspectingCommentAuthorState),
    commentPostId,
    photoPostId,
    composerOpen,
    editProfileOpen,
    accountSwitcherOpen,
    connectionsOpen,
    bioMusicPickerOpen,
    storyComposerOpen,
    highlightComposerOpen,
    qrShareOpen,
    notificationsOpen,
    nowPlayingOpen,
    hasIncomingCall: Boolean(incomingCall),
    hasActiveCall: Boolean(activeCall),
  };

  useEffect(() => {
    const pushGuard = () => {
      try {
        const st = window.history.state as { synqGuard?: boolean } | null;
        if (!st?.synqGuard) {
          window.history.pushState({ synqGuard: true }, '');
        }
      } catch {
        // ignore history API failures
      }
    };

    pushGuard();

    const handlePopState = () => {
      const s = backStateRef.current;

      if (s.legalOpen) {
        setLegalOpen(false);
        pushGuard();
        return;
      }

      if (!s.user || s.appLocked) {
        const ev = new CustomEvent('synq:back', { cancelable: true });
        if (!window.dispatchEvent(ev)) {
          pushGuard();
        }
        return;
      }

      if (s.hasIncomingCall) {
        setIncomingCall(null);
        pushGuard();
        return;
      }

      if (s.hasActiveCall) {
        pushGuard();
        return;
      }

      if (s.nowPlayingOpen) {
        setNowPlayingOpen(false);
        pushGuard();
        return;
      }

      if (s.recoveryOpen) {
        setRecoveryOpen(false);
        pushGuard();
        return;
      }
      if (s.ownerPanelOpen) {
        setOwnerPanelOpen(false);
        pushGuard();
        return;
      }
      if (s.settingsOpen) {
        setSettingsOpen(false);
        pushGuard();
        return;
      }
      if (s.reportTarget) {
        setReportTarget(null);
        pushGuard();
        return;
      }
      if (s.storyViewerOpen) {
        setStoryViewer((sv) => ({ ...sv, open: false }));
        pushGuard();
        return;
      }
      if (s.inspectingAuthor) {
        setInspectingCommentAuthorState(null);
        pushGuard();
        return;
      }
      if (s.commentPostId) {
        setCommentPostId(null);
        pushGuard();
        return;
      }
      if (s.photoPostId) {
        setPhotoPostId(null);
        pushGuard();
        return;
      }
      if (s.composerOpen) {
        setComposerOpen(false);
        pushGuard();
        return;
      }
      if (s.editProfileOpen) {
        setEditProfileOpen(false);
        pushGuard();
        return;
      }
      if (s.accountSwitcherOpen) {
        setAccountSwitcherOpen(false);
        pushGuard();
        return;
      }
      if (s.connectionsOpen) {
        setConnectionsOpen(false);
        pushGuard();
        return;
      }
      if (s.bioMusicPickerOpen) {
        setBioMusicPickerOpen(false);
        pushGuard();
        return;
      }
      if (s.storyComposerOpen) {
        setStoryComposerOpen(false);
        pushGuard();
        return;
      }
      if (s.highlightComposerOpen) {
        setHighlightComposerOpen(false);
        pushGuard();
        return;
      }
      if (s.qrShareOpen) {
        setQrShareOpen(false);
        pushGuard();
        return;
      }
      if (s.notificationsOpen) {
        setNotificationsOpen(false);
        pushGuard();
        return;
      }

      // Ask active tab views (Chat thread, Profile settings/external link, Feed modal)
      const viewEv = new CustomEvent('synq:back', { cancelable: true });
      if (!window.dispatchEvent(viewEv)) {
        pushGuard();
        return;
      }

      // Pop tab history or step back to Feed before exiting
      if (tabHistoryRef.current.length > 0) {
        const prevTab = tabHistoryRef.current.pop()!;
        navigatingBackRef.current = true;
        setTab(prevTab);
        pushGuard();
        return;
      }

      if (tabRef.current !== 'feed') {
        navigatingBackRef.current = true;
        setTab('feed');
        pushGuard();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Unlock notification audio & guarantee local E2EE keypair is published for active account (zero polling)
  useEffect(() => {
    const cleanupAudioUnlock = installNotificationAudioUnlockListeners();
    if (user?.id) {
      void syncOwnE2eePublicKey(user.id);
    }
    return () => {
      cleanupAudioUnlock();
    };
  }, [user?.id]);

  // Global listener for incoming WebRTC voice / video calls via Supabase Realtime broadcast
  useEffect(() => {
    if (!user?.id || user.suspended || user.banned) return;

    const unsub = subscribeCallInbox(user.id, (sig) => {
      if (sig.fromId === user.id) return;

      if (sig.type === 'call:invite') {
        const now = Date.now();
        for (const [cid, dismissedAt] of dismissedCallIdsRef.current.entries()) {
          if (now - dismissedAt > 25_000) dismissedCallIdsRef.current.delete(cid);
        }
        if (dismissedCallIdsRef.current.has(sig.callId)) {
          return;
        }
        const currentCallId = activeCallIdRef.current;
        if (currentCallId && currentCallId !== sig.callId) {
          void sendCallSignal(
            { callId: sig.callId, inboxUserId: sig.fromId },
            {
              type: 'call:reject',
              callId: sig.callId,
              fromId: user.id,
              toId: sig.fromId,
              reason: 'busy',
            }
          );
          return;
        }
        if (currentCallId === sig.callId) return;

        setIncomingCall((prev) => {
          if (prev?.callId === sig.callId) return prev;
          return {
            callId: sig.callId,
            fromId: sig.fromId,
            fromName: sig.fromName || 'Usuário',
            fromAvatar: sig.fromAvatar,
            video: Boolean(sig.video),
            chatId: sig.chatId,
          };
        });

        void sendCallSignal(
          { callId: sig.callId },
          {
            type: 'call:ringing',
            callId: sig.callId,
            fromId: user.id,
            toId: sig.fromId,
          }
        );
      } else if (sig.type === 'call:end') {
        dismissedCallIdsRef.current.set(sig.callId, Date.now());
        setIncomingCall((prev) => (prev && prev.callId === sig.callId ? null : prev));
      }
    });

    return () => {
      unsub();
    };
  }, [user?.id, user?.suspended, user?.banned]);

  // Ringtone, vibration & device alert while an incoming call modal is ringing
  useEffect(() => {
    if (!incomingCall) return;
    const soundEnabled = user?.settings?.soundEffects !== false;
    const stopRingtone = startIncomingCallRingtone({ soundEnabled });

    if (user?.settings?.pushNotifications !== false) {
      void showDeviceNotification({
        title: incomingCall.video ? 'Chamada de vídeo recebida' : 'Chamada de voz recebida',
        body: `${incomingCall.fromName} está ligando para você no ${getBrandName()}.`,
        tag: `call-${incomingCall.callId}`,
        icon: incomingCall.fromAvatar,
        requireInteraction: true,
        onClick: () => {
          window.focus();
        },
      });
    }

    return () => {
      stopRingtone();
    };
  }, [incomingCall?.callId, user?.settings?.soundEffects, user?.settings?.pushNotifications]);

  // Trigger real device notifications & subtle chime when new DMs or alerts arrive
  useEffect(() => {
    if (!user?.id) {
      watchedUserIdRef.current = null;
      seenMessageIdsRef.current = null;
      seenNotifIdsRef.current = null;
      return;
    }

    if (watchedUserIdRef.current !== user.id) {
      watchedUserIdRef.current = user.id;
      seenMessageIdsRef.current = new Set(
        chats.flatMap((c) => (Array.isArray(c.messages) ? c.messages.map((m) => m.id) : []))
      );
      seenNotifIdsRef.current = new Set(notifications.map((n) => n.id));
      return;
    }

    const pushEnabled = user.settings?.pushNotifications !== false;
    const soundEnabled = user.settings?.soundEffects !== false;
    const showPreviews = user.settings?.messagePreviews !== false;
    const now = Date.now();

    if (seenMessageIdsRef.current) {
      const newlyArrived: Array<{ chat: ChatThread; text: string; senderName: string; hasMedia: boolean }> = [];
      for (const c of chats) {
        const msgs = Array.isArray(c.messages) ? c.messages : [];
        for (const m of msgs) {
          if (seenMessageIdsRef.current.has(m.id)) continue;
          seenMessageIdsRef.current.add(m.id);
          if (m.senderId === user.id || c.muted || c.blocked) continue;
          if (now - (m.createdAt || 0) > 180_000) continue;
          newlyArrived.push({
            chat: c,
            text: m.text,
            senderName: c.customNickname || m.senderName || c.peerName,
            hasMedia: Boolean(m.media),
          });
        }
      }

      if (newlyArrived.length > 0) {
        const latest = newlyArrived[newlyArrived.length - 1];
        const viewingSameThread =
          tabRef.current === 'chat' &&
          openChatThreadRef.current === latest.chat.id &&
          document.visibilityState === 'visible';

        if (!viewingSameThread) {
          if (soundEnabled) playNotificationChime(true);
          if (pushEnabled) {
            const body = showPreviews
              ? latest.text || (latest.hasMedia ? 'Enviou uma mídia ou figurinha' : 'Nova mensagem')
              : 'Você recebeu uma nova mensagem.';
            void showDeviceNotification({
              title: latest.senderName,
              body,
              tag: `dm-${latest.chat.id}`,
              icon: latest.chat.peerAvatar,
              onClick: () => {
                setActiveChatId(latest.chat.id);
                setTab('chat');
              },
            });
          }
        }
      }
    }

    if (seenNotifIdsRef.current) {
      const freshNotifs: NotificationItem[] = [];
      for (const n of notifications) {
        if (seenNotifIdsRef.current.has(n.id)) continue;
        seenNotifIdsRef.current.add(n.id);
        if (n.read || n.actorId === user.id) continue;
        if (now - (n.createdAt || 0) > 180_000) continue;
        freshNotifs.push(n);
      }
      if (freshNotifs.length > 0) {
        const latest = freshNotifs[0];
        if (soundEnabled) playNotificationChime(false);
        if (pushEnabled) {
          void showDeviceNotification({
            title: getBrandName(),
            body: `${latest.actorHandle} ${latest.text}`,
            tag: `notif-${latest.id}`,
            onClick: () => setNotificationsOpen(true),
          });
        }
      }
    }
  }, [
    user?.id,
    user?.settings?.pushNotifications,
    user?.settings?.soundEffects,
    user?.settings?.messagePreviews,
    chats,
    notifications,
  ]);

  const fetchLiveCrypto = async () => {
    setCryptoLoading(true);
    setCryptoError('');
    try {
      let fetchedAssets: CryptoAsset[] = [];
      let fetchedAt = Date.now();
      let apiErrorMsg = '';

      try {
        const res = await fetch('/api/crypto/markets');
        const rawText = await res.text();
        const trimmed = rawText.trim();
        const isHtml = /^<!doctype\s+html|^<html[\s>]/i.test(trimmed);
        if (trimmed && !isHtml) {
          const data = JSON.parse(trimmed) as {
            assets?: CryptoAsset[];
            updatedAt?: number;
            error?: string;
          };
          if (res.ok && Array.isArray(data.assets) && data.assets.length > 0) {
            fetchedAssets = data.assets;
            fetchedAt = data.updatedAt || Date.now();
          } else if (data.error) {
            apiErrorMsg = data.error;
          }
        }
      } catch {
        // Fallback below to direct public feeds
      }

      if (fetchedAssets.length === 0) {
        fetchedAssets = await fetchDirectLiveCryptoMarkets();
        fetchedAt = Date.now();
      }

      if (fetchedAssets.length === 0) {
        setCryptoError(apiErrorMsg || 'Cotações indisponíveis no momento.');
        return;
      }

      const starredSet = new Set(getStarredCryptoIds());
      const merged = fetchedAssets.map((asset) => ({
        ...asset,
        starred: starredSet.has(asset.id),
      }));
      saveCryptoAssets(merged);
      setCrypto(merged);
      setCryptoUpdatedAt(fetchedAt);
    } catch {
      setCryptoError('Sem conexão com o servidor de cotações.');
    } finally {
      setCryptoLoading(false);
    }
  };

  useEffect(() => {
    void fetchLiveCrypto();
    const timer = window.setInterval(() => {
      void fetchLiveCrypto();
    }, 45_000);
    return () => clearInterval(timer);
  }, []);

  // Poll Spotify real-time playback when connected via OAuth
  useEffect(() => {
    if (!user) return;
    const hasToken = Boolean(getStoredSpotifyToken());
    if (!hasToken) return;

    let cancelled = false;
    const syncSpotify = async () => {
      try {
        const live = await fetchSpotifyProfileAndPlaying();
        if (cancelled || !live) return;
        const nextActivity = live.track ?? EMPTY_SPOTIFY_ACTIVITY;
        const baseConns = user.connections?.length ? user.connections : DEFAULT_CONNECTIONS;
        const prevSpot = user.spotifyActivity || EMPTY_SPOTIFY_ACTIVITY;
        const prevConn = baseConns.find((c) => c.platform === 'spotify');

        const changed =
          !prevConn?.connected ||
          prevConn.username !== live.connectedUser.displayName ||
          prevSpot.active !== nextActivity.active ||
          prevSpot.title !== nextActivity.title ||
          prevSpot.artist !== nextActivity.artist;

        if (changed) {
          const nextConns = baseConns.map((c) =>
            c.platform === 'spotify'
              ? {
                  ...c,
                  connected: true,
                  username: live.connectedUser.displayName || c.username,
                }
              : c
          );
          const updated = updateUser(user.id, {
            connections: nextConns,
            spotifyActivity: nextActivity,
          });
          if (updated && !cancelled) {
            setUser(updated);
            setAccounts(getAccounts());
          }
        }
      } catch {
        // ignore transient Spotify errors
      }
    };

    void syncSpotify();
    const timer = window.setInterval(() => {
      void syncSpotify();
    }, 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user?.id, user?.spotifyActivity?.title, user?.spotifyActivity?.active]);

  // Auto-lock after inactivity when appLockTimeoutSec > 0
  useEffect(() => {
    const timeoutSec = user?.settings?.appLockTimeoutSec ?? 0;
    const lockActive = Boolean(user?.settings?.appLockEnabled && user.security?.pinHash);
    if (!user || !lockActive || timeoutSec === 0 || appLocked) return;

    let timer = window.setTimeout(() => setAppLocked(true), timeoutSec * 1000);
    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setAppLocked(true), timeoutSec * 1000);
    };
    window.addEventListener('pointerdown', resetTimer, { passive: true });
    window.addEventListener('keydown', resetTimer, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', resetTimer);
      window.removeEventListener('keydown', resetTimer);
    };
  }, [user?.id, user?.settings?.appLockEnabled, user?.settings?.appLockTimeoutSec, user?.security?.pinHash, appLocked]);

  useEffect(() => {
    setChatCryptoUnlocked(false);
    setTabPinDraft('');
    setTabPinError('');
  }, [user?.id, user?.settings?.protectChatCryptoWithPin]);

  useEffect(() => {
    if (user?.id) {
      applyDocumentTheme(user.settings?.themeMode ?? 'light');
    } else {
      applyDocumentTheme(getStoredThemeMode());
    }
  }, [user?.id, user?.settings?.themeMode]);

  // Pause global music when entering Takes video stage or an active WebRTC call
  useEffect(() => {
    if ((tab === 'reels' || Boolean(activeCall)) && musicPlaying) {
      audioRef.current?.pause();
      setMusicPlaying(false);
    }
  }, [tab, activeCall, musicPlaying]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = musicMuted;
  }, [musicMuted]);

  const startCatalogTrack = (track: CatalogTrack, queueList?: CatalogTrack[]) => {
    if (queueList && queueList.length > 0) {
      setMusicQueue(queueList);
    } else if (!musicQueue.some((q) => q.id === track.id)) {
      setMusicQueue((prev) => [track, ...prev]);
    }
    setCurrentTrack(track);
    setRecentTracks(recordRecentPlayedTrack(track));
    setMusicProgressSec(0);
    setMusicDurationSec(track.durationSec || 30);

    const el = audioRef.current;
    if (el) {
      if (el.src !== track.audioUrl) {
        el.src = track.audioUrl;
      }
      el.currentTime = 0;
      el.play()
        .then(() => setMusicPlaying(true))
        .catch(() => setMusicPlaying(false));
    }
  };

  const toggleCatalogPlayPause = () => {
    const el = audioRef.current;
    if (!el || !currentTrack) return;
    if (el.paused) {
      if (!el.src) el.src = currentTrack.audioUrl;
      el.play()
        .then(() => setMusicPlaying(true))
        .catch(() => setMusicPlaying(false));
    } else {
      el.pause();
      setMusicPlaying(false);
    }
  };

  const stepCatalogTrack = (dir: 1 | -1) => {
    if (!currentTrack || musicQueue.length === 0) return;
    if (musicRepeat === 'one' && dir === 1) {
      const el = audioRef.current;
      if (el) {
        el.currentTime = 0;
        void el.play().then(() => setMusicPlaying(true)).catch(() => undefined);
      }
      return;
    }
    if (musicShuffle && musicQueue.length > 1) {
      const candidates = musicQueue.filter((t) => t.id !== currentTrack.id);
      const next = candidates[Math.floor(Math.random() * candidates.length)] || musicQueue[0];
      startCatalogTrack(next);
      return;
    }
    const idx = musicQueue.findIndex((t) => t.id === currentTrack.id);
    const baseIdx = idx >= 0 ? idx : 0;
    const nextIdx = (baseIdx + dir + musicQueue.length) % musicQueue.length;
    if (dir === 1 && baseIdx === musicQueue.length - 1 && musicRepeat === 'off') {
      setMusicPlaying(false);
      return;
    }
    startCatalogTrack(musicQueue[nextIdx]);
  };

  const handleLogout = () => {
    const loggedOutUserId = user?.id;
    setOwnerPanelOpen(false);
    setSettingsOpen(false);
    setAccountSwitcherOpen(false);
    setCommentPostId(null);
    setPhotoPostId(null);
    setInspectingCommentAuthorState(null);
    setAppLocked(false);
    setChatCryptoUnlocked(false);
    setCurrentUserId(null);
    setUser(null);
    void cloudLogout(loggedOutUserId);
  };

  const handleSaveRecoveredPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError('');
    if (recoveryPassword.trim().length < 6) {
      setRecoveryError('A nova senha precisa ter pelo menos 6 caracteres.');
      return;
    }
    if (recoveryPassword.trim() !== recoveryConfirm.trim()) {
      setRecoveryError('As senhas digitadas não coincidem.');
      return;
    }
    setRecoveryBusy(true);
    try {
      const updated = await cloudUpdatePassword(recoveryPassword.trim());
      if (updated) {
        const synced = upsertSyncedAccount(updated);
        setUser(synced);
      }
      setRecoveryOpen(false);
      setRecoveryPassword('');
      setRecoveryConfirm('');
      if (window.location.hash.includes('type=recovery')) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      refreshAll();
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Erro ao atualizar sua senha.');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const recoveryModalEl = recoveryOpen ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-6 backdrop-blur-sm">
      <form
        onSubmit={handleSaveRecoveredPassword}
        className="w-full max-w-sm space-y-4 rounded-3xl bg-surface-1 p-6 text-text shadow-2xl hairline"
      >
        <div>
          <h2 className="text-lg font-bold text-text">Definir nova senha</h2>
          <p className="mt-1 text-xs leading-relaxed text-text-2">
            Escolha uma nova senha com pelo menos 6 caracteres para acessar sua conta.
          </p>
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl bg-surface-2 px-4 py-3 hairline focus-within:border-accent/50">
            <Lock size={15} strokeWidth={1.5} className="shrink-0 text-text-3" />
            <input
              type={recoveryShowPass ? 'text' : 'password'}
              value={recoveryPassword}
              onChange={(e) => setRecoveryPassword(e.target.value)}
              placeholder="Nova senha (mín. 6 caracteres)"
              autoComplete="new-password"
              className="w-full bg-transparent text-sm text-text outline-none placeholder:text-text-3"
            />
            <button
              type="button"
              onClick={() => setRecoveryShowPass((v) => !v)}
              aria-label={recoveryShowPass ? 'Ocultar senha' : 'Mostrar senha'}
              className="shrink-0 text-text-3 hover:text-text"
            >
              {recoveryShowPass ? <EyeOff size={16} strokeWidth={1.5} /> : <Eye size={16} strokeWidth={1.5} />}
            </button>
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-surface-2 px-4 py-3 hairline focus-within:border-accent/50">
            <Lock size={15} strokeWidth={1.5} className="shrink-0 text-text-3" />
            <input
              type={recoveryShowPass ? 'text' : 'password'}
              value={recoveryConfirm}
              onChange={(e) => setRecoveryConfirm(e.target.value)}
              placeholder="Confirmar nova senha"
              autoComplete="new-password"
              className="w-full bg-transparent text-sm text-text outline-none placeholder:text-text-3"
            />
          </div>
        </div>

        {recoveryError && <p className="text-xs text-down">{recoveryError}</p>}

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={recoveryBusy}
            onClick={() => {
              setRecoveryOpen(false);
              setRecoveryError('');
            }}
            className="liquid-glass-btn min-h-[44px] flex-1 rounded-full text-xs font-semibold text-text-2 hover:text-text"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={recoveryBusy}
            className="liquid-glass-light min-h-[44px] flex-1 rounded-full text-xs font-semibold disabled:opacity-50"
          >
            {recoveryBusy ? 'Salvando…' : 'Salvar Senha'}
          </button>
        </div>
      </form>
    </div>
  ) : null;

  const cookieBannerEl =
    introDone && !cookiePrefs ? (
      <div
        role="region"
        aria-label="Aviso de cookies e privacidade"
        className="liquid-glass fixed bottom-3 left-1/2 z-[90] flex w-[calc(100%-1.5rem)] max-w-lg -translate-x-1/2 items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2.5 shadow-2xl"
      >
        <p className="min-w-0 flex-1 text-[11px] leading-snug text-text-2">
          Usamos cookies essenciais (GESTOR OF / M2 DIGITAN).{' '}
          <button
            type="button"
            onClick={() => setLegalOpen(true)}
            className="font-semibold text-accent underline underline-offset-2"
          >
            Configurar
          </button>
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setCookiePrefs(
                saveCookiePreferences({ analytics: false, thirdPartyEmbeds: true })
              )
            }
            className="liquid-glass-btn min-h-[34px] rounded-xl px-2.5 text-[11px] font-semibold"
          >
            Essenciais
          </button>
          <button
            type="button"
            onClick={() =>
              setCookiePrefs(
                saveCookiePreferences({ analytics: true, thirdPartyEmbeds: true })
              )
            }
            className="liquid-glass-accent min-h-[34px] rounded-xl px-3 text-[11px] font-bold text-[#FFFFFF]"
          >
            Aceitar
          </button>
        </div>
      </div>
    ) : null;

  // Login screen (zero fake accounts, zero PINs)
  if (!user) {
    return (
      <div className="min-h-dvh bg-bg text-text">
        {!introDone && <AppIntroOverlay onFinish={() => setIntroDone(true)} />}
        <LoginView
          externalNotice={accountDeletedNotice}
          initialIdentifier={initialLoginIdentifier}
          onOpenLegal={() => setLegalOpen(true)}
          onCancelReturn={
            returnUserBeforeAddLogin
              ? () => {
                  const restored = returnUserBeforeAddLogin;
                  setReturnUserBeforeAddLogin(null);
                  setCurrentUserId(restored.id);
                  setUser(restored);
                  refreshAll();
                }
              : undefined
          }
          onSuccess={(u) => {
            setReturnUserBeforeAddLogin(null);
            setAccountDeletedNotice('');
            setInitialLoginIdentifier('');
            setUser(u);
            setAppLocked(Boolean(u.settings?.appLockEnabled && u.security?.pinHash));
            refreshAll();
          }}
        />
        <LegalComplianceModal
          open={legalOpen}
          onClose={() => setLegalOpen(false)}
          onPreferencesSaved={(prefs) => setCookiePrefs(prefs)}
        />
        {cookieBannerEl}
        {recoveryModalEl}
      </div>
    );
  }

  if (appLocked && user.settings?.appLockEnabled && user.security?.pinHash) {
    return (
      <AppLockScreen
        user={user}
        onUnlocked={() => {
          setAppLocked(false);
          refreshAll();
        }}
        onLogout={handleLogout}
      />
    );
  }

  const ownerPanelEl = canModerateUsers(user) ? (
    <OwnerPanelSheet
      open={ownerPanelOpen}
      onClose={() => setOwnerPanelOpen(false)}
      currentUser={user}
      accounts={accounts}
      reports={reports}
      requests={requests}
      sentinelaAlerts={sentinelaAlerts}
      onRefresh={refreshAll}
      onSwitchedAccount={(switched) => {
        setUser(switched);
        refreshAll();
      }}
    />
  ) : null;

  // Suspended / Banned Account Screen (Zero admin triggers exposed here)
  if (user.suspended || user.banned) {
    const isBanned = Boolean(user.banned);
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center bg-bg px-6 text-center text-text">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-down/15 text-down">
          <Ban size={28} strokeWidth={1.4} />
        </div>
        <h1 className="mt-4 text-xl font-bold text-text">
          {isBanned ? 'Conta Banida Permanentemente' : 'Conta Suspensa'}
        </h1>
        <p className="mt-2 text-sm text-text-2">
          {user.handle}{' '}
          {isBanned
            ? `foi banida da plataforma ${getBrandName()}.`
            : `foi suspensa temporariamente pela administração do ${getBrandName()}.`}
        </p>
        {user.suspendedReason && (
          <p className="mt-2 rounded-xl bg-surface-1 px-4 py-2 text-xs text-text-3 hairline">
            Motivo: {user.suspendedReason}
          </p>
        )}
        <div className="mt-6 flex w-full flex-col gap-2.5">
          <button
            type="button"
            onClick={handleLogout}
            className="liquid-glass-light flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full text-sm font-semibold"
          >
            <LogOut size={16} strokeWidth={1.5} />
            Voltar ao Login
          </button>
        </div>
      </div>
    );
  }

  const accountLookup = new Map(accounts.map((a) => [a.id, a]));
  const founderSeeAll = canModerateUsers(user);
  const reels = posts.filter((p) => {
    if (p.kind !== 'reel' && p.media?.kind !== 'video') return false;
    const author = accountLookup.get(p.authorId);
    if ((author?.suspended || author?.banned) && !founderSeeAll) return false;
    if (
      author?.settings?.privateAccount &&
      p.authorId !== user.id &&
      !user.followingList.includes(p.authorId) &&
      !isFounderUser(user)
    ) {
      return false;
    }
    return true;
  });
  const commentPost = posts.find((p) => p.id === commentPostId) ?? null;
  const photoPost = posts.find((p) => p.id === photoPostId) ?? null;
  const inspectingCommentAuthor = inspectingCommentAuthorState
    ? accounts.find(
        (a) =>
          a.id === inspectingCommentAuthorState.id ||
          a.handle.toLowerCase() === inspectingCommentAuthorState.handle.toLowerCase()
      ) ?? inspectingCommentAuthorState
    : null;
  const unreadTotal = chats.reduce((acc, c) => acc + c.unread, 0);
  const unreadNotifs = notifications.filter((n) => !n.read).length;

  const handleToggleLike = (postId: string) => {
    setPosts(togglePostLike(postId, user.id));
  };

  const handleToggleSave = (postId: string) => {
    setPosts(togglePostSave(postId, user.id));
  };

  const handleDeletePost = (postId: string) => {
    setPosts(deletePost(postId));
  };

  const handleToggleFollow = (targetUserId: string) => {
    toggleFollowUser(user.id, targetUserId);
    refreshAll();
  };

  const handleOpenReel = (reelId: string) => {
    setTargetReelId(reelId);
    setTab('reels');
  };

  const handleSendChat = (chatId: string, text: string, media?: PreparedMedia) => {
    setChats(sendChatMessage(chatId, user.id, user.name, text, media));
  };

  const handleMarkChatRead = (chatId: string) => {
    setChats(markChatRead(chatId));
  };

  const handleToggleCryptoStar = (id: string) => {
    setCrypto(toggleCryptoStar(id));
  };

  return (
    <div className="min-h-dvh bg-bg text-text md:flex">
      {!introDone && (
        <AppIntroOverlay
          reducedMotion={Boolean(user?.settings?.reducedMotion)}
          onFinish={() => setIntroDone(true)}
        />
      )}
      {/* Desktop / Tablet Sidebar Navigation */}
      <aside
        aria-label="Navegação lateral"
        className="hidden md:sticky md:top-0 md:flex md:h-dvh md:w-60 md:shrink-0 md:flex-col md:justify-between md:gap-2.5 md:border-r md:border-hairline md:bg-surface-1/85 md:backdrop-blur-xl md:px-3 md:py-4 lg:w-64"
      >
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-0.5">
          <div className="flex items-center gap-2.5 px-2.5">
            <img
              src={APP_LOGO}
              alt={getBrandName()}
              className="h-8 w-8 rounded-xl bg-surface-2 object-cover hairline"
            />
            <span className="text-lg font-bold tracking-tight text-text">{getBrandName()}</span>
          </div>

          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => setTab('feed')}
              className={`flex w-full items-center gap-3 rounded-full px-3 py-2 text-sm font-medium transition ${
                tab === 'feed'
                  ? 'liquid-glass-pill font-semibold text-text'
                  : 'text-text-2 hover:bg-surface-2/60 hover:text-text'
              }`}
            >
              <GlassNavIcon name="feed" size={24} active={tab === 'feed'} />
              <span>Feed</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setTargetReelId(null);
                setTab('reels');
              }}
              className={`flex w-full items-center gap-3 rounded-full px-3 py-2 text-sm font-medium transition ${
                tab === 'reels'
                  ? 'liquid-glass-pill font-semibold text-text'
                  : 'text-text-2 hover:bg-surface-2/60 hover:text-text'
              }`}
            >
              <GlassNavIcon name="takes" size={24} active={tab === 'reels'} />
              <span>Takes</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('music')}
              className={`flex w-full items-center gap-3 rounded-full px-3 py-2 text-sm font-medium transition ${
                tab === 'music'
                  ? 'liquid-glass-pill font-semibold text-text'
                  : 'text-text-2 hover:bg-surface-2/60 hover:text-text'
              }`}
            >
              <GlassNavIcon name="music" size={24} active={tab === 'music'} />
              <span>Músicas</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('chat')}
              className={`flex w-full items-center justify-between rounded-full px-3 py-2 text-sm font-medium transition ${
                tab === 'chat'
                  ? 'liquid-glass-pill font-semibold text-text'
                  : 'text-text-2 hover:bg-surface-2/60 hover:text-text'
              }`}
            >
              <span className="flex items-center gap-3">
                <GlassNavIcon name="chat" size={24} active={tab === 'chat'} />
                <span>Chat</span>
              </span>
              {unreadTotal > 0 && (
                <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-cta px-1.5 text-[11px] font-bold text-cta-text tabular-nums">
                  {unreadTotal}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setTab('crypto')}
              className={`flex w-full items-center gap-3 rounded-full px-3 py-2 text-sm font-medium transition ${
                tab === 'crypto'
                  ? 'liquid-glass-pill font-semibold text-text'
                  : 'text-text-2 hover:bg-surface-2/60 hover:text-text'
              }`}
            >
              <GlassNavIcon name="crypto" size={24} active={tab === 'crypto'} />
              <span>Cripto</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`flex w-full items-center gap-3 rounded-full px-3 py-2 text-sm font-medium transition ${
                tab === 'profile'
                  ? 'liquid-glass-pill font-semibold text-text'
                  : 'text-text-2 hover:bg-surface-2/60 hover:text-text'
              }`}
            >
              <GlassNavIcon name="profile" size={24} active={tab === 'profile'} />
              <span>Perfil</span>
            </button>

            <button
              type="button"
              onClick={() => setNotificationsOpen(true)}
              className={`flex w-full items-center justify-between rounded-full px-3 py-2 text-sm font-medium transition ${
                notificationsOpen
                  ? 'liquid-glass-pill font-semibold text-text'
                  : 'text-text-2 hover:bg-surface-2/60 hover:text-text'
              }`}
            >
              <span className="flex items-center gap-3">
                <GlassNavIcon name="notifications" size={24} active={notificationsOpen || unreadNotifs > 0} />
                <span>Notificações</span>
              </span>
              {unreadNotifs > 0 && (
                <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-up/15 px-1.5 text-[11px] font-bold text-up tabular-nums">
                  {unreadNotifs}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`flex w-full items-center gap-3 rounded-full px-3 py-2 text-sm font-medium transition ${
                settingsOpen
                  ? 'liquid-glass-pill font-semibold text-text'
                  : 'text-text-2 hover:bg-surface-2/60 hover:text-text'
              }`}
            >
              <GlassNavIcon name="settings" size={24} active={settingsOpen} />
              <span>Configurações</span>
            </button>

            {canModerateUsers(user) && (
              <button
                type="button"
                onClick={() => setOwnerPanelOpen(true)}
                className={`flex w-full items-center gap-3 rounded-full px-3 py-2 text-sm font-medium transition ${
                  ownerPanelOpen
                    ? 'liquid-glass-pill font-semibold text-amber-600 dark:text-amber-300'
                    : 'text-amber-700 dark:text-amber-300 hover:bg-surface-2/60'
                }`}
              >
                <GlassNavIcon name="moderation" size={24} active={ownerPanelOpen} />
                <span>Moderação</span>
              </button>
            )}
          </nav>

          <div className="space-y-2 border-t border-hairline pt-3">
            <button
              type="button"
              onClick={() => {
                setComposerKind('post');
                setComposerNiche('');
                setComposerOpen(true);
              }}
              className="liquid-glass-light flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold"
            >
              <AnimatedIcon icon={SquarePen} size={15} />
              <span>Criar publicação</span>
            </button>

            <button
              type="button"
              onClick={() => setStoryComposerOpen(true)}
              className="liquid-glass-btn flex w-full items-center justify-center gap-2 rounded-xl py-2 text-xs font-semibold"
            >
              <AnimatedIcon icon={Plus} size={14} className="text-accent" />
              <span>Novo Momento</span>
            </button>
          </div>
        </div>

        <div className="shrink-0 space-y-2 border-t border-hairline pt-2.5">
          {tab !== 'reels' && !activeCall && !incomingCall && (
            <SidebarMusicDock
              currentTrack={currentTrack}
              isPlaying={musicPlaying}
              progressSec={musicProgressSec}
              durationSec={musicDurationSec}
              onOpenNowPlaying={() => setNowPlayingOpen(true)}
              onTogglePlayPause={toggleCatalogPlayPause}
              onNext={() => stepCatalogTrack(1)}
              onClose={() => {
                audioRef.current?.pause();
                setMusicPlaying(false);
                setCurrentTrack(null);
                setNowPlayingOpen(false);
              }}
            />
          )}
          <div className="flex items-center gap-1.5 rounded-xl bg-surface-2/80 p-1.5 hairline">
            <div
              role="button"
              tabIndex={0}
              onClick={() => setTab('profile')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setTab('profile');
                }
              }}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition hover:bg-surface-3/60"
            >
              <Avatar name={user.name} src={user.avatar} size={34} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <span className="truncate text-xs font-semibold text-text">{user.name}</span>
                  <VerifiedBadge
                    tier={resolveBadgeTier(user)}
                    verified={user.verified}
                    isOfficial={user.isOfficial}
                    size={13}
                    holderHandle={user.handle}
                  />
                </div>
                <div className="truncate text-[11px] text-text-3">{user.handle}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAccountSwitcherOpen(true)}
              aria-label="Trocar de perfil"
              title="Trocar de perfil"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-3 transition hover:bg-surface-3/60 hover:text-text"
            >
              <AnimatedIcon icon={ArrowLeftRight} size={15} />
            </button>
          </div>
        </div>
      </aside>

      <div className="relative mx-auto min-h-dvh w-full max-w-md bg-bg sm:border-x sm:border-hairline md:mx-0 md:max-w-none md:min-w-0 md:flex-1 md:border-x-0">
        <main
          className="min-h-dvh"
          onPointerDown={() => {
            if (navVisible) setNavVisible(false);
          }}
        >
          {tab === 'feed' && (
            <div className="md:mx-auto md:min-h-dvh md:max-w-3xl lg:max-w-4xl md:border-x md:border-hairline">
            <FeedView
              user={user}
              accounts={accounts}
              posts={posts}
              stories={stories}
              unreadNotifications={unreadNotifs}
              onToggleLike={handleToggleLike}
              onToggleSave={handleToggleSave}
              onToggleFollow={handleToggleFollow}
              onStartDirectChat={(peer) => {
                const thread = createChatThread({ currentUserId: user.id, peer });
                refreshAll();
                setActiveChatId(thread.id);
                setTab('chat');
              }}
              onOpenComments={(p) => setCommentPostId(p.id)}
              onOpenPhotoPost={(p) => setPhotoPostId(p.id)}
              onDeletePost={handleDeletePost}
              onReport={(target) => setReportTarget(target)}
              onOpenComposer={(defaultKind = 'post', defaultNiche = '') => {
                setComposerKind(defaultKind);
                setComposerNiche(defaultNiche);
                setComposerOpen(true);
              }}
              onOpenStoryComposer={() => setStoryComposerOpen(true)}
              onOpenNotifications={() => setNotificationsOpen(true)}
              onOpenSettings={() => setSettingsOpen(true)}
              onViewStories={(items, index, title) =>
                setStoryViewer({ open: true, items, index, title, highlightId: null })
              }
              onOpenReel={handleOpenReel}
              onAccountsChanged={refreshAll}
            />
            </div>
          )}

          {tab === 'reels' && (
            <div className="md:mx-auto md:min-h-dvh md:max-w-md md:border-x md:border-hairline">
            <ReelsView
              user={user}
              accounts={accounts}
              reels={reels}
              initialReelId={targetReelId}
              onToggleLike={handleToggleLike}
              onToggleSave={handleToggleSave}
              onToggleFollow={handleToggleFollow}
              onOpenComments={(p) => setCommentPostId(p.id)}
              onOpenComposer={() => {
                setComposerKind('reel');
                setComposerOpen(true);
              }}
              onDeletePost={handleDeletePost}
              onReport={(target) => setReportTarget(target)}
              onInspectAuthor={(post) => {
                const found = accounts.find((a) => a.id === post.authorId);
                if (found) {
                  setInspectingCommentAuthorState(found);
                  return;
                }
                const fallback = buildNewUser({
                  id: post.authorId,
                  name: post.authorName,
                  handle: post.authorHandle,
                  isOfficial: post.isOfficial,
                });
                fallback.avatar = post.authorAvatar;
                fallback.verified = Boolean(post.authorVerified);
                fallback.badgeTier = post.authorBadgeTier ?? (post.authorVerified ? 'blue' : 'none');
                setInspectingCommentAuthorState(fallback);
              }}
            />
            </div>
          )}

          {tab === 'music' && (
            <div className="md:mx-auto md:min-h-dvh md:max-w-4xl md:border-x md:border-hairline">
              <MusicView
                user={user}
                currentTrack={currentTrack}
                isPlaying={musicPlaying}
                queue={musicQueue}
                recentTracks={recentTracks}
                onPlayTrack={(track, queueList) => startCatalogTrack(track, queueList)}
                onTogglePlayPause={toggleCatalogPlayPause}
                onAddToQueue={(track) => {
                  setMusicQueue((prev) =>
                    prev.some((t) => t.id === track.id) ? prev : [...prev, track]
                  );
                }}
                onSetBioSong={(bioTrack) => {
                  updateUser(user.id, { bioSong: bioTrack });
                  refreshAll();
                }}
                onOpenNowPlaying={() => setNowPlayingOpen(true)}
              />
            </div>
          )}

          {(tab === 'chat' || tab === 'crypto') &&
            Boolean(user.settings?.protectChatCryptoWithPin && user.security?.pinHash) &&
            !chatCryptoUnlocked && (
              <div className="flex min-h-[75dvh] items-center justify-center px-5 py-10">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!tabPinDraft.trim() || tabPinBusy) return;
                    setTabPinError('');
                    setTabPinBusy(true);
                    try {
                      const res = await verifyUserPin(user.id, tabPinDraft);
                      if (res.ok) {
                        setTabPinDraft('');
                        setChatCryptoUnlocked(true);
                      } else if (res.remainingSec) {
                        setTabPinError(`Muitas tentativas. Aguarde ${res.remainingSec}s.`);
                      } else {
                        setTabPinError('PIN incorreto. Tente novamente.');
                      }
                    } finally {
                      setTabPinBusy(false);
                    }
                  }}
                  className="liquid-glass w-full max-w-sm rounded-3xl p-6 text-center shadow-2xl"
                >
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/15 text-accent hairline">
                    <AnimatedIcon icon={Lock} variant="tap" size={24} className="text-accent" />
                  </div>
                  <h2 className="mt-4 text-base font-bold text-text">
                    {tab === 'chat' ? 'Chat protegido por PIN' : 'Cripto protegido por PIN'}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-text-3">
                    Digite seu PIN de 4 dígitos para liberar o acesso às abas Chat e Cripto.
                  </p>

                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    autoFocus
                    value={tabPinDraft}
                    onChange={(e) => {
                      setTabPinError('');
                      setTabPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4));
                    }}
                    placeholder="••••"
                    className="mt-4 w-full rounded-xl bg-surface-1 px-4 py-3 text-center font-mono text-lg tracking-[0.55em] text-text outline-none hairline placeholder:text-text-3"
                  />

                  {tabPinError && (
                    <p className="mt-2.5 text-xs font-medium text-down">{tabPinError}</p>
                  )}

                  <button
                    type="submit"
                    disabled={tabPinBusy || tabPinDraft.length < 4}
                    className="liquid-glass-light mt-4 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full text-xs font-semibold disabled:opacity-45"
                  >
                    {tabPinBusy ? 'Verificando…' : 'Desbloquear acesso'}
                  </button>
                </form>
              </div>
            )}

          {tab === 'chat' &&
            (!user.settings?.protectChatCryptoWithPin ||
              !user.security?.pinHash ||
              chatCryptoUnlocked) && (
            <ChatView
              user={user}
              accounts={accounts}
              chats={chats}
              chatNotes={chatNotes}
              requests={requests}
              onSendMessage={handleSendChat}
              onDeleteMessage={(chatId, msgId) => setChats(deleteChatMessage(chatId, msgId, user.id))}
              onMarkRead={handleMarkChatRead}
              onStartCall={(call) => setActiveCall(call)}
              onChatsChanged={refreshAll}
              onRequestsChanged={refreshAll}
              onReport={(target) => setReportTarget(target)}
              onInspectAccount={(acct) => setInspectingCommentAuthorState(acct)}
              onThreadActiveChange={(active, chatId) => {
                setChatThreadOpen(active);
                openChatThreadRef.current = active ? (chatId ?? null) : null;
                if (active) setNavVisible(false);
              }}
              initialChatId={activeChatId}
            />
          )}

          {tab === 'crypto' &&
            (!user.settings?.protectChatCryptoWithPin ||
              !user.security?.pinHash ||
              chatCryptoUnlocked) && (
            <div className="md:mx-auto md:min-h-dvh md:max-w-5xl">
              <CryptoView
                assets={crypto}
                loading={cryptoLoading}
                error={cryptoError}
                lastUpdated={cryptoUpdatedAt}
                onRefresh={() => void fetchLiveCrypto()}
                onToggleStar={handleToggleCryptoStar}
              />
            </div>
          )}

          {tab === 'profile' && (
            <div className="md:min-h-dvh md:w-full">
            <ProfileView
              user={user}
              accounts={accounts}
              posts={posts}
              stories={stories}
              highlights={highlights}
              onEditProfile={() => setEditProfileOpen(true)}
              onOpenConnections={() => setConnectionsOpen(true)}
              onOpenBioMusicPicker={() => {
                setBioMusicPickerOpen(true);
              }}
              onOpenAccountSwitcher={() => setAccountSwitcherOpen(true)}
              onOpenSettings={() => setSettingsOpen(true)}
              onReturnPersonalOwner={() => {
                const owner = returnFromOfficialAccount();
                if (owner) {
                  setUser(owner);
                  refreshAll();
                }
              }}
              onOpenQrShare={() => setQrShareOpen(true)}
              onOpenStoryComposer={() => setStoryComposerOpen(true)}
              onOpenHighlightComposer={() => setHighlightComposerOpen(true)}
              onViewStories={(items, index, title, highlightId = null) =>
                setStoryViewer({ open: true, items, index, title, highlightId })
              }
              onOpenPhotoPost={(p) => setPhotoPostId(p.id)}
              onOpenReel={handleOpenReel}
              onToggleFollow={handleToggleFollow}
              onRemoveFollower={(followerId) => {
                toggleFollowUser(followerId, user.id);
                refreshAll();
              }}
              onStartDirectChat={(peer) => {
                const thread = createChatThread({ currentUserId: user.id, peer });
                refreshAll();
                setActiveChatId(thread.id);
                setTab('chat');
              }}
              onSettingsUpdated={refreshAll}
            />
            </div>
          )}
        </main>

        {/* Auto-hiding Digital Bottom Navigation Bar (mobile only) */}
        {!navVisible && (
          <button
            type="button"
            onClick={revealNav}
            aria-label="Mostrar abas de navegação"
            className="fixed bottom-0 left-1/2 z-40 flex h-6 w-full max-w-md -translate-x-1/2 items-center justify-center bg-gradient-to-t from-bg/85 to-transparent pb-[env(safe-area-inset-bottom)] transition md:hidden"
          >
            <span className="flex items-center gap-1.5">
              <span className="h-1 w-16 rounded-full bg-text/30 transition-all hover:w-20 hover:bg-text/60" />
              {unreadTotal > 0 && <span className="h-1.5 w-1.5 rounded-full bg-up" />}
            </span>
          </button>
        )}

        <nav
          aria-label="Navegação principal"
          onMouseEnter={() => scheduleNavHide(4000)}
          onTouchStart={() => scheduleNavHide(4000)}
          className={`fixed bottom-0 left-1/2 z-40 grid h-[calc(3.65rem+env(safe-area-inset-bottom))] w-full max-w-md -translate-x-1/2 grid-cols-6 items-center bg-surface-1/92 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl hairline-t transition-all duration-200 ease-out md:hidden ${
            navVisible
              ? 'translate-y-0 opacity-100'
              : 'pointer-events-none translate-y-full opacity-0'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setTab('feed');
              scheduleNavHide(650);
            }}
            className={`flex min-h-[42px] flex-col items-center justify-center gap-0.5 transition whitespace-nowrap shrink-0 ${
              tab === 'feed' ? 'text-text font-semibold' : 'text-text-3 hover:text-text-2'
            }`}
          >
            <GlassNavIcon name="feed" size={22} active={tab === 'feed'} />
            <span className="text-[10px] font-medium">Feed</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTargetReelId(null);
              setTab('reels');
              scheduleNavHide(650);
            }}
            className={`flex min-h-[42px] flex-col items-center justify-center gap-0.5 transition whitespace-nowrap shrink-0 ${
              tab === 'reels' ? 'text-text font-semibold' : 'text-text-3 hover:text-text-2'
            }`}
          >
            <GlassNavIcon name="takes" size={22} active={tab === 'reels'} />
            <span className="text-[10px] font-medium">Takes</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('music');
              scheduleNavHide(650);
            }}
            className={`flex min-h-[42px] flex-col items-center justify-center gap-0.5 transition whitespace-nowrap shrink-0 ${
              tab === 'music' ? 'text-text font-semibold' : 'text-text-3 hover:text-text-2'
            }`}
          >
            <GlassNavIcon name="music" size={22} active={tab === 'music'} />
            <span className="text-[10px] font-medium">Músicas</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('chat');
              scheduleNavHide(650);
            }}
            className={`relative flex min-h-[42px] flex-col items-center justify-center gap-0.5 transition whitespace-nowrap shrink-0 ${
              tab === 'chat' ? 'text-text font-semibold' : 'text-text-3 hover:text-text-2'
            }`}
          >
            <div className="relative">
              <GlassNavIcon name="chat" size={22} active={tab === 'chat'} />
              {unreadTotal > 0 && (
                <span className="absolute -right-2 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-cta px-1 text-[9px] font-bold text-cta-text tabular-nums">
                  {unreadTotal}
                </span>
              )}
            </div>
            <span className="text-[10px] font-medium">Chat</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('crypto');
              scheduleNavHide(650);
            }}
            className={`flex min-h-[42px] flex-col items-center justify-center gap-0.5 transition whitespace-nowrap shrink-0 ${
              tab === 'crypto' ? 'text-text font-semibold' : 'text-text-3 hover:text-text-2'
            }`}
          >
            <GlassNavIcon name="crypto" size={22} active={tab === 'crypto'} />
            <span className="text-[10px] font-medium">Cripto</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('profile');
              scheduleNavHide(650);
            }}
            className={`flex min-h-[42px] flex-col items-center justify-center gap-0.5 transition whitespace-nowrap shrink-0 ${
              tab === 'profile' ? 'text-text font-semibold' : 'text-text-3 hover:text-text-2'
            }`}
          >
            <GlassNavIcon name="profile" size={22} active={tab === 'profile'} />
            <span className="text-[10px] font-medium">Perfil</span>
          </button>
        </nav>

        {/* Modals & Overlays */}
        <Composer
          open={composerOpen}
          onClose={() => {
            setComposerOpen(false);
            setComposerNiche('');
          }}
          user={user}
          defaultKind={composerKind}
          defaultNiche={composerNiche}
          onPosted={refreshAll}
        />

        <PhotoPostModal
          post={photoPost}
          user={user}
          onClose={() => setPhotoPostId(null)}
          onToggleLike={handleToggleLike}
          onToggleSave={handleToggleSave}
          onToggleFollow={handleToggleFollow}
          onOpenComments={(p) => setCommentPostId(p.id)}
          onDeletePost={handleDeletePost}
          onReport={(target) => setReportTarget(target)}
          onInspectAuthor={(post) => {
            const found = accounts.find((a) => a.id === post.authorId);
            if (found) {
              setInspectingCommentAuthorState(found);
              return;
            }
            const fallback = buildNewUser({
              id: post.authorId,
              name: post.authorName,
              handle: post.authorHandle,
              isOfficial: post.isOfficial,
            });
            fallback.avatar = post.authorAvatar;
            fallback.verified = Boolean(post.authorVerified);
            fallback.badgeTier = post.authorBadgeTier ?? (post.authorVerified ? 'blue' : 'none');
            setInspectingCommentAuthorState(fallback);
          }}
        />

        <CommentSheet
          open={Boolean(commentPost)}
          onClose={() => setCommentPostId(null)}
          post={commentPost}
          user={user}
          accounts={accounts}
          onSelectAccount={(acct) => setInspectingCommentAuthorState(acct)}
          onChanged={refreshAll}
        />

        <UserProfileSheet
          open={Boolean(inspectingCommentAuthor)}
          onClose={() => setInspectingCommentAuthorState(null)}
          account={inspectingCommentAuthor}
          currentUser={user}
          accounts={accounts}
          posts={posts}
          onToggleFollow={handleToggleFollow}
          onStartDirectChat={(peer) => {
            setInspectingCommentAuthorState(null);
            setCommentPostId(null);
            setPhotoPostId(null);
            setStoryViewer((s) => ({ ...s, open: false }));
            const thread = createChatThread({ currentUserId: user.id, peer });
            refreshAll();
            setActiveChatId(thread.id);
            setTab('chat');
          }}
          onOpenPhotoPost={(p) => {
            setInspectingCommentAuthorState(null);
            setCommentPostId(null);
            setStoryViewer((s) => ({ ...s, open: false }));
            setPhotoPostId(p.id);
          }}
          onOpenReel={(id) => {
            setInspectingCommentAuthorState(null);
            setCommentPostId(null);
            setPhotoPostId(null);
            setStoryViewer((s) => ({ ...s, open: false }));
            handleOpenReel(id);
          }}
          onSelectAccount={(acct) => setInspectingCommentAuthorState(acct)}
          onModerationChanged={refreshAll}
          zIndexClass="z-[75]"
        />

        <EditProfileSheet
          open={editProfileOpen}
          onClose={() => setEditProfileOpen(false)}
          user={user}
          onSaved={() => refreshAll()}
        />

        <AccountSwitcherSheet
          open={accountSwitcherOpen}
          onClose={() => setAccountSwitcherOpen(false)}
          currentUser={user}
          accounts={accounts}
          onSwitchedAccount={(u) => {
            setUser(u);
            setTab('profile');
            refreshAll();
          }}
          onAddAccount={(prefill) => {
            setReturnUserBeforeAddLogin(user);
            setInitialLoginIdentifier(prefill || '');
            setCurrentUserId(null);
            setUser(null);
            refreshAll();
          }}
        />

        <ConnectionsSheet
          open={connectionsOpen}
          onClose={() => setConnectionsOpen(false)}
          user={user}
          onSaved={() => refreshAll()}
        />

        <MusicPickerSheet
          open={bioMusicPickerOpen}
          onClose={() => setBioMusicPickerOpen(false)}
          title="Música da Bio (Pesquisar músicas)"
          onSelect={(track) => {
            updateUser(user.id, { bioSong: track });
            refreshAll();
          }}
        />

        <StoryComposerSheet
          open={storyComposerOpen}
          onClose={() => setStoryComposerOpen(false)}
          user={user}
          onCreated={refreshAll}
        />

        <HighlightComposerSheet
          open={highlightComposerOpen}
          onClose={() => setHighlightComposerOpen(false)}
          user={user}
          onCreated={refreshAll}
        />

        <StoryViewerModal
          open={storyViewer.open}
          items={storyViewer.items}
          initialIndex={storyViewer.index}
          title={storyViewer.title}
          highlightId={storyViewer.highlightId}
          currentUser={user}
          onClose={() => setStoryViewer((s) => ({ ...s, open: false }))}
          onViewed={refreshAll}
          onDeleted={refreshAll}
          onReply={(story, text) => {
            const peerThread = chats.find((c) => !c.isGroup && c.peerId === story.authorId);
            if (peerThread) {
              sendChatMessage(peerThread.id, user.id, user.name, `Resposta ao momento: ${text}`);
            }
            refreshAll();
          }}
          onReport={(target) => setReportTarget(target)}
          onInspectAuthor={(story) => {
            const found = accounts.find((a) => a.id === story.authorId);
            if (found) {
              setInspectingCommentAuthorState(found);
              return;
            }
            const fallback = buildNewUser({
              id: story.authorId,
              name: story.authorName,
              handle: story.authorHandle,
            });
            fallback.avatar = story.authorAvatar;
            fallback.verified = Boolean(story.authorVerified);
            fallback.badgeTier = story.authorBadgeTier ?? (story.authorVerified ? 'blue' : 'none');
            setInspectingCommentAuthorState(fallback);
          }}
        />

        <QrShareModal
          open={qrShareOpen}
          onClose={() => setQrShareOpen(false)}
          user={user}
        />

        <NotificationsSheet
          open={notificationsOpen}
          onClose={() => setNotificationsOpen(false)}
          notifications={notifications}
          currentUserId={user.id}
          onRefresh={refreshAll}
        />

        <SettingsSheet
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          user={user}
          accounts={accounts}
          chats={chats}
          posts={posts}
          loginActivity={loginActivity}
          connectedCount={(user.connections || []).filter((c) => c.connected && c.showOnProfile).length}
          onEditProfile={() => setEditProfileOpen(true)}
          onOpenOwnerPanel={() => setOwnerPanelOpen(true)}
          onOpenConnections={() => setConnectionsOpen(true)}
          onOpenQrShare={() => setQrShareOpen(true)}
          onOpenAccountSwitcher={() => setAccountSwitcherOpen(true)}
          onReturnPersonalOwner={() => {
            const owner = returnFromOfficialAccount();
            if (owner) {
              setUser(owner);
              refreshAll();
            }
          }}
          onSwitchedAccount={(u) => {
            setUser(u);
            refreshAll();
          }}
          onReport={(target) => setReportTarget(target)}
          onSettingsUpdated={refreshAll}
          onLockNow={() => {
            setChatCryptoUnlocked(false);
            setAppLocked(true);
          }}
          onLogout={handleLogout}
          onOpenLegal={() => setLegalOpen(true)}
        />

        <ReportModal
          open={Boolean(reportTarget)}
          target={reportTarget}
          reporter={user}
          onClose={() => setReportTarget(null)}
          onSubmitted={refreshAll}
        />

        <CallOverlay call={activeCall} onEnd={() => setActiveCall(null)} />

        {incomingCall && !activeCall && (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/65 px-5 backdrop-blur-md">
            <div className="liquid-glass w-full max-w-sm rounded-3xl p-6 text-center shadow-2xl">
              <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full ring-2 ring-up/50">
                <Avatar name={incomingCall.fromName} src={incomingCall.fromAvatar} size={76} />
              </div>
              <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-up/15 px-3 py-1 text-[11px] font-semibold text-up">
                <PhoneIncoming size={12} strokeWidth={1.5} />
                {incomingCall.video ? 'Chamada de Vídeo Recebida' : 'Chamada de Voz Recebida'}
              </div>
              <h3 className="mt-2.5 text-lg font-bold text-text">{incomingCall.fromName}</h3>
              <p className="mt-1 text-xs text-text-3">Conectando em tempo real…</p>

              <div className="mt-6 flex items-center justify-center gap-4">
                <button
                  type="button"
                  onClick={() => {
                    const pending = incomingCall;
                    dismissedCallIdsRef.current.set(pending.callId, Date.now());
                    setIncomingCall(null);
                    void sendCallSignal(
                      { callId: pending.callId, inboxUserId: pending.fromId },
                      {
                        type: 'call:reject',
                        callId: pending.callId,
                        fromId: user.id,
                        toId: pending.fromId,
                      }
                    );
                  }}
                  className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full bg-down px-4 text-sm font-semibold text-[#FFFFFF] transition active:scale-95"
                >
                  <PhoneOff size={18} strokeWidth={1.5} />
                  Recusar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    unlockNotificationAudio();
                    unlockCallAudioInGesture();
                    const pending = incomingCall;
                    setIncomingCall(null);
                    setActiveCall({
                      callId: pending.callId,
                      currentUserId: user.id,
                      currentUserName: user.name,
                      currentUserAvatar: user.avatar,
                      peerId: pending.fromId,
                      peerName: pending.fromName,
                      peerAvatar: pending.fromAvatar,
                      video: pending.video,
                      direction: 'incoming',
                      chatId: pending.chatId,
                    });
                  }}
                  className="liquid-glass-accent flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold text-[#FFFFFF] transition active:scale-95"
                >
                  {incomingCall.video ? <Video size={18} strokeWidth={1.5} /> : <Phone size={18} strokeWidth={1.5} />}
                  Atender
                </button>
              </div>
            </div>
          </div>
        )}

        {user.warningMessage && (
          <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/65 px-5 backdrop-blur-md">
            <div className="w-full max-w-sm rounded-3xl bg-surface-1 p-6 text-center shadow-2xl hairline">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300">
                <AlertTriangle size={26} strokeWidth={1.4} />
              </div>
              <h3 className="mt-4 text-lg font-bold text-text">Aviso da Administração</h3>
              <p className="mt-2 rounded-2xl bg-surface-2 px-4 py-3 text-sm leading-relaxed text-text-2 hairline">
                {user.warningMessage}
              </p>
              <button
                type="button"
                onClick={() => {
                  const updated = acknowledgeAccountWarning(user.id);
                  if (updated) setUser(updated);
                  refreshAll();
                }}
                className="liquid-glass-light mt-5 flex min-h-[44px] w-full items-center justify-center rounded-full text-sm font-semibold"
              >
                Entendi e Ciente
              </button>
            </div>
          </div>
        )}

        <LegalComplianceModal
          open={legalOpen}
          onClose={() => setLegalOpen(false)}
          onPreferencesSaved={(prefs) => setCookiePrefs(prefs)}
        />
        <audio
          ref={audioRef}
          preload="none"
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            setMusicProgressSec(el.currentTime || 0);
            if (Number.isFinite(el.duration) && el.duration > 0) {
              setMusicDurationSec(el.duration);
            }
          }}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            if (Number.isFinite(el.duration) && el.duration > 0) {
              setMusicDurationSec(el.duration);
            }
          }}
          onEnded={() => stepCatalogTrack(1)}
        />
        <MusicPlayerOverlay
          currentTrack={currentTrack}
          isPlaying={musicPlaying}
          progressSec={musicProgressSec}
          durationSec={musicDurationSec}
          shuffle={musicShuffle}
          repeatMode={musicRepeat}
          muted={musicMuted}
          queue={musicQueue}
          nowPlayingOpen={nowPlayingOpen}
          hideMiniBar={tab === 'reels' || Boolean(activeCall) || Boolean(incomingCall)}
          hasNavVisible={navVisible}
          dockTopOnMobile={tab === 'chat' && chatThreadOpen}
          bioSongId={user.bioSong?.id}
          onSetNowPlayingOpen={setNowPlayingOpen}
          onTogglePlayPause={toggleCatalogPlayPause}
          onPrev={() => stepCatalogTrack(-1)}
          onNext={() => stepCatalogTrack(1)}
          onSeek={(sec) => {
            if (audioRef.current) {
              audioRef.current.currentTime = sec;
            }
            setMusicProgressSec(sec);
          }}
          onToggleShuffle={() => setMusicShuffle((v) => !v)}
          onCycleRepeat={() =>
            setMusicRepeat((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'))
          }
          onToggleMute={() => setMusicMuted((v) => !v)}
          onSelectFromQueue={(trk) => startCatalogTrack(trk)}
          onSetBioSong={(bioTrack) => {
            updateUser(user.id, { bioSong: bioTrack });
            refreshAll();
          }}
          onCloseMiniPlayer={() => {
            audioRef.current?.pause();
            setMusicPlaying(false);
            setCurrentTrack(null);
            setNowPlayingOpen(false);
          }}
        />
        {cookieBannerEl}
        {ownerPanelEl}
        {recoveryModalEl}

        {screenVeiled && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Tela protegida"
            onClick={() => setScreenVeiled(false)}
            className="fixed inset-0 z-[120] flex flex-col items-center justify-center bg-bg/90 px-6 backdrop-blur-2xl"
          >
            <div className="liquid-glass w-full max-w-xs rounded-3xl p-6 text-center shadow-2xl">
              <img
                src={APP_LOGO}
                alt={getBrandName()}
                className="mx-auto h-14 w-14 rounded-2xl object-cover shadow-md hairline"
              />
              <h2 className="mt-4 text-base font-bold text-text">SYNQ Protegido</h2>
              <p className="mt-1 text-xs leading-relaxed text-text-3">
                Cortina de privacidade ativa enquanto a janela estava em segundo plano.
              </p>
              <button
                type="button"
                onClick={() => setScreenVeiled(false)}
                className="liquid-glass-light mt-5 flex min-h-[42px] w-full items-center justify-center rounded-full text-xs font-semibold"
              >
                Toque para retomar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

