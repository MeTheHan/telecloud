import { create } from 'zustand';
import type {
  AuthStep,
  DriveItem,
  DriveSection,
  Locale,
  MediaFilter,
  SortDirection,
  SortField,
  TeleCloudIndex,
  TelegramTransport,
  TelegramUser,
  ThemeMode,
  TransferJob,
} from '../types/drive';
import {
  clearAllCache,
  clearSession,
  loadCachedIndex,
  loadSession,
  saveCachedIndex,
  saveSession,
} from '../lib/cache';
import {
  isTauriDesktop,
  logoutDaemonTelegram,
  migrateSessionToDaemon,
  waitForDesktopDaemon,
} from '../lib/daemonClient';
import { DaemonBridgeTransport } from '../lib/telegram/daemonTransport';
import {
  PBKDF2_ITERATIONS,
  createVaultConfig,
  decryptVaultBuffer,
  decryptVaultMetadata,
  encryptVaultBuffer,
  encryptVaultMetadata,
  unlockVault,
  type VaultItemMetadata,
} from '../lib/crypto';
import { detectDownloadStrategy, saveBytesToDevice } from '../lib/downloadHelper';
import type { FileWithRelativePath } from '../lib/folderUpload';
import { DEFAULT_LOCALE, t } from '../lib/i18n';
import { createSharePackage, openSharePackage } from '../lib/sharePackage';
import { buildZipArchive, type ZipInputEntry } from '../lib/zipBuilder';
import { normalizePhoneNumber } from '../lib/phone';
import {
  createEmptyIndex,
  mergeIndexes,
  moveItem as moveItemInIndex,
  permanentlyDeleteItem as permDeleteInIndex,
  rebuildIndexFromCaptions,
  restoreItem as restoreItemInIndex,
  trashItem as trashItemInIndex,
  upsertItem,
} from '../lib/indexSync';
import { GramJsTransport } from '../lib/telegram/gramJsTransport';
import { MockTelegramTransport } from '../lib/telegram/mockTransport';
import { clearAllThumbnails, clearVaultThumbnails } from '../lib/thumbnails';
import { TransferQueue } from '../lib/transferQueue';

const CUSTOM_CREDS_KEY = 'telecloud:customApiCreds';
const DEVICE_ID_KEY = 'telecloud:deviceId';
const LOCALE_KEY = 'telecloud:locale';
const THEME_KEY = 'telecloud:theme';
const HAS_SESSION_KEY = 'telecloud:hasSession';
const CACHED_USER_KEY = 'telecloud:cachedUser';

function hasSavedSessionFlag(): boolean {
  try {
    return localStorage.getItem(HAS_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function setSavedSessionFlag(user: TelegramUser | null): void {
  try {
    if (user) {
      localStorage.setItem(HAS_SESSION_KEY, '1');
      localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(HAS_SESSION_KEY);
      localStorage.removeItem(CACHED_USER_KEY);
    }
  } catch {
    // ignore
  }
}

function loadCachedUser(): TelegramUser | null {
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY);
    return raw ? (JSON.parse(raw) as TelegramUser) : null;
  } catch {
    return null;
  }
}

function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const id = `web-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return 'web-ephemeral';
  }
}

export function getCustomApiCredentialsOnly(): { apiId: number; apiHash: string } | null {
  try {
    const raw = localStorage.getItem(CUSTOM_CREDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { apiId?: number; apiHash?: string };
      if (parsed.apiId && parsed.apiHash) {
        return { apiId: Number(parsed.apiId), apiHash: String(parsed.apiHash) };
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function getConfiguredApiCredentials(): { apiId: number; apiHash: string } | null {
  const custom = getCustomApiCredentialsOnly();
  if (custom) return custom;
  const envId = Number(import.meta.env.VITE_TELEGRAM_API_ID ?? 0);
  const envHash = String(import.meta.env.VITE_TELEGRAM_API_HASH ?? '').trim();
  if (envId > 0 && envHash.length > 0) {
    return { apiId: envId, apiHash: envHash };
  }
  return null;
}

export function saveCustomApiCredentials(apiId: number, apiHash: string): void {
  try {
    if (!apiId || !apiHash.trim()) {
      localStorage.removeItem(CUSTOM_CREDS_KEY);
    } else {
      localStorage.setItem(CUSTOM_CREDS_KEY, JSON.stringify({ apiId, apiHash: apiHash.trim() }));
    }
  } catch {
    // ignore
  }
}

let activeTransport: TelegramTransport | null = null;
let activeQueue: TransferQueue | null = null;
let unsubscribeQueue: (() => void) | null = null;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight: Promise<void> | null = null;
let syncDirty = false;
let sessionGen = 0;
let pendingQrPasswordResolver: ((pwd: string) => void) | null = null;

export interface DriveStoreState {
  authStep: AuthStep;
  isRestoringSession: boolean;
  mode: 'telegram' | 'demo' | null;
  usingDaemonBridge: boolean;
  user: TelegramUser | null;
  qrUrl: string | null;
  authError: string | null;

  index: TeleCloudIndex;
  currentFolderId: string;
  activeSection: DriveSection;
  searchQuery: string;
  viewMode: 'grid' | 'list';
  sortBy: SortField;
  sortDir: SortDirection;
  selectedIds: string[];
  detailsItemId: string | null;
  commandPaletteOpen: boolean;
  mediaFilter: MediaFilter;
  activeTagFilter: string | null;
  isOnline: boolean;
  isSyncing: boolean;
  toastMessage: string | null;

  locale: Locale;
  theme: ThemeMode;

  vaultKey: CryptoKey | null;
  vaultMetaMap: Record<string, VaultItemMetadata>;

  transfers: TransferJob[];
  previewItemId: string | null;

  // Actions
  setLocale: (locale: Locale) => void;
  setTheme: (theme: ThemeMode) => void;
  setOnline: (online: boolean) => void;
  setSection: (section: DriveSection) => void;
  setCurrentFolderId: (folderId: string) => void;
  setSearchQuery: (query: string) => void;
  setViewMode: (mode: 'grid' | 'list') => void;
  setSort: (field: SortField, dir?: SortDirection) => void;
  toggleSelectItem: (id: string) => void;
  selectRange: (orderedIds: string[], targetId: string) => void;
  selectAll: (ids: string[]) => void;
  clearSelection: () => void;
  setDetailsItemId: (itemId: string | null) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setMediaFilter: (filter: MediaFilter) => void;
  setActiveTagFilter: (tag: string | null) => void;
  setPreviewItemId: (itemId: string | null) => void;
  showToast: (message: string | null, durationMs?: number) => void;
  resetAuthStep: () => void;

  restoreSession: () => Promise<void>;
  loginDemo: () => Promise<void>;
  startTelegramPhoneAuth: (phone: string) => Promise<void>;
  submitTelegramCode: (code: string) => Promise<void>;
  submitTelegramPassword: (password: string) => Promise<void>;
  startTelegramQrAuth: () => Promise<void>;
  logout: () => Promise<void>;

  setupVault: (password: string, iterations?: number) => Promise<void>;
  unlockVaultSession: (password: string) => Promise<void>;
  lockVault: () => void;

  createFolder: (name: string, parentIdOverride?: string) => Promise<string>;
  renameItem: (itemId: string, newName: string) => Promise<void>;
  moveItem: (itemId: string, newParentId: string) => Promise<void>;
  toggleStar: (itemId: string) => Promise<void>;
  setItemTags: (itemId: string, tags: string[]) => Promise<void>;
  saveTextFile: (opts: { itemId?: string; name: string; content: string }) => Promise<string>;
  downloadItemsAsZip: (ids: string[], archiveName?: string) => Promise<number>;
  exportEncryptedSharePackage: (itemId: string, passphrase: string) => Promise<void>;
  importEncryptedSharePackage: (
    bytes: Uint8Array,
    passphrase: string,
    saveToCloud: boolean,
  ) => Promise<{ name: string; mimeType: string; size: number }>;
  trashItem: (itemId: string) => Promise<void>;
  restoreItem: (itemId: string) => Promise<void>;
  permanentlyDeleteItem: (itemId: string) => Promise<void>;
  batchStar: (ids: string[], starred: boolean) => Promise<void>;
  batchMove: (ids: string[], newParentId: string) => Promise<void>;
  batchTrash: (ids: string[]) => Promise<void>;
  batchRestore: (ids: string[]) => Promise<void>;
  batchPermanentDelete: (ids: string[]) => Promise<void>;
  emptyTrash: () => Promise<{ deletedCount: number; skippedLockedVaultCount: number }>;
  uploadFiles: (files: FileList | File[]) => Promise<void>;
  uploadFolderEntries: (
    entries: FileWithRelativePath[],
  ) => Promise<{ fileCount: number; rootFolderName: string | null }>;
  downloadItem: (itemId: string) => Promise<void>;
  fetchItemBytes: (itemId: string) => Promise<Uint8Array>;
  pauseTransfer: (jobId: string) => void;
  resumeTransfer: (jobId: string) => void;
  cancelTransfer: (jobId: string) => void;
  clearFinishedTransfers: () => void;
  rebuildIndexFromChannel: () => Promise<void>;
  syncNow: () => Promise<void>;
}

function getInitialLocale(): Locale {
  try {
    const saved = localStorage.getItem(LOCALE_KEY);
    if (saved === 'tr' || saved === 'en' || saved === 'ja') return saved;
  } catch {
    // ignore
  }
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    const lang = navigator.language.toLowerCase();
    if (lang.startsWith('tr')) return 'tr';
    if (lang.startsWith('ja')) return 'ja';
    return 'en';
  }
  return DEFAULT_LOCALE;
}

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return 'dark';
}

export const useDriveStore = create<DriveStoreState>((set, get) => {
  const assertOnline = () => {
    if (!get().isOnline) {
      throw new Error(t('drive.offlineMutationError', get().locale));
    }
  };

  const scheduleRemoteSync = (nextIndex: TeleCloudIndex, immediate = false) => {
    const ns = activeTransport?.mode ?? get().mode ?? 'telegram';
    void saveCachedIndex(nextIndex, ns);
    if (!activeTransport || !get().isOnline) return;
    if (syncTimer) clearTimeout(syncTimer);

    const flushSync = async () => {
      if (syncInFlight) {
        syncDirty = true;
        return;
      }
      const runLoop = async () => {
        do {
          syncDirty = false;
          if (!activeTransport || !get().isOnline) return;
          set({ isSyncing: true });
          try {
            await activeTransport.savePinnedIndex(get().index);
          } catch (err) {
            set({
              toastMessage: err instanceof Error ? err.message : String(err),
            });
          } finally {
            set({ isSyncing: false });
          }
        } while (syncDirty);
      };
      syncInFlight = runLoop().finally(() => {
        syncInFlight = null;
      });
      await syncInFlight;
    };

    if (immediate) {
      void flushSync();
    } else {
      syncTimer = setTimeout(() => {
        void flushSync();
      }, 600);
    }
  };

  const hydrateVaultMetadata = async (masterKey: CryptoKey, items: DriveItem[]) => {
    const nextMap: Record<string, VaultItemMetadata> = {};
    for (const item of items) {
      if (item.isVault && item.encryptedMeta) {
        try {
          nextMap[item.id] = await decryptVaultMetadata(masterKey, item.encryptedMeta);
        } catch {
          // ignore corrupted metadata entries
        }
      }
    }
    set({ vaultMetaMap: nextMap });
  };

  const bindTransport = async (transport: TelegramTransport) => {
    const myGen = ++sessionGen;
    activeTransport = transport;
    if (unsubscribeQueue) unsubscribeQueue();
    activeQueue?.cancelAll();

    activeQueue = new TransferQueue(transport, {
      onUploadComplete: async (item) => {
        if (sessionGen !== myGen) return;
        const nextIndex = upsertItem(get().index, item);
        set({ index: nextIndex });
        const key = get().vaultKey;
        if (key && item.isVault && item.encryptedMeta) {
          try {
            const meta = await decryptVaultMetadata(key, item.encryptedMeta);
            set((s) => ({ vaultMetaMap: { ...s.vaultMetaMap, [item.id]: meta } }));
          } catch {
            // ignore
          }
        }
        scheduleRemoteSync(nextIndex, true);
      },
      onDownloadComplete: async (item, bytes, filename) => {
        if (sessionGen !== myGen) return;
        const meta = get().vaultMetaMap[item.id];
        const mime = meta?.mimeType ?? item.mimeType;
        await saveBytesToDevice(bytes, filename, mime);
      },
    });
    unsubscribeQueue = activeQueue.subscribe((jobs) => {
      if (sessionGen === myGen) set({ transfers: jobs });
    });

    await transport.ensureStorageChannel();
    const user = await transport.getCurrentUser();
    const localCached = await loadCachedIndex(transport.mode);
    const remoteIndex = await transport.loadPinnedIndex();

    const deviceId = getOrCreateDeviceId();
    let finalIndex: TeleCloudIndex;
    if (localCached && remoteIndex) {
      finalIndex = mergeIndexes(localCached, remoteIndex);
    } else if (remoteIndex) {
      finalIndex = remoteIndex;
    } else if (localCached) {
      finalIndex = localCached;
    } else {
      finalIndex = createEmptyIndex(deviceId);
    }

    await saveCachedIndex(finalIndex, transport.mode);
    const session = transport.getSessionString();
    if (session && transport.mode === 'telegram') {
      await saveSession(session);
      setSavedSessionFlag(user);
    } else if (transport instanceof DaemonBridgeTransport) {
      setSavedSessionFlag(user);
    }

    set({
      authStep: 'authenticated',
      isRestoringSession: false,
      mode: transport.mode,
      usingDaemonBridge: transport instanceof DaemonBridgeTransport,
      user,
      qrUrl: null,
      authError: null,
      index: finalIndex,
    });
  };

  return {
    authStep: 'idle',
    isRestoringSession: hasSavedSessionFlag(),
    mode: null,
    usingDaemonBridge: false,
    user: null,
    qrUrl: null,
    authError: null,

    index: createEmptyIndex(getOrCreateDeviceId()),
    currentFolderId: 'root',
    activeSection: 'files',
    searchQuery: '',
    viewMode: 'grid',
    sortBy: 'name',
    sortDir: 'asc',
    selectedIds: [],
    detailsItemId: null,
    commandPaletteOpen: false,
    mediaFilter: 'all',
    activeTagFilter: null,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    isSyncing: false,
    toastMessage: null,

    locale: getInitialLocale(),
    theme: getInitialTheme(),

    vaultKey: null,
    vaultMetaMap: {},

    transfers: [],
    previewItemId: null,

    setLocale: (locale) => {
      try {
        localStorage.setItem(LOCALE_KEY, locale);
      } catch {
        // ignore
      }
      set({ locale });
    },

    setTheme: (theme) => {
      try {
        localStorage.setItem(THEME_KEY, theme);
      } catch {
        // ignore
      }
      set({ theme });
    },

    setOnline: (online) => set({ isOnline: online }),
    setSection: (activeSection) =>
      set({ activeSection, currentFolderId: 'root', selectedIds: [] }),
    setCurrentFolderId: (currentFolderId) => set({ currentFolderId, selectedIds: [] }),
    setSearchQuery: (searchQuery) => set({ searchQuery, selectedIds: [] }),
    setViewMode: (viewMode) => set({ viewMode }),
    setSort: (field, dir) =>
      set((s) => ({
        sortBy: field,
        sortDir: dir ?? (s.sortBy === field ? (s.sortDir === 'asc' ? 'desc' : 'asc') : 'asc'),
      })),
    toggleSelectItem: (id) =>
      set((s) => ({
        selectedIds: s.selectedIds.includes(id)
          ? s.selectedIds.filter((x) => x !== id)
          : [...s.selectedIds, id],
      })),
    selectRange: (orderedIds, targetId) =>
      set((s) => {
        const targetIdx = orderedIds.indexOf(targetId);
        if (targetIdx === -1) return s;
        const lastSelected = s.selectedIds[s.selectedIds.length - 1];
        const anchorIdx = lastSelected ? orderedIds.indexOf(lastSelected) : -1;
        if (anchorIdx === -1) {
          return { selectedIds: Array.from(new Set([...s.selectedIds, targetId])) };
        }
        const [start, end] = anchorIdx < targetIdx ? [anchorIdx, targetIdx] : [targetIdx, anchorIdx];
        const range = orderedIds.slice(start, end + 1);
        return { selectedIds: Array.from(new Set([...s.selectedIds, ...range])) };
      }),
    selectAll: (ids) => set({ selectedIds: Array.from(new Set(ids)) }),
    clearSelection: () => set({ selectedIds: [] }),
    setDetailsItemId: (detailsItemId) => set({ detailsItemId }),
    setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
    setMediaFilter: (mediaFilter) => set({ mediaFilter }),
    setActiveTagFilter: (activeTagFilter) => set({ activeTagFilter, selectedIds: [] }),
    setPreviewItemId: (previewItemId) => set({ previewItemId }),
    showToast: (toastMessage, durationMs = 3500) => {
      if (toastTimer) clearTimeout(toastTimer);
      set({ toastMessage });
      if (toastMessage && durationMs > 0) {
        toastTimer = setTimeout(() => {
          set({ toastMessage: null });
        }, durationMs);
      }
    },
    resetAuthStep: () => {
      pendingQrPasswordResolver = null;
      if (activeTransport && get().authStep !== 'authenticated') {
        void activeTransport.disconnect().catch(() => {});
        activeTransport = null;
      }
      set({ authStep: 'idle', qrUrl: null, authError: null });
    },

    restoreSession: async () => {
      // Unified Desktop Single Sign-On: daemon owns the single Telegram session
      if (isTauriDesktop()) {
        const daemonStatus = await waitForDesktopDaemon(4000);
        if (daemonStatus) {
          if (daemonStatus.authenticated && daemonStatus.mode === 'telegram') {
            await clearSession().catch(() => {});
            const bridge = new DaemonBridgeTransport(daemonStatus.user);
            await bindTransport(bridge);
            return;
          }
          // Seamless v1.1.0 -> v1.2.0 migration: move WebView IndexedDB session into daemon
          const legacySession = await loadSession();
          if (legacySession && daemonStatus.hasApiCredentials) {
            try {
              const migrated = await migrateSessionToDaemon(legacySession);
              if (migrated.authenticated) {
                await clearSession().catch(() => {});
                const bridge = new DaemonBridgeTransport(migrated.user);
                await bindTransport(bridge);
                return;
              }
            } catch {
              // Expired legacy session -> fall through cleanly to AuthScreen
            }
          }
          setSavedSessionFlag(null);
          set({ isRestoringSession: false });
          return;
        }
      }

      const creds = getConfiguredApiCredentials();
      const savedSession = await loadSession();
      if (!savedSession) {
        setSavedSessionFlag(null);
        set({ isRestoringSession: false });
        return;
      }

      // Immediately open cached workspace on F5 so login screen NEVER flashes!
      const cached = await loadCachedIndex('telegram');
      const cachedUser = loadCachedUser() ?? { id: 'cached', firstName: 'TeleCloud' };
      if (cached) {
        set({
          authStep: 'authenticated',
          isRestoringSession: false,
          mode: 'telegram',
          index: cached,
          user: cachedUser,
          isSyncing: get().isOnline,
        });
      }

      if (!get().isOnline) {
        set({ isRestoringSession: false, isSyncing: false });
        return;
      }

      if (!creds) {
        set({ isRestoringSession: false, isSyncing: false });
        return;
      }

      try {
        const transport = new GramJsTransport(creds);
        const authorized = await transport.connect(savedSession);
        if (authorized) {
          await bindTransport(transport);
        } else {
          // Session truly revoked on Telegram -> clean reset to login
          setSavedSessionFlag(null);
          set({ authStep: 'idle', isRestoringSession: false, isSyncing: false });
        }
      } catch {
        // Transient network issue: keep cached read-only view open
        set({
          isRestoringSession: false,
          isSyncing: false,
          ...(cached ? { isOnline: false } : {}),
        });
      }
    },

    loginDemo: async () => {
      const transport = new MockTelegramTransport({ seedDemoFiles: true });
      await transport.connect();
      await bindTransport(transport);
    },

    startTelegramPhoneAuth: async (phone) => {
      set({ authError: null });
      const normalized = normalizePhoneNumber(phone);

      if (isTauriDesktop()) {
        const daemonStatus = await waitForDesktopDaemon(3000);
        if (daemonStatus?.hasApiCredentials) {
          const bridge = new DaemonBridgeTransport();
          activeTransport = bridge;
          try {
            await bridge.startPhoneAuth(normalized);
            set({ authStep: 'phone_code_required' });
            return;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            set({ authError: msg });
            throw err;
          }
        }
      }

      const creds = getConfiguredApiCredentials();
      if (!creds) {
        const msg = t('auth.setupBanner', get().locale);
        set({ authError: msg });
        throw new Error(msg);
      }
      const transport = new GramJsTransport(creds);
      activeTransport = transport;
      try {
        await transport.startPhoneAuth(normalized);
        set({ authStep: 'phone_code_required' });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ authError: msg });
        throw err;
      }
    },

    submitTelegramCode: async (code) => {
      if (!activeTransport) throw new Error('No active login session');
      set({ authError: null });
      try {
        const res = await activeTransport.submitPhoneCode(code);
        if (res === 'password_required') {
          set({ authStep: 'password_required' });
        } else {
          await bindTransport(activeTransport);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ authError: msg });
        throw err;
      }
    },

    submitTelegramPassword: async (password) => {
      if (pendingQrPasswordResolver) {
        const resolve = pendingQrPasswordResolver;
        pendingQrPasswordResolver = null;
        resolve(password);
        return;
      }
      if (!activeTransport) throw new Error('No active login session');
      set({ authError: null });
      try {
        await activeTransport.submitPassword(password);
        await bindTransport(activeTransport);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ authError: msg });
        throw err;
      }
    },

    startTelegramQrAuth: async () => {
      set({ authError: null, authStep: 'qr_waiting', qrUrl: null });

      if (isTauriDesktop()) {
        const daemonStatus = await waitForDesktopDaemon(3000);
        if (daemonStatus?.hasApiCredentials) {
          const bridge = new DaemonBridgeTransport();
          activeTransport = bridge;
          try {
            await bridge.startQrAuth(
              (url) => set({ qrUrl: url }),
              () =>
                new Promise<string>((resolve) => {
                  pendingQrPasswordResolver = resolve;
                  set({ authStep: 'password_required', qrUrl: null });
                }),
            );
            await bindTransport(bridge);
            return;
          } catch (err) {
            pendingQrPasswordResolver = null;
            const msg = err instanceof Error ? err.message : String(err);
            set({ authError: msg, authStep: 'idle', qrUrl: null });
            throw err;
          }
        }
      }

      const creds = getConfiguredApiCredentials();
      if (!creds) {
        const msg = t('auth.setupBanner', get().locale);
        set({ authError: msg, authStep: 'idle' });
        throw new Error(msg);
      }
      const transport = new GramJsTransport(creds);
      activeTransport = transport;
      try {
        await transport.startQrAuth(
          (url) => set({ qrUrl: url }),
          () =>
            new Promise<string>((resolve) => {
              pendingQrPasswordResolver = resolve;
              set({ authStep: 'password_required', qrUrl: null });
            }),
        );
        await bindTransport(transport);
      } catch (err) {
        pendingQrPasswordResolver = null;
        const msg = err instanceof Error ? err.message : String(err);
        set({ authError: msg, authStep: 'idle', qrUrl: null });
        throw err;
      }
    },

    logout: async () => {
      sessionGen++;
      pendingQrPasswordResolver = null;
      if (syncTimer) clearTimeout(syncTimer);
      syncDirty = false;
      if (unsubscribeQueue) unsubscribeQueue();
      unsubscribeQueue = null;
      if (activeQueue) {
        activeQueue.cancelAll();
        activeQueue = null;
      }
      if (activeTransport) {
        await activeTransport.disconnect();
        activeTransport = null;
      }
      if (isTauriDesktop()) {
        await logoutDaemonTelegram().catch(() => {});
      }
      clearAllThumbnails();
      await clearAllCache();
      setSavedSessionFlag(null);
      set({
        authStep: 'idle',
        isRestoringSession: false,
        mode: null,
        usingDaemonBridge: false,
        user: null,
        qrUrl: null,
        authError: null,
        index: createEmptyIndex(getOrCreateDeviceId()),
        currentFolderId: 'root',
        activeSection: 'files',
        searchQuery: '',
        selectedIds: [],
        detailsItemId: null,
        commandPaletteOpen: false,
        mediaFilter: 'all',
        isSyncing: false,
        vaultKey: null,
        vaultMetaMap: {},
        transfers: [],
        previewItemId: null,
      });
    },

    setupVault: async (password, iterations = PBKDF2_ITERATIONS) => {
      assertOnline();
      const { config, masterKey } = await createVaultConfig(password, iterations);
      const nextIndex: TeleCloudIndex = {
        ...get().index,
        updatedAt: Date.now(),
        vaultConfig: config,
      };
      set({ index: nextIndex, vaultKey: masterKey });
      await hydrateVaultMetadata(masterKey, nextIndex.items);
      scheduleRemoteSync(nextIndex, true);
    },

    unlockVaultSession: async (password) => {
      const config = get().index.vaultConfig;
      if (!config) throw new Error('Vault not configured');
      const masterKey = await unlockVault(password, config);
      set({ vaultKey: masterKey });
      await hydrateVaultMetadata(masterKey, get().index.items);
    },

    lockVault: () => {
      clearVaultThumbnails();
      set((s) => {
        const vaultIdSet = new Set(s.index.items.filter((i) => i.isVault).map((i) => i.id));
        return {
          vaultKey: null,
          vaultMetaMap: {},
          selectedIds: s.selectedIds.filter((id) => !vaultIdSet.has(id)),
          detailsItemId:
            s.detailsItemId && vaultIdSet.has(s.detailsItemId) ? null : s.detailsItemId,
          previewItemId:
            s.previewItemId && vaultIdSet.has(s.previewItemId) ? null : s.previewItemId,
        };
      });
    },

    createFolder: async (name, parentIdOverride) => {
      assertOnline();
      const trimmed = name.trim();
      if (!trimmed) throw new Error('Folder name required');
      const now = Date.now();
      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `folder-${now}-${Math.random().toString(36).slice(2, 8)}`;

      const isVault = get().activeSection === 'vault';
      let storedName = trimmed;
      let encryptedMeta: string | null = null;
      if (isVault) {
        const key = get().vaultKey;
        if (!key) throw new Error('Vault must be unlocked');
        storedName = `vault-${id.slice(0, 8)}`;
        encryptedMeta = await encryptVaultMetadata(key, {
          name: trimmed,
          mimeType: 'inode/directory',
        });
      }

      const item: DriveItem = {
        id,
        type: 'folder',
        name: storedName,
        parentId: parentIdOverride ?? get().currentFolderId,
        size: 0,
        mimeType: 'inode/directory',
        createdAt: now,
        updatedAt: now,
        trashedAt: null,
        starred: false,
        isVault,
        encryptedMeta,
        chunks: [],
      };
      const nextIndex = upsertItem(get().index, item, now);
      set((s) => ({
        index: nextIndex,
        vaultMetaMap: isVault
          ? { ...s.vaultMetaMap, [id]: { name: trimmed, mimeType: 'inode/directory' } }
          : s.vaultMetaMap,
      }));
      scheduleRemoteSync(nextIndex);
      return id;
    },

    renameItem: async (itemId, newName) => {
      assertOnline();
      const trimmed = newName.trim();
      if (!trimmed) return;
      const target = get().index.items.find((i) => i.id === itemId);
      if (!target) return;
      const now = Date.now();

      if (target.isVault) {
        const key = get().vaultKey;
        if (!key) throw new Error('Vault must be unlocked');
        const prevMeta = get().vaultMetaMap[itemId] ?? {
          name: target.name,
          mimeType: target.mimeType,
        };
        const updatedMeta: VaultItemMetadata = { ...prevMeta, name: trimmed };
        const encryptedMeta = await encryptVaultMetadata(key, updatedMeta);
        const updated: DriveItem = {
          ...target,
          name: `vault-${target.id.slice(0, 8)}`,
          encryptedMeta,
          updatedAt: now,
        };
        const nextIndex = upsertItem(get().index, updated, now);
        set((s) => ({
          index: nextIndex,
          vaultMetaMap: { ...s.vaultMetaMap, [itemId]: updatedMeta },
        }));
        scheduleRemoteSync(nextIndex);
        return;
      }

      const updated: DriveItem = { ...target, name: trimmed, updatedAt: now };
      const nextIndex = upsertItem(get().index, updated, now);
      set({ index: nextIndex });
      scheduleRemoteSync(nextIndex);
    },

    moveItem: async (itemId, newParentId) => {
      assertOnline();
      const nextIndex = moveItemInIndex(get().index, itemId, newParentId);
      set({ index: nextIndex });
      scheduleRemoteSync(nextIndex);
    },

    toggleStar: async (itemId) => {
      assertOnline();
      const target = get().index.items.find((i) => i.id === itemId);
      if (!target) return;
      const now = Date.now();
      const updated: DriveItem = { ...target, starred: !target.starred, updatedAt: now };
      const nextIndex = upsertItem(get().index, updated, now);
      set({ index: nextIndex });
      scheduleRemoteSync(nextIndex);
    },

    setItemTags: async (itemId, tags) => {
      assertOnline();
      const target = get().index.items.find((i) => i.id === itemId);
      if (!target) return;
      const cleanTags = Array.from(
        new Set(tags.map((x) => x.trim().toLowerCase()).filter(Boolean)),
      ).slice(0, 8);
      const now = Date.now();

      if (target.isVault) {
        const key = get().vaultKey;
        if (!key) throw new Error('Vault must be unlocked');
        const prevMeta = get().vaultMetaMap[itemId] ?? {
          name: target.name,
          mimeType: target.mimeType,
        };
        const nextMeta: VaultItemMetadata = { ...prevMeta, tags: cleanTags };
        const encryptedMeta = await encryptVaultMetadata(key, nextMeta);
        const updated: DriveItem = {
          ...target,
          tags: undefined,
          encryptedMeta,
          updatedAt: now,
        };
        const nextIndex = upsertItem(get().index, updated, now);
        set((s) => ({
          index: nextIndex,
          vaultMetaMap: { ...s.vaultMetaMap, [itemId]: nextMeta },
        }));
        scheduleRemoteSync(nextIndex);
        return;
      }

      const updated: DriveItem = {
        ...target,
        tags: cleanTags.length > 0 ? cleanTags : undefined,
        updatedAt: now,
      };
      const nextIndex = upsertItem(get().index, updated, now);
      set({ index: nextIndex });
      scheduleRemoteSync(nextIndex);
    },

    saveTextFile: async ({ itemId, name, content }) => {
      assertOnline();
      if (!activeTransport) throw new Error('Not connected');
      const trimmedName = name.trim() || 'Not.md';
      const lower = trimmedName.toLowerCase();
      const mimeType = lower.endsWith('.md')
        ? 'text/markdown'
        : lower.endsWith('.json')
          ? 'application/json'
          : 'text/plain';

      const existing = itemId ? get().index.items.find((i) => i.id === itemId) ?? null : null;
      const isVault = existing ? existing.isVault : get().activeSection === 'vault';
      const parentId = existing ? existing.parentId : get().currentFolderId;
      const id =
        existing?.id ??
        (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `note-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

      const rawBytes = new TextEncoder().encode(content);
      const now = Date.now();
      let payloadBytes: Uint8Array = rawBytes;
      let storedName = trimmedName;
      let encryptedMeta: string | null = null;
      let nextVaultMeta: VaultItemMetadata | null = null;

      if (isVault) {
        const key = get().vaultKey;
        if (!key) throw new Error('Vault must be unlocked');
        payloadBytes = await encryptVaultBuffer(key, rawBytes);
        storedName = `vault-${id.slice(0, 8)}`;
        const prevMeta = existing ? get().vaultMetaMap[existing.id] : undefined;
        const { sha256: _staleSha, ...restPrevMeta } = prevMeta ?? {};
        void _staleSha;
        nextVaultMeta = {
          ...restPrevMeta,
          name: trimmedName,
          mimeType,
        };
        encryptedMeta = await encryptVaultMetadata(key, nextVaultMeta);
      }

      const caption = isVault
        ? JSON.stringify({ tc: 1, id, vault: 1, part: 0, total: 1 })
        : JSON.stringify({
            tc: 1,
            id,
            pid: parentId,
            name: trimmedName,
            part: 0,
            total: 1,
            mime: mimeType,
          });

      const uploaded = await activeTransport.uploadFile({
        data: payloadBytes,
        filename: isVault ? `${storedName}.tcv` : trimmedName,
        caption,
      });

      const oldMsgIds = existing ? existing.chunks.map((c) => c.messageId) : [];

      const item: DriveItem = {
        id,
        type: 'file',
        name: storedName,
        parentId,
        size: rawBytes.byteLength,
        mimeType: isVault ? 'application/octet-stream' : mimeType,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        trashedAt: null,
        starred: existing?.starred ?? false,
        isVault,
        encryptedMeta,
        tags: isVault ? undefined : existing?.tags,
        chunks: [{ messageId: uploaded.messageId, size: uploaded.size, partIndex: 0 }],
      };

      const nextIndex = upsertItem(get().index, item, now);
      set((s) => ({
        index: nextIndex,
        vaultMetaMap:
          isVault && nextVaultMeta
            ? { ...s.vaultMetaMap, [id]: nextVaultMeta }
            : s.vaultMetaMap,
      }));
      const ns = activeTransport.mode ?? get().mode ?? 'telegram';
      void saveCachedIndex(nextIndex, ns);
      await activeTransport.savePinnedIndex(nextIndex);

      if (oldMsgIds.length > 0) {
        await activeTransport.deleteMessages(oldMsgIds).catch(() => {});
      }
      return id;
    },

    downloadItemsAsZip: async (ids, archiveName) => {
      const { index, vaultMetaMap, vaultKey } = get();
      const entries: ZipInputEntry[] = [];
      const visited = new Set<string>();

      const collect = async (item: DriveItem, prefix: string) => {
        if (visited.has(item.id) || item.trashedAt !== null) return;
        if (item.isVault && !vaultKey) return;
        visited.add(item.id);
        const name = vaultMetaMap[item.id]?.name ?? item.name;
        const relPath = prefix ? `${prefix}/${name}` : name;

        if (item.type === 'folder') {
          const children = index.items.filter(
            (c) => c.parentId === item.id && c.trashedAt === null && c.isVault === item.isVault,
          );
          for (const child of children) {
            await collect(child, relPath);
          }
        } else {
          const bytes = await get().fetchItemBytes(item.id);
          entries.push({ path: relPath, data: bytes, modifiedAt: new Date(item.updatedAt) });
        }
      };

      for (const id of ids) {
        const found = index.items.find((i) => i.id === id);
        if (found) await collect(found, '');
      }
      if (entries.length === 0) return 0;

      const zipBytes = buildZipArchive(entries);
      const outName = archiveName
        ? archiveName.toLowerCase().endsWith('.zip')
          ? archiveName
          : `${archiveName}.zip`
        : 'TeleCloud-Archive.zip';
      await saveBytesToDevice(zipBytes, outName, 'application/zip');
      return entries.length;
    },

    exportEncryptedSharePackage: async (itemId, passphrase) => {
      const item = get().index.items.find((i) => i.id === itemId);
      if (!item || item.type !== 'file') throw new Error('File not found');
      const name = get().vaultMetaMap[item.id]?.name ?? item.name;
      const mimeType = get().vaultMetaMap[item.id]?.mimeType ?? item.mimeType;
      const bytes = await get().fetchItemBytes(item.id);
      const pkg = await createSharePackage({ name, mimeType, data: bytes }, passphrase);
      await saveBytesToDevice(pkg, `${name}.tcv`, 'application/octet-stream');
    },

    importEncryptedSharePackage: async (bytes, passphrase, saveToCloud) => {
      if (saveToCloud && get().activeSection === 'vault' && !get().vaultKey) {
        throw new Error('Vault must be unlocked before saving decrypted files into Vault');
      }
      const opened = await openSharePackage(bytes, passphrase);
      if (saveToCloud && activeQueue) {
        const copy = new Uint8Array(opened.data.byteLength);
        copy.set(opened.data);
        const file = new File([copy.buffer], opened.name, { type: opened.mimeType });
        await get().uploadFiles([file]);
      } else {
        await saveBytesToDevice(opened.data, opened.name, opened.mimeType);
      }
      return { name: opened.name, mimeType: opened.mimeType, size: opened.data.byteLength };
    },

    trashItem: async (itemId) => {
      assertOnline();
      const nextIndex = trashItemInIndex(get().index, itemId);
      set((s) => ({
        index: nextIndex,
        selectedIds: s.selectedIds.filter((x) => x !== itemId),
      }));
      scheduleRemoteSync(nextIndex);
    },

    restoreItem: async (itemId) => {
      assertOnline();
      const nextIndex = restoreItemInIndex(get().index, itemId);
      set((s) => ({
        index: nextIndex,
        selectedIds: s.selectedIds.filter((x) => x !== itemId),
      }));
      scheduleRemoteSync(nextIndex);
    },

    permanentlyDeleteItem: async (itemId) => {
      assertOnline();
      const preview = permDeleteInIndex(get().index, itemId);
      if (activeTransport && preview.removedMessageIds.length > 0) {
        await activeTransport.deleteMessages(preview.removedMessageIds);
      }
      let committedIndex = get().index;
      set((s) => {
        const { index: nextIndex } = permDeleteInIndex(s.index, itemId);
        committedIndex = nextIndex;
        const remainingIds = new Set(nextIndex.items.map((i) => i.id));
        return {
          index: nextIndex,
          selectedIds: s.selectedIds.filter((x) => remainingIds.has(x)),
          detailsItemId:
            s.detailsItemId && !remainingIds.has(s.detailsItemId) ? null : s.detailsItemId,
          previewItemId:
            s.previewItemId && !remainingIds.has(s.previewItemId) ? null : s.previewItemId,
        };
      });
      scheduleRemoteSync(committedIndex, true);
    },

    batchStar: async (ids, starred) => {
      assertOnline();
      if (ids.length === 0) return;
      const now = Date.now();
      let nextIndex = get().index;
      for (const id of ids) {
        const target = nextIndex.items.find((i) => i.id === id);
        if (!target) continue;
        nextIndex = upsertItem(nextIndex, { ...target, starred, updatedAt: now }, now);
      }
      set({ index: nextIndex });
      scheduleRemoteSync(nextIndex);
    },

    batchMove: async (ids, newParentId) => {
      assertOnline();
      if (ids.length === 0) return;
      let nextIndex = get().index;
      for (const id of ids) {
        try {
          nextIndex = moveItemInIndex(nextIndex, id, newParentId);
        } catch {
          // Skip invalid circular or cross-Vault-boundary items without corrupting valid moves
        }
      }
      set({ index: nextIndex, selectedIds: [] });
      scheduleRemoteSync(nextIndex);
    },

    batchTrash: async (ids) => {
      assertOnline();
      if (ids.length === 0) return;
      let nextIndex = get().index;
      const idSet = new Set(ids);
      for (const id of ids) {
        nextIndex = trashItemInIndex(nextIndex, id);
      }
      set((s) => ({
        index: nextIndex,
        selectedIds: [],
        detailsItemId: s.detailsItemId && idSet.has(s.detailsItemId) ? null : s.detailsItemId,
        previewItemId: s.previewItemId && idSet.has(s.previewItemId) ? null : s.previewItemId,
      }));
      scheduleRemoteSync(nextIndex);
    },

    batchRestore: async (ids) => {
      assertOnline();
      if (ids.length === 0) return;
      let nextIndex = get().index;
      for (const id of ids) {
        nextIndex = restoreItemInIndex(nextIndex, id);
      }
      set({ index: nextIndex, selectedIds: [] });
      scheduleRemoteSync(nextIndex);
    },

    batchPermanentDelete: async (ids) => {
      assertOnline();
      if (ids.length === 0) return;
      let probeIndex = get().index;
      const allMessageIds: number[] = [];
      for (const id of ids) {
        const res = permDeleteInIndex(probeIndex, id);
        probeIndex = res.index;
        allMessageIds.push(...res.removedMessageIds);
      }
      if (activeTransport && allMessageIds.length > 0) {
        await activeTransport.deleteMessages(allMessageIds);
      }
      let committedIndex = get().index;
      set((s) => {
        let nextIndex = s.index;
        for (const id of ids) {
          nextIndex = permDeleteInIndex(nextIndex, id).index;
        }
        committedIndex = nextIndex;
        const remainingIds = new Set(nextIndex.items.map((i) => i.id));
        return {
          index: nextIndex,
          selectedIds: [],
          detailsItemId:
            s.detailsItemId && !remainingIds.has(s.detailsItemId) ? null : s.detailsItemId,
          previewItemId:
            s.previewItemId && !remainingIds.has(s.previewItemId) ? null : s.previewItemId,
        };
      });
      scheduleRemoteSync(committedIndex, true);
    },

    emptyTrash: async () => {
      assertOnline();
      const { index, vaultKey } = get();
      const vaultUnlocked = Boolean(vaultKey);
      const allTrashed = index.items.filter((i) => i.trashedAt !== null);
      const deletableIds = allTrashed
        .filter((i) => !i.isVault || vaultUnlocked)
        .map((i) => i.id);
      const skippedLockedVaultCount = allTrashed.length - deletableIds.length;

      if (deletableIds.length === 0) {
        return { deletedCount: 0, skippedLockedVaultCount };
      }

      let probeIndex = index;
      const allMessageIds: number[] = [];
      for (const id of deletableIds) {
        if (!probeIndex.items.some((i) => i.id === id)) continue;
        const res = permDeleteInIndex(probeIndex, id);
        probeIndex = res.index;
        allMessageIds.push(...res.removedMessageIds);
      }

      if (activeTransport && allMessageIds.length > 0) {
        await activeTransport.deleteMessages(allMessageIds);
      }

      let committedIndex = get().index;
      let actualDeletedCount = 0;
      set((s) => {
        let nextIndex = s.index;
        const beforeCount = nextIndex.items.length;
        for (const id of deletableIds) {
          if (!nextIndex.items.some((i) => i.id === id)) continue;
          nextIndex = permDeleteInIndex(nextIndex, id).index;
        }
        actualDeletedCount = beforeCount - nextIndex.items.length;
        committedIndex = nextIndex;
        const remainingIds = new Set(nextIndex.items.map((i) => i.id));
        return {
          index: nextIndex,
          selectedIds: [],
          detailsItemId:
            s.detailsItemId && !remainingIds.has(s.detailsItemId) ? null : s.detailsItemId,
          previewItemId:
            s.previewItemId && !remainingIds.has(s.previewItemId) ? null : s.previewItemId,
        };
      });
      scheduleRemoteSync(committedIndex, true);
      return { deletedCount: actualDeletedCount, skippedLockedVaultCount };
    },

    uploadFiles: async (files) => {
      assertOnline();
      if (!activeQueue) return;
      const isVault = get().activeSection === 'vault';
      const vaultKey = get().vaultKey ?? undefined;
      const parentId = get().currentFolderId;

      for (const file of Array.from(files)) {
        activeQueue.enqueueUpload({
          file,
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          parentId,
          isVault,
          vaultKey,
        });
      }
    },

    uploadFolderEntries: async (entries) => {
      assertOnline();
      if (!activeQueue || entries.length === 0) {
        return { fileCount: 0, rootFolderName: null };
      }
      const isVault = get().activeSection === 'vault';
      const vaultKey = get().vaultKey ?? undefined;
      const baseParentId = get().currentFolderId;
      const folderCache = new Map<string, string>();
      let rootFolderName: string | null = null;

      const ensureNestedFolder = async (segments: string[]): Promise<string> => {
        let parentId = baseParentId;
        let keyPath = '';
        for (const rawSeg of segments) {
          const seg = rawSeg.trim();
          if (!seg) continue;
          if (!rootFolderName) rootFolderName = seg;
          keyPath = keyPath ? `${keyPath}/${seg}` : seg;
          const cachedId = folderCache.get(keyPath);
          if (cachedId) {
            parentId = cachedId;
            continue;
          }
          const metaMap = get().vaultMetaMap;
          const existing = get().index.items.find(
            (i) =>
              i.type === 'folder' &&
              i.trashedAt === null &&
              i.isVault === isVault &&
              i.parentId === parentId &&
              (metaMap[i.id]?.name ?? i.name).toLowerCase() === seg.toLowerCase(),
          );
          if (existing) {
            folderCache.set(keyPath, existing.id);
            parentId = existing.id;
          } else {
            const newId = await get().createFolder(seg, parentId);
            folderCache.set(keyPath, newId);
            parentId = newId;
          }
        }
        return parentId;
      };

      for (const entry of entries) {
        const parts = entry.relativePath.split('/').filter(Boolean);
        const dirParts = parts.slice(0, -1);
        const leafName = parts[parts.length - 1] ?? entry.file.name;
        const targetParentId =
          dirParts.length > 0 ? await ensureNestedFolder(dirParts) : baseParentId;
        activeQueue.enqueueUpload({
          file: entry.file,
          name: leafName,
          mimeType: entry.file.type || 'application/octet-stream',
          parentId: targetParentId,
          isVault,
          vaultKey,
        });
      }

      return { fileCount: entries.length, rootFolderName };
    },

    downloadItem: async (itemId) => {
      if (!activeQueue) return;
      const item = get().index.items.find((i) => i.id === itemId);
      if (!item || item.type !== 'file') return;
      if (detectDownloadStrategy() === 'blob-warn' && item.size > 100 * 1024 * 1024) {
        set({ toastMessage: t('transfer.iosLargeWarning', get().locale) });
      }
      const resolvedName = get().vaultMetaMap[item.id]?.name ?? item.name;
      activeQueue.enqueueDownload({
        item,
        vaultKey: get().vaultKey ?? undefined,
        resolvedName,
      });
    },

    fetchItemBytes: async (itemId) => {
      if (!activeTransport) throw new Error('Not connected');
      const item = get().index.items.find((i) => i.id === itemId);
      if (!item || item.type !== 'file') throw new Error('File not found');
      const sortedChunks = [...item.chunks].sort((a, b) => a.partIndex - b.partIndex);
      const buffers: Uint8Array[] = [];
      for (const chunk of sortedChunks) {
        buffers.push(await activeTransport.downloadFile({ messageId: chunk.messageId }));
      }
      const total = buffers.reduce((s, b) => s + b.byteLength, 0);
      const combined = new Uint8Array(total);
      let offset = 0;
      for (const b of buffers) {
        combined.set(b, offset);
        offset += b.byteLength;
      }
      if (item.isVault) {
        const key = get().vaultKey;
        if (!key) throw new Error('Vault locked');
        return decryptVaultBuffer(key, combined);
      }
      return combined;
    },

    pauseTransfer: (jobId) => activeQueue?.pause(jobId),
    resumeTransfer: (jobId) => activeQueue?.resume(jobId),
    cancelTransfer: (jobId) => activeQueue?.cancel(jobId),
    clearFinishedTransfers: () => activeQueue?.clearFinished(),

    rebuildIndexFromChannel: async () => {
      assertOnline();
      if (!activeTransport) return;
      set({ isSyncing: true });
      try {
        const current = get().index;
        const messages = await activeTransport.listChannelMessages();
        const rebuilt = rebuildIndexFromCaptions(messages, getOrCreateDeviceId());
        const merged = mergeIndexes(current, rebuilt);
        // Preserve existing encryptedMeta / flags on matching items
        const existingMap = new Map(current.items.map((i) => [i.id, i]));
        const enrichedItems = merged.items.map((item) => {
          const prev = existingMap.get(item.id);
          if (!prev) return item;
          return {
            ...item,
            encryptedMeta: prev.encryptedMeta ?? item.encryptedMeta,
            starred: prev.starred,
            trashedAt: prev.trashedAt,
          };
        });
        const finalIndex: TeleCloudIndex = {
          ...merged,
          vaultConfig: current.vaultConfig ?? merged.vaultConfig,
          items: enrichedItems,
        };
        set({ index: finalIndex });
        await saveCachedIndex(finalIndex, activeTransport.mode);
        await activeTransport.savePinnedIndex(finalIndex);
        set({ toastMessage: t('settings.rebuiltSuccess', get().locale) });
      } finally {
        set({ isSyncing: false });
      }
    },

    syncNow: async () => {
      if (!activeTransport || !get().isOnline) return;
      set({ isSyncing: true });
      try {
        const remote = await activeTransport.loadPinnedIndex();
        if (remote) {
          const merged = mergeIndexes(get().index, remote);
          set({ index: merged });
          await saveCachedIndex(merged, activeTransport.mode);
        }
      } finally {
        set({ isSyncing: false });
      }
    },
  };
});
