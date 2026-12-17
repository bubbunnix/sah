import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { Menu, Search, Lock, Layers, Plus } from 'lucide-react';
import { auth } from './lib/firebase';
import { DEFAULT_USER_SETTINGS } from './lib/constants';
import {
  deleteCharacter,
  deleteLoreEntry,
  deletePersona,
  deleteStoryline,
  deleteStoryMap,
  deleteStoryWorld,
  exportFullArchive,
  fetchCharacters,
  fetchConversationMessages,
  fetchConversations,
  fetchLore,
  fetchPersonas,
  fetchStorylines,
  fetchStoryMaps,
  fetchStoryWorlds,
  importArchiveBackup,
  loadOrCreateUserSettings,
  saveCharacter,
  saveLoreEntry,
  savePersona,
  saveStoryline,
  saveStoryMap,
  saveStoryWorld,
  saveUserSettings,
  seedStarterChronicle,
  updateConversation,
} from './lib/archiveDb';
import type {
  AppSection,
  Character,
  Conversation,
  LoreEntry,
  Storyline,
  StoryMap,
  StoryWorld,
  UserPersona,
  UserSettings,
} from './types/archive';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { Sidebar } from './components/Sidebar';
import { DashboardPage } from './components/DashboardPage';
import { CharactersPage } from './components/CharactersPage';
import { LorePage } from './components/LorePage';
import { StorylinePage } from './components/StorylinePage';
import { WorldMapPage } from './components/WorldMapPage';
import { ChatsPage } from './components/ChatsPage';
import { SettingsPage } from './components/SettingsPage';
import { StoryManagerModal } from './components/StoryManagerModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

function ArchiveWorkspace() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authRefreshTick, setAuthRefreshTick] = useState(0);

  const [activeSection, setActiveSection] = useState<AppSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [settings, setSettings] = useState<UserSettings>({
    ...DEFAULT_USER_SETTINGS,
    ownerId: '',
  });
  const [characters, setCharacters] = useState<Character[]>([]);
  const [lore, setLore] = useState<LoreEntry[]>([]);
  const [storylines, setStorylines] = useState<Storyline[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [personas, setPersonas] = useState<UserPersona[]>([]);
  const [storyMaps, setStoryMaps] = useState<StoryMap[]>([]);
  const [storyWorlds, setStoryWorlds] = useState<StoryWorld[]>([]);
  const [activeStoryId, setActiveStoryId] = useState<string>('all');
  const [storyModalOpen, setStoryModalOpen] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Deep-navigation & Quick-Create hooks
  const [focusId, setFocusId] = useState<string | undefined>(undefined);
  const [triggerCreate, setTriggerCreate] = useState(false);
  const [chatCreateDraft, setChatCreateDraft] = useState<{
    characterIds?: string[];
    storylineId?: string;
    continuity?: 'canon' | 'non-canon';
    title?: string;
    scenarioTitle?: string;
    scenarioPrompt?: string;
  } | null>(null);

  // Quick Global Search Modal
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const isAuthorized = useMemo(() => {
    void authRefreshTick;
    return Boolean(user && user.emailVerified && user.email);
  }, [user, authRefreshTick]);

  // Sync Tailwind .dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'light') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
  }, [settings.theme]);

  const loadAllArchiveData = useCallback(async (uid: string) => {
    setLoadingData(true);
    try {
      const [userCfg, chars, loreList, storyList, convList, personaList, mapList, worldList] =
        await Promise.all([
          loadOrCreateUserSettings(uid),
          fetchCharacters(uid),
          fetchLore(uid),
          fetchStorylines(uid),
          fetchConversations(uid),
          fetchPersonas(uid),
          fetchStoryMaps(uid),
          fetchStoryWorlds(uid),
        ]);
      setSettings(userCfg);
      setCharacters(chars);
      setLore(loreList);
      setStorylines(storyList);
      setConversations(convList);
      setPersonas(personaList);
      setStoryMaps(mapList);
      setStoryWorlds(worldList);
      try {
        const savedStory = localStorage.getItem(`world_archives_story_${uid}`);
        if (savedStory && (savedStory === 'all' || worldList.some((w) => w.id === savedStory))) {
          setActiveStoryId(savedStory);
        } else {
          setActiveStoryId('all');
        }
      } catch {
        setActiveStoryId('all');
      }

      // Quietly pre-warm recent conversations' messages into IndexedDB while online for offline reading
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        const recentToCache = convList.filter((c) => !c.archived).slice(0, 15);
        void (async () => {
          for (const conv of recentToCache) {
            try {
              await fetchConversationMessages(uid, conv.id);
            } catch {
              // ignore background prefetch failures
            }
          }
        })();
      }
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    // Always wipe previous account's in-memory state when switching or signing out
    setSettings({ ...DEFAULT_USER_SETTINGS, ownerId: user?.uid || '' });
    setCharacters([]);
    setLore([]);
    setStorylines([]);
    setConversations([]);
    setPersonas([]);
    setStoryMaps([]);
    setStoryWorlds([]);
    setActiveStoryId('all');
    setFocusId(undefined);
    setTriggerCreate(false);
    setChatCreateDraft(null);
    setActiveSection('dashboard');

    if (authReady && isAuthorized && user) {
      loadAllArchiveData(user.uid);
    }
  }, [authReady, isAuthorized, user?.uid, loadAllArchiveData]);

  // Global keyboard shortcut Cmd/Ctrl+K for archive search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const activeStoryWorld = useMemo(
    () => (activeStoryId === 'all' ? null : storyWorlds.find((w) => w.id === activeStoryId) || null),
    [activeStoryId, storyWorlds],
  );

  const scopedCharacters = useMemo(
    () =>
      activeStoryWorld
        ? characters.filter((c) => c.storyIds?.includes(activeStoryWorld.id))
        : characters,
    [characters, activeStoryWorld],
  );

  const scopedLore = useMemo(
    () => (activeStoryWorld ? lore.filter((l) => l.storyIds?.includes(activeStoryWorld.id)) : lore),
    [lore, activeStoryWorld],
  );

  const scopedStorylines = useMemo(
    () =>
      activeStoryWorld
        ? storylines.filter((s) => s.storyIds?.includes(activeStoryWorld.id))
        : storylines,
    [storylines, activeStoryWorld],
  );

  const scopedConversations = useMemo(
    () =>
      activeStoryWorld
        ? conversations.filter((c) => c.storyId === activeStoryWorld.id)
        : conversations,
    [conversations, activeStoryWorld],
  );

  const scopedStoryMaps = useMemo(
    () =>
      activeStoryWorld ? storyMaps.filter((m) => m.storyId === activeStoryWorld.id) : storyMaps,
    [storyMaps, activeStoryWorld],
  );

  const quickSearchMatches = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return [];
    const items: Array<{
      section: AppSection;
      id: string;
      title: string;
      subtitle: string;
    }> = [];

    scopedCharacters.forEach((c) => {
      if (
        [c.fullName, c.nicknames, c.classification, ...c.tags].join(' ').toLowerCase().includes(q)
      ) {
        items.push({
          section: 'characters',
          id: c.id,
          title: c.fullName,
          subtitle: `Character · ${c.classification}`,
        });
      }
    });
    scopedLore.forEach((l) => {
      if ([l.title, l.category, l.description, ...l.tags].join(' ').toLowerCase().includes(q)) {
        items.push({
          section: 'lore',
          id: l.id,
          title: l.title,
          subtitle: `Lore · ${l.category}`,
        });
      }
    });
    scopedStorylines.forEach((s) => {
      if ([s.title, s.kind, s.summary, ...s.tags].join(' ').toLowerCase().includes(q)) {
        items.push({
          section: 'storyline',
          id: s.id,
          title: s.title,
          subtitle: `Storyline · ${s.continuity === 'canon' ? 'Canon' : 'Non-Canon'}`,
        });
      }
    });
    scopedConversations.forEach((conv) => {
      if ([conv.title, conv.scenarioTitle].join(' ').toLowerCase().includes(q)) {
        items.push({
          section: 'chats',
          id: conv.id,
          title: conv.title,
          subtitle: `AI Chat · ${conv.messageCount} turns`,
        });
      }
    });
    return items.slice(0, 14);
  }, [quickQuery, scopedCharacters, scopedLore, scopedStorylines, scopedConversations]);

  if (!authReady || !user || !isAuthorized) {
    return (
      <AuthGate
        user={user}
        authReady={authReady}
        onRefreshSession={() => {
          setUser(auth.currentUser);
          setAuthRefreshTick((t) => t + 1);
        }}
      />
    );
  }

  const uid = user.uid;

  function navigateTo(section: AppSection, targetId?: string, createAction?: boolean) {
    setActiveSection(section);
    setFocusId(targetId);
    setTriggerCreate(Boolean(createAction));
  }

  async function handleToggleTheme() {
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    setSettings((prev) => ({ ...prev, theme: nextTheme }));
    await saveUserSettings(uid, { theme: nextTheme });
  }

  async function handleSeedStarter() {
    setSeeding(true);
    try {
      await seedStarterChronicle(uid);
      await loadAllArchiveData(uid);
    } finally {
      setSeeding(false);
    }
  }

  async function handleSaveCharacter(
    char: Omit<Character, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) {
    await saveCharacter(uid, char, isNew);
    setCharacters(await fetchCharacters(uid));
    setTriggerCreate(false);
  }

  async function handleDeleteCharacter(id: string) {
    await deleteCharacter(id);
    setCharacters(await fetchCharacters(uid));
  }

  async function handleAddCustomGroup(groupName: string) {
    const updated = Array.from(new Set([...(settings.customCharacterGroups || []), groupName]));
    setSettings((prev) => ({ ...prev, customCharacterGroups: updated }));
    await saveUserSettings(uid, { customCharacterGroups: updated });
  }

  async function handleSaveLore(
    entry: Omit<LoreEntry, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) {
    await saveLoreEntry(uid, entry, isNew);
    setLore(await fetchLore(uid));
    setTriggerCreate(false);
  }

  async function handleDeleteLore(id: string) {
    await deleteLoreEntry(id);
    setLore(await fetchLore(uid));
  }

  async function handleAddCustomCategory(catName: string) {
    const updated = Array.from(new Set([...(settings.customLoreCategories || []), catName]));
    setSettings((prev) => ({ ...prev, customLoreCategories: updated }));
    await saveUserSettings(uid, { customLoreCategories: updated });
  }

  async function handleSaveStoryline(
    story: Omit<Storyline, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) {
    await saveStoryline(uid, story, isNew);
    setStorylines(await fetchStorylines(uid));
    setTriggerCreate(false);
  }

  async function handleDeleteStoryline(id: string) {
    await deleteStoryline(id);
    setStorylines(await fetchStorylines(uid));
  }

  async function handleSavePersona(
    persona: Omit<UserPersona, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) {
    await savePersona(uid, persona, isNew);
    setPersonas(await fetchPersonas(uid));
  }

  async function handleDeletePersona(id: string) {
    await deletePersona(id);
    setPersonas(await fetchPersonas(uid));
  }

  async function handleSaveStoryMap(
    mapData: Omit<StoryMap, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) {
    await saveStoryMap(uid, mapData, isNew);
    setStoryMaps(await fetchStoryMaps(uid));
  }

  async function handleDeleteStoryMap(id: string) {
    await deleteStoryMap(id);
    setStoryMaps(await fetchStoryMaps(uid));
  }

  function handleSelectStory(storyId: string) {
    setActiveStoryId(storyId);
    setFocusId(undefined);
    try {
      localStorage.setItem(`world_archives_story_${uid}`, storyId);
    } catch {
      // ignore storage errors
    }
  }

  async function handleSaveStoryWorld(
    story: Omit<StoryWorld, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) {
    await saveStoryWorld(uid, story, isNew);
    setStoryWorlds(await fetchStoryWorlds(uid));
  }

  async function handleDeleteStoryWorld(id: string) {
    await deleteStoryWorld(id);
    setStoryWorlds(await fetchStoryWorlds(uid));
    if (activeStoryId === id) {
      handleSelectStory('all');
    }
  }

  async function handleSyncStoryMembership(
    storyId: string,
    selection: {
      characterIds: string[];
      loreIds: string[];
      storylineIds: string[];
      conversationIds: string[];
      storyMapIds: string[];
    },
  ) {
    const charSet = new Set(selection.characterIds);
    const loreSet = new Set(selection.loreIds);
    const storySet = new Set(selection.storylineIds);
    const convSet = new Set(selection.conversationIds);
    const mapSet = new Set(selection.storyMapIds);

    let charsChanged = false;
    for (const c of characters) {
      const has = Boolean(c.storyIds?.includes(storyId));
      const wants = charSet.has(c.id);
      if (has !== wants) {
        charsChanged = true;
        const nextIds = wants
          ? Array.from(new Set([...(c.storyIds || []), storyId]))
          : (c.storyIds || []).filter((x) => x !== storyId);
        await saveCharacter(uid, { ...c, storyIds: nextIds }, false);
      }
    }

    let loreChanged = false;
    for (const l of lore) {
      const has = Boolean(l.storyIds?.includes(storyId));
      const wants = loreSet.has(l.id);
      if (has !== wants) {
        loreChanged = true;
        const nextIds = wants
          ? Array.from(new Set([...(l.storyIds || []), storyId]))
          : (l.storyIds || []).filter((x) => x !== storyId);
        await saveLoreEntry(uid, { ...l, storyIds: nextIds }, false);
      }
    }

    let storiesChanged = false;
    for (const s of storylines) {
      const has = Boolean(s.storyIds?.includes(storyId));
      const wants = storySet.has(s.id);
      if (has !== wants) {
        storiesChanged = true;
        const nextIds = wants
          ? Array.from(new Set([...(s.storyIds || []), storyId]))
          : (s.storyIds || []).filter((x) => x !== storyId);
        await saveStoryline(uid, { ...s, storyIds: nextIds }, false);
      }
    }

    let convsChanged = false;
    for (const conv of conversations) {
      const has = conv.storyId === storyId;
      const wants = convSet.has(conv.id);
      if (has !== wants) {
        convsChanged = true;
        await updateConversation(conv.id, { storyId: wants ? storyId : '' });
      }
    }

    let mapsChanged = false;
    for (const m of storyMaps) {
      const has = m.storyId === storyId;
      const wants = mapSet.has(m.id);
      if (has !== wants) {
        mapsChanged = true;
        await saveStoryMap(uid, { ...m, storyId: wants ? storyId : '' }, false);
      }
    }

    await Promise.all([
      charsChanged ? fetchCharacters(uid).then(setCharacters) : Promise.resolve(),
      loreChanged ? fetchLore(uid).then(setLore) : Promise.resolve(),
      storiesChanged ? fetchStorylines(uid).then(setStorylines) : Promise.resolve(),
      convsChanged ? fetchConversations(uid).then(setConversations) : Promise.resolve(),
      mapsChanged ? fetchStoryMaps(uid).then(setStoryMaps) : Promise.resolve(),
    ]);
  }

  async function handleSaveSettings(
    patch: Partial<Omit<UserSettings, 'ownerId' | 'createdAt' | 'updatedAt'>>,
  ) {
    await saveUserSettings(uid, patch);
    setSettings(await loadOrCreateUserSettings(uid));
  }

  async function handleUsageUpdate(inputTokens: number, outputTokens: number, costUsd: number) {
    const next = {
      totalRequests: (settings.totalRequests || 0) + 1,
      totalInputTokens: (settings.totalInputTokens || 0) + inputTokens,
      totalOutputTokens: (settings.totalOutputTokens || 0) + outputTokens,
      estimatedCostUsd: Number(((settings.estimatedCostUsd || 0) + costUsd).toFixed(6)),
    };
    setSettings((prev) => ({ ...prev, ...next }));
    await saveUserSettings(uid, next);
  }

  async function handleExportArchive() {
    const json = await exportFullArchive(uid, {
      settings,
      characters,
      lore,
      storylines,
      conversations,
    });
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `world-archives-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportArchive(file: File): Promise<number> {
    const text = await file.text();
    const count = await importArchiveBackup(uid, text);
    await loadAllArchiveData(uid);
    return count;
  }

  const sectionLabels: Record<AppSection, string> = {
    dashboard: 'Dashboard',
    characters: 'Characters',
    lore: 'Lore Archive',
    storyline: 'Storyline',
    map: 'Story Maps',
    chats: 'AI Chats',
    settings: 'Settings',
  };

  return (
    <div className="min-h-screen flex bg-[#F8F6F2] text-[#1D1924] dark:bg-[#0E0B12] dark:text-[#EDE8F0]">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={(sec) => navigateTo(sec)}
        theme={settings.theme}
        onToggleTheme={handleToggleTheme}
        onSignOut={() => signOut(auth)}
        userEmail={user.email || ''}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        counts={{
          characters: scopedCharacters.length,
          lore: scopedLore.length,
          storylines: scopedStorylines.length,
          maps: scopedStoryMaps.length,
          chats: scopedConversations.filter((c) => !c.archived).length,
        }}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Top Workspace Header */}
        <header className="sticky top-0 z-30 px-5 md:px-8 py-3.5 bg-[#F8F6F2]/90 dark:bg-[#0E0B12]/90 backdrop-blur-sm border-b border-[#DDD6C9] dark:border-[#2C2338] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-[#544B61] dark:text-[#ABA1B8]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-[#7B7188] dark:text-[#8E849C] whitespace-nowrap">
              <span className="hidden sm:inline">The World Archives</span>
              <span aria-hidden="true" className="hidden sm:inline">/</span>
              <span className="text-[#1D1924] dark:text-[#E8D5B5] font-medium">
                {sectionLabels[activeSection]}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* Global Story / Universe Filter */}
            <div className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#C6A15B] hidden sm:block shrink-0" />
              <select
                aria-label="Active Story Workspace"
                value={activeStoryId}
                onChange={(e) => handleSelectStory(e.target.value)}
                className="max-w-[185px] px-2.5 py-1.5 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-xs font-medium text-[#1D1924] dark:text-[#E8D5B5] cursor-pointer"
              >
                <option value="all">All Stories</option>
                {storyWorlds.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setStoryModalOpen(true)}
                title="Create or manage separate story workspaces"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-xs text-[#544B61] dark:text-[#ABA1B8] hover:border-[#C6A15B] hover:text-[#8F6A28] dark:hover:text-[#E8D5B5] cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3 h-3 text-[#C6A15B]" />
                <span className="hidden md:inline">Stories</span>
              </button>
            </div>

            <PWAInstallButton />

            <button
              type="button"
              onClick={() => setQuickSearchOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-xs text-[#544B61] dark:text-[#ABA1B8] hover:border-[#C6A15B] cursor-pointer whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5 text-[#C6A15B]" />
              <span className="hidden sm:inline">Search</span>
              <span className="hidden md:inline font-mono-tabular text-[10px] text-[#7B7188]">
                Ctrl+K
              </span>
            </button>

            <span
              title="Your archive data is private and isolated to your account"
              className="hidden xl:inline-flex items-center gap-1.5 text-xs text-[#7B7188] dark:text-[#8E849C] whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5 text-[#C6A15B]" />
              <span>Your Vault</span>
            </span>
          </div>
        </header>

        {activeStoryWorld && (
          <div className="px-5 md:px-8 py-2 bg-[#EFE9DC]/70 dark:bg-[#191322] border-b border-[#DDD6C9] dark:border-[#2C2338] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[#2D2736] dark:text-[#E8D5B5]">
              <Layers className="w-3.5 h-3.5 text-[#C6A15B]" />
              <span>
                Active Story: <strong>{activeStoryWorld.title}</strong>
              </span>
              {activeStoryWorld.genre && (
                <span className="text-[#7B7188] dark:text-[#ABA1B8]">
                  · {activeStoryWorld.genre}
                </span>
              )}
              <span className="text-[#7B7188] dark:text-[#8E849C]">
                ({scopedCharacters.length} characters · {scopedLore.length} lore ·{' '}
                {scopedConversations.filter((c) => !c.archived).length} chats)
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setStoryModalOpen(true)}
                className="text-[#8F6A28] dark:text-[#C6A15B] hover:underline font-medium cursor-pointer"
              >
                Assign Entries / Edit Story
              </button>
              <button
                type="button"
                onClick={() => handleSelectStory('all')}
                className="text-[#544B61] dark:text-[#ABA1B8] hover:underline cursor-pointer"
              >
                Show All Stories
              </button>
            </div>
          </div>
        )}

        {/* Dedicated Page Content */}
        <main className="flex-1 p-5 md:p-8">
          {loadingData && characters.length === 0 && lore.length === 0 ? (
            <div className="py-20 text-center text-sm text-[#7B7188] dark:text-[#8E849C]">
              Unlocking archive records…
            </div>
          ) : (
            <>
              {activeSection === 'dashboard' && (
                <DashboardPage
                  characters={scopedCharacters}
                  lore={scopedLore}
                  storylines={scopedStorylines}
                  conversations={scopedConversations}
                  onNavigate={navigateTo}
                  onSeedStarter={handleSeedStarter}
                  seeding={seeding}
                />
              )}

              {activeSection === 'characters' && (
                <CharactersPage
                  characters={scopedCharacters}
                  lore={scopedLore}
                  storylines={scopedStorylines}
                  customGroups={settings.customCharacterGroups || []}
                  storyWorlds={storyWorlds}
                  activeStoryId={activeStoryId}
                  initialSelectedId={focusId}
                  initialCreate={triggerCreate}
                  onSaveCharacter={handleSaveCharacter}
                  onDeleteCharacter={handleDeleteCharacter}
                  onAddCustomGroup={handleAddCustomGroup}
                  onStartChatWithCharacter={(cid) => {
                    const ch = characters.find((c) => c.id === cid);
                    setChatCreateDraft({
                      characterIds: [cid],
                      title: ch ? `Scene with ${ch.fullName.split(',')[0]}` : '',
                    });
                    navigateTo('chats');
                  }}
                />
              )}

              {activeSection === 'lore' && (
                <LorePage
                  lore={scopedLore}
                  characters={scopedCharacters}
                  customCategories={settings.customLoreCategories || []}
                  storyWorlds={storyWorlds}
                  activeStoryId={activeStoryId}
                  initialSelectedId={focusId}
                  initialCreate={triggerCreate}
                  onSaveLore={handleSaveLore}
                  onDeleteLore={handleDeleteLore}
                  onAddCustomCategory={handleAddCustomCategory}
                />
              )}

              {activeSection === 'storyline' && (
                <StorylinePage
                  storylines={scopedStorylines}
                  characters={scopedCharacters}
                  lore={scopedLore}
                  storyWorlds={storyWorlds}
                  activeStoryId={activeStoryId}
                  initialSelectedId={focusId}
                  initialCreate={triggerCreate}
                  onSaveStoryline={handleSaveStoryline}
                  onDeleteStoryline={handleDeleteStoryline}
                  onLaunchRoleplayFromStoryline={(story) => {
                    setChatCreateDraft({
                      characterIds: story.referencedCharacterIds?.length
                        ? story.referencedCharacterIds
                        : scopedCharacters[0]
                          ? [scopedCharacters[0].id]
                          : [],
                      storylineId: story.id,
                      continuity: story.continuity,
                      title: `${story.title} Roleplay`,
                      scenarioTitle: story.title,
                      scenarioPrompt: story.summary || story.content.slice(0, 400),
                    });
                    navigateTo('chats');
                  }}
                />
              )}

              {activeSection === 'map' && (
                <WorldMapPage
                  characters={scopedCharacters}
                  lore={scopedLore}
                  storylines={scopedStorylines}
                  storyMaps={scopedStoryMaps}
                  storyWorlds={storyWorlds}
                  activeStoryId={activeStoryId}
                  onSaveStoryMap={handleSaveStoryMap}
                  onDeleteStoryMap={handleDeleteStoryMap}
                  onNavigate={(sec, targetId) => navigateTo(sec, targetId)}
                  onStartRoleplayFromNode={(type, id) => {
                    if (type === 'character') {
                      const ch = characters.find((c) => c.id === id);
                      setChatCreateDraft({
                        characterIds: [id],
                        title: ch ? `Scene with ${ch.fullName.split(',')[0]}` : '',
                      });
                    } else {
                      const story = storylines.find((s) => s.id === id);
                      if (story) {
                        setChatCreateDraft({
                          characterIds: story.referencedCharacterIds?.length
                            ? story.referencedCharacterIds
                            : scopedCharacters[0]
                              ? [scopedCharacters[0].id]
                              : [],
                          storylineId: story.id,
                          continuity: story.continuity,
                          title: `${story.title} Roleplay`,
                          scenarioTitle: story.title,
                          scenarioPrompt: story.summary || story.content.slice(0, 400),
                        });
                      }
                    }
                    navigateTo('chats');
                  }}
                />
              )}

              {activeSection === 'chats' && (
                <ChatsPage
                  uid={uid}
                  characters={scopedCharacters}
                  lore={scopedLore}
                  storylines={scopedStorylines}
                  conversations={scopedConversations}
                  personas={personas}
                  settings={settings}
                  storyWorlds={storyWorlds}
                  activeStoryId={activeStoryId}
                  initialConversationId={focusId}
                  initialCreateDraft={chatCreateDraft}
                  onRefreshConversations={async () => setConversations(await fetchConversations(uid))}
                  onSavePersona={handleSavePersona}
                  onSaveStoryline={handleSaveStoryline}
                  onUsageUpdate={handleUsageUpdate}
                  onClearInitialCreate={() => setChatCreateDraft(null)}
                />
              )}

              {activeSection === 'settings' && (
                <SettingsPage
                  settings={settings}
                  personas={personas}
                  onSaveSettings={handleSaveSettings}
                  onSavePersona={handleSavePersona}
                  onDeletePersona={handleDeletePersona}
                  onExportArchive={handleExportArchive}
                  onImportArchive={handleImportArchive}
                />
              )}
            </>
          )}
        </main>
      </div>

      <StoryManagerModal
        open={storyModalOpen}
        onClose={() => setStoryModalOpen(false)}
        storyWorlds={storyWorlds}
        activeStoryId={activeStoryId}
        onSelectStory={handleSelectStory}
        characters={characters}
        lore={lore}
        storylines={storylines}
        conversations={conversations}
        storyMaps={storyMaps}
        onSaveStoryWorld={handleSaveStoryWorld}
        onDeleteStoryWorld={handleDeleteStoryWorld}
        onSyncStoryMembership={handleSyncStoryMembership}
      />

      {/* Global Search Palette Modal */}
      {quickSearchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-20 p-4 bg-black/70 backdrop-blur-xs"
          onClick={() => setQuickSearchOpen(false)}
        >
          <div
            className="max-w-xl w-full rounded-2xl border border-[#32283E] bg-white dark:bg-[#17121E] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-[#EAE4D9] dark:border-[#2C2338] flex items-center gap-3">
              <Search className="w-4 h-4 text-[#C6A15B] shrink-0" />
              <input
                autoFocus
                type="search"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="Jump to any character, lore entry, storyline, or conversation…"
                className="flex-1 bg-transparent text-sm focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setQuickSearchOpen(false)}
                className="text-xs text-[#7B7188] hover:text-[#EDE8F0] cursor-pointer"
              >
                Esc
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-[#EAE4D9] dark:divide-[#261E30]">
              {quickQuery.trim() === '' ? (
                <p className="p-5 text-xs text-[#7B7188] dark:text-[#8E849C] text-center">
                  Type a name, location, event, tag, or keyword to search across your entire
                  archive.
                </p>
              ) : quickSearchMatches.length === 0 ? (
                <p className="p-5 text-xs text-[#7B7188] dark:text-[#8E849C] text-center">
                  No matching entries found.
                </p>
              ) : (
                quickSearchMatches.map((m) => (
                  <button
                    key={`${m.section}-${m.id}`}
                    type="button"
                    onClick={() => {
                      navigateTo(m.section, m.id);
                      setQuickSearchOpen(false);
                      setQuickQuery('');
                    }}
                    className="w-full px-5 py-3 text-left hover:bg-[#FAF8F4] dark:hover:bg-[#1F1829] transition-colors cursor-pointer"
                  >
                    <p className="text-sm font-medium text-[#1D1924] dark:text-[#EDE8F0]">
                      {m.title}
                    </p>
                    <p className="text-xs text-[#7B7188] dark:text-[#8E849C]">{m.subtitle}</p>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ArchiveWorkspace />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
