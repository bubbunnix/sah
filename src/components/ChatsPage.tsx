import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Send,
  Archive,
  Trash2,
  Edit2,
  Check,
  X,
  BookOpen,
  Brain,
  GitFork,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  PanelRightOpen,
  PanelRightClose,
  Search,
  BookmarkPlus,
  RotateCcw,
  Pin,
  Feather,
  Sparkles,
  CheckSquare,
  Square,
  WifiOff,
} from 'lucide-react';
import type {
  Character,
  ChatMessage,
  ContinuityMode,
  Conversation,
  LoreEntry,
  MessageVariant,
  RetrievedContextRef,
  Storyline,
  StorylineKind,
  StoryWorld,
  UserPersona,
  UserSettings,
} from '../types/archive';
import { auth } from '../lib/firebase';
import {
  addChatMessage,
  createConversation,
  deleteConversationAndMessages,
  fetchConversationMessages,
  makeId,
  rewindChatMessages,
  updateChatMessageVariantState,
  updateConversation,
  updateUserChatMessageContent,
} from '../lib/archiveDb';
import { sanitizeImageSrc } from '../lib/imageUtils';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface ChatsPageProps {
  uid: string;
  characters: Character[];
  lore: LoreEntry[];
  storylines: Storyline[];
  conversations: Conversation[];
  personas: UserPersona[];
  settings: UserSettings;
  storyWorlds?: StoryWorld[];
  activeStoryId?: string;
  initialConversationId?: string;
  initialCreateDraft?: {
    characterIds?: string[];
    storylineId?: string;
    continuity?: 'canon' | 'non-canon';
    title?: string;
    scenarioTitle?: string;
    scenarioPrompt?: string;
  } | null;
  onRefreshConversations: () => Promise<void>;
  onSavePersona: (
    persona: Omit<UserPersona, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) => Promise<void>;
  onSaveStoryline: (
    story: Omit<Storyline, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) => Promise<void>;
  onUsageUpdate: (inputTokens: number, outputTokens: number, costUsd: number) => Promise<void>;
  onClearInitialCreate: () => void;
}

const SCENARIO_TEMPLATES = [
  {
    title: 'Midnight Council in the Archive',
    prompt:
      'Rain lashes the high stained-glass windows of the sanctuary. Sensitive documents have gone missing, and an urgent private meeting begins.',
  },
  {
    title: 'Crossroads at Dusk',
    prompt:
      'Traveling along a mist-shrouded border road, an unexpected encounter forces reluctant allies to weigh trust against survival.',
  },
  {
    title: 'Quiet Moment Before the Storm',
    prompt:
      'A rare lull before decisive events unfold. Characters speak candidly about memories, doubts, or unspoken allegiances.',
  },
];

function renderFormattedProse(text: string): React.ReactNode {
  // Safe formatting for *italic action beats* without raw HTML injection
  const parts = text.split(/(\*[^*\n]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={i} className="italic text-[#7A633C] dark:text-[#D5BC8E]">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export const ChatsPage: React.FC<ChatsPageProps> = ({
  uid,
  characters,
  lore,
  storylines,
  conversations,
  personas,
  settings,
  storyWorlds = [],
  activeStoryId = 'all',
  initialConversationId,
  initialCreateDraft,
  onRefreshConversations,
  onSavePersona,
  onSaveStoryline,
  onUsageUpdate,
  onClearInitialCreate,
}) => {
  const isOnline = useOnlineStatus();
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [activeConvId, setActiveConvId] = useState<string>(initialConversationId || '');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [streamingDraft, setStreamingDraft] = useState<{
    speakerCharacterId: string;
    speakerName: string;
    content: string;
    retrievedContext: RetrievedContextRef[];
  } | null>(null);
  const [regeneratingMsgId, setRegeneratingMsgId] = useState<string | null>(null);
  const [regeneratingStreamText, setRegeneratingStreamText] = useState('');
  const [swipeAnim, setSwipeAnim] = useState<{ msgId: string; dir: 'left' | 'right' } | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [targetCharacterId, setTargetCharacterId] = useState<string>('');
  const [showMemoryDrawer, setShowMemoryDrawer] = useState(true);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteConv, setConfirmDeleteConv] = useState(false);
  const [newFactInput, setNewFactInput] = useState('');
  const touchStartXRef = useRef<number | null>(null);

  // Message Edit, Delete, Multi-Pick & Rewind State
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgContent, setEditingMsgContent] = useState('');
  const [savingMsgEdit, setSavingMsgEdit] = useState(false);
  const [confirmRewindMsgId, setConfirmRewindMsgId] = useState<string | null>(null);
  const [rewinding, setRewinding] = useState(false);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);
  const [deletingMsgs, setDeletingMsgs] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedMsgIds, setSelectedMsgIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  // Pin Memory from Message & Editable Memory Summary State
  const [pinningMsgId, setPinningMsgId] = useState<string | null>(null);
  const [pinDraftText, setPinDraftText] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [editingSummary, setEditingSummary] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState('');
  const [savingSummary, setSavingSummary] = useState(false);

  // Narrator Whisper / Private Scene Direction State
  const [showWhisperBar, setShowWhisperBar] = useState(false);
  const [directorNote, setDirectorNote] = useState('');
  const [directorSticky, setDirectorSticky] = useState(false);

  // Save Scene to Storyline Modal State
  const [sceneModal, setSceneModal] = useState<{
    title: string;
    kind: StorylineKind;
    continuity: ContinuityMode;
    summary: string;
    content: string;
    referencedCharacterIds: string[];
    referencedLoreIds: string[];
  } | null>(null);
  const [savingScene, setSavingScene] = useState(false);

  // New Conversation Modal State
  const [showNewModal, setShowNewModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCharIds, setNewCharIds] = useState<string[]>([]);
  const [newStorylineId, setNewStorylineId] = useState('');
  const [newStoryId, setNewStoryId] = useState('');
  const [newContinuity, setNewContinuity] = useState<'canon' | 'non-canon'>('canon');
  const [newScenarioTitle, setNewScenarioTitle] = useState('');
  const [newScenarioPrompt, setNewScenarioPrompt] = useState('');
  const [selectedPersonaId, setSelectedPersonaId] = useState('');
  const [newPersonaName, setNewPersonaName] = useState('');
  const [newPersonaSummary, setNewPersonaSummary] = useState('');
  const [savingQuickPersona, setSavingQuickPersona] = useState(false);
  const [useOpeningGreeting, setUseOpeningGreeting] = useState(true);
  const [newPinnedLoreIds, setNewPinnedLoreIds] = useState<string[]>([]);
  const [creatingConv, setCreatingConv] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialCreateDraft) {
      setNewTitle(initialCreateDraft.title || '');
      setNewCharIds(
        initialCreateDraft.characterIds?.length
          ? initialCreateDraft.characterIds
          : characters[0]
            ? [characters[0].id]
            : [],
      );
      setNewStorylineId(initialCreateDraft.storylineId || '');
      setNewStoryId(activeStoryId && activeStoryId !== 'all' ? activeStoryId : '');
      setNewContinuity(initialCreateDraft.continuity || 'canon');
      setNewScenarioTitle(initialCreateDraft.scenarioTitle || '');
      setNewScenarioPrompt(initialCreateDraft.scenarioPrompt || '');
      setSelectedPersonaId('');
      setUseOpeningGreeting(true);
      setShowNewModal(true);
      onClearInitialCreate();
    }
  }, [initialCreateDraft]);

  useEffect(() => {
    if (initialConversationId) {
      setActiveConvId(initialConversationId);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (conversations.length === 0) {
      if (activeConvId) setActiveConvId('');
    } else if (!activeConvId || !conversations.some((c) => c.id === activeConvId)) {
      const firstActive = conversations.find((c) => !c.archived) || conversations[0];
      setActiveConvId(firstActive.id);
    }
  }, [conversations, activeConvId]);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConvId) || null,
    [conversations, activeConvId],
  );

  const activeCharacters = useMemo(() => {
    if (!activeConv) return [];
    return activeConv.characterIds
      .map((id) => characters.find((c) => c.id === id))
      .filter((c): c is Character => Boolean(c));
  }, [activeConv, characters]);

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (Boolean(c.archived) !== showArchived) return false;
      if (!q) return true;
      return [c.title, c.scenarioTitle, c.lastMessagePreview]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [conversations, showArchived, search]);

  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingMsgs(true);
    setErrorMsg('');
    setConfirmDeleteConv(false);
    setRenaming(false);
    setPinningMsgId(null);
    setPinDraftText('');
    setEditingSummary(false);
    setSummaryDraft('');
    setEditingMsgId(null);
    setConfirmRewindMsgId(null);
    setConfirmDeleteMsgId(null);
    setSelectMode(false);
    setSelectedMsgIds([]);
    setConfirmBulkDelete(false);
    fetchConversationMessages(uid, activeConvId)
      .then((list) => {
        if (!cancelled) {
          setMessages(list);
          setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load messages.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMsgs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [uid, activeConvId]);

  const modalGreetingChar = useMemo(() => {
    for (const cid of newCharIds) {
      const ch = characters.find((c) => c.id === cid);
      if (ch?.firstGreeting?.trim()) return ch;
    }
    return null;
  }, [newCharIds, characters]);

  function openNewChatDialog() {
    setNewTitle('');
    setNewCharIds(characters[0] ? [characters[0].id] : []);
    setNewStorylineId('');
    setNewStoryId(activeStoryId && activeStoryId !== 'all' ? activeStoryId : '');
    setNewContinuity('canon');
    setNewScenarioTitle('');
    setNewScenarioPrompt('');
    setSelectedPersonaId('');
    setNewPersonaName('');
    setNewPersonaSummary('');
    setUseOpeningGreeting(true);
    setNewPinnedLoreIds([]);
    setShowNewModal(true);
  }

  function handleSelectSavedPersona(personaId: string) {
    setSelectedPersonaId(personaId);
    if (!personaId) return;
    const found = personas.find((p) => p.id === personaId);
    if (!found) return;
    setNewPersonaName(found.name);
    const details = [
      found.summary,
      found.appearance ? `Appearance: ${found.appearance}` : '',
      found.abilities ? `Abilities: ${found.abilities}` : '',
    ]
      .filter(Boolean)
      .join(' | ')
      .slice(0, 2000);
    setNewPersonaSummary(details);
  }

  async function handleQuickSavePersona() {
    const trimmedName = newPersonaName.trim();
    if (!trimmedName) return;
    setSavingQuickPersona(true);
    try {
      const newId = makeId('persona');
      await onSavePersona(
        {
          id: newId,
          name: trimmedName,
          summary: newPersonaSummary.trim(),
          appearance: '',
          abilities: '',
        },
        true,
      );
      setSelectedPersonaId(newId);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save persona preset.');
    } finally {
      setSavingQuickPersona(false);
    }
  }

  async function handleCreateConversation(e: React.FormEvent) {
    e.preventDefault();
    if (newCharIds.length === 0) {
      setErrorMsg('Select at least one character for this conversation.');
      return;
    }
    setCreatingConv(true);
    setErrorMsg('');
    try {
      const id = makeId('conv');
      const selectedNames = newCharIds
        .map((cid) => characters.find((c) => c.id === cid)?.fullName.split(',')[0])
        .filter(Boolean)
        .join(' & ');

      const greetingText =
        useOpeningGreeting && modalGreetingChar?.firstGreeting?.trim()
          ? modalGreetingChar.firstGreeting.trim()
          : '';

      const convPayload: Omit<Conversation, 'ownerId' | 'createdAt' | 'updatedAt'> = {
        id,
        title: newTitle.trim() || `${selectedNames || 'New Roleplay'} Session`,
        characterIds: newCharIds,
        storylineId: newStorylineId,
        storyId: newStoryId,
        continuity: newContinuity,
        scenarioTitle: newScenarioTitle.trim(),
        scenarioPrompt: newScenarioPrompt.trim(),
        memorySummary: '',
        pinnedFacts: [],
        activeLoreIds: newPinnedLoreIds,
        userPersonaName: newPersonaName.trim() || 'Archivist',
        userPersonaSummary: newPersonaSummary.trim(),
        archived: false,
        messageCount: greetingText ? 1 : 0,
        lastMessagePreview: (greetingText || newScenarioPrompt.trim()).slice(0, 140),
      };

      await createConversation(uid, convPayload);

      if (greetingText && modalGreetingChar) {
        const firstVariant: MessageVariant = {
          content: greetingText,
          speakerCharacterId: modalGreetingChar.id,
          speakerName: modalGreetingChar.fullName,
          retrievedContext: [{ type: 'character', id: modalGreetingChar.id, title: modalGreetingChar.fullName }],
        };
        await addChatMessage(uid, {
          id: makeId('msg'),
          conversationId: id,
          role: 'assistant',
          ...firstVariant,
          variants: [firstVariant],
          activeVariantIndex: 0,
        });
      }

      await onRefreshConversations();
      setActiveConvId(id);
      setShowArchived(false);
      setShowNewModal(false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create conversation.');
    } finally {
      setCreatingConv(false);
    }
  }

  function getMessageVariants(msg: ChatMessage): { variants: MessageVariant[]; activeIndex: number } {
    const variants: MessageVariant[] =
      msg.variants && msg.variants.length > 0
        ? msg.variants
        : [
            {
              content: msg.content,
              speakerCharacterId: msg.speakerCharacterId,
              speakerName: msg.speakerName,
              retrievedContext: msg.retrievedContext || [],
            },
          ];
    const activeIndex = Math.max(
      0,
      Math.min(variants.length - 1, msg.activeVariantIndex ?? 0),
    );
    return { variants, activeIndex };
  }

  async function requestAiReplyStream(
    recentHistory: ChatMessage[],
    userPrompt: string,
    callbacks: {
      onMeta?: (meta: {
        speakerCharacterId: string;
        speakerName: string;
        retrievedContext: RetrievedContextRef[];
      }) => void;
      onDelta?: (partialText: string, meta: {
        speakerCharacterId: string;
        speakerName: string;
        retrievedContext: RetrievedContextRef[];
      }) => void;
    },
  ): Promise<{
    reply: string;
    speakerCharacterId: string;
    speakerName: string;
    retrievedContext: RetrievedContextRef[];
    usage?: { inputTokens: number; outputTokens: number; estimatedCostUsd: number };
  }> {
    if (!activeConv || activeCharacters.length === 0) {
      throw new Error('Select at least one character.');
    }
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('Authentication session expired. Please sign in again.');

    const payloadCharacters = activeCharacters.map((c) => ({ ...c, imageUrl: '' }));
    const payloadLore = lore.map((l) => ({ ...l, imageUrl: '' }));

    const res = await fetch('/api/roleplay/respond-stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        conversation: activeConv,
        characters: payloadCharacters,
        loreEntries: payloadLore,
        storylines,
        recentMessages: recentHistory.slice(-20).map((m) => ({
          ...m,
          retrievedContext: [],
        })),
        userMessage: userPrompt,
        settings,
        targetCharacterId: targetCharacterId || undefined,
        directorNote: directorNote.trim() || undefined,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('text/event-stream') || !res.body) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error || 'AI service could not generate a response.');
    }

    let meta = {
      speakerCharacterId: activeCharacters[0].id,
      speakerName: activeCharacters[0].fullName,
      retrievedContext: [] as RetrievedContextRef[],
    };
    let accumulated = '';
    let finalReply = '';
    let usage: { inputTokens: number; outputTokens: number; estimatedCostUsd: number } | undefined;

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        for (const rawLine of frame.split('\n')) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice('data:'.length).trim();
          if (!jsonStr) continue;
          const evt = JSON.parse(jsonStr) as {
            type: 'meta' | 'delta' | 'done' | 'error';
            speakerCharacterId?: string;
            speakerName?: string;
            retrievedContext?: RetrievedContextRef[];
            text?: string;
            reply?: string;
            usage?: { inputTokens: number; outputTokens: number; estimatedCostUsd: number };
            error?: string;
          };

          if (evt.type === 'meta') {
            meta = {
              speakerCharacterId: evt.speakerCharacterId || meta.speakerCharacterId,
              speakerName: evt.speakerName || meta.speakerName,
              retrievedContext: evt.retrievedContext || [],
            };
            callbacks.onMeta?.(meta);
          } else if (evt.type === 'delta' && evt.text) {
            accumulated += evt.text;
            callbacks.onDelta?.(accumulated, meta);
          } else if (evt.type === 'done') {
            finalReply = evt.reply || accumulated;
            usage = evt.usage;
          } else if (evt.type === 'error') {
            throw new Error(evt.error || 'Streaming interrupted.');
          }
        }
      }
    }

    const reply = (finalReply || accumulated).trim();
    if (!reply) {
      throw new Error('The AI model returned an empty response.');
    }

    return {
      reply,
      speakerCharacterId: meta.speakerCharacterId,
      speakerName: meta.speakerName,
      retrievedContext: meta.retrievedContext,
      usage,
    };
  }

  async function handleSendTurn() {
    if (!activeConv || activeCharacters.length === 0) return;
    if (!isOnline) {
      setErrorMsg(
        'AI chatting requires an internet connection. Your characters, lore, edits, pins, rewinds, and deletes still work offline.',
      );
      return;
    }
    const text = inputText.trim();
    if (!text) return;

    setSending(true);
    setErrorMsg('');
    setNoticeMsg('');
    setSelectMode(false);
    setSelectedMsgIds([]);
    setConfirmBulkDelete(false);
    setConfirmDeleteMsgId(null);
    setConfirmRewindMsgId(null);

    try {
      const userMsgId = makeId('msg');
      const userMsg: Omit<ChatMessage, 'ownerId' | 'createdAt'> = {
        id: userMsgId,
        conversationId: activeConv.id,
        role: 'user',
        speakerCharacterId: '',
        speakerName: activeConv.userPersonaName || 'Archivist',
        content: text,
        retrievedContext: [],
      };
      await addChatMessage(uid, userMsg);
      const optimisticUserMsg: ChatMessage = { ...userMsg, ownerId: uid };
      const currentMessages = [...messages, optimisticUserMsg];
      setMessages(currentMessages);
      setInputText('');
      if (!directorSticky && directorNote.trim()) {
        setDirectorNote('');
      }
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);

      const defaultSpeaker = targetCharacterId
        ? activeCharacters.find((c) => c.id === targetCharacterId) || activeCharacters[0]
        : activeCharacters[0];
      setStreamingDraft({
        speakerCharacterId: defaultSpeaker.id,
        speakerName:
          activeCharacters.length > 1 && !targetCharacterId
            ? activeCharacters.map((c) => c.fullName.split(' ')[0]).join(' & ')
            : defaultSpeaker.fullName,
        content: '',
        retrievedContext: [],
      });

      const payload = await requestAiReplyStream(currentMessages, text, {
        onMeta: (meta) => {
          setStreamingDraft({
            speakerCharacterId: meta.speakerCharacterId,
            speakerName: meta.speakerName,
            content: '',
            retrievedContext: meta.retrievedContext,
          });
        },
        onDelta: (partial, meta) => {
          setStreamingDraft({
            speakerCharacterId: meta.speakerCharacterId,
            speakerName: meta.speakerName,
            content: partial,
            retrievedContext: meta.retrievedContext,
          });
        },
      });

      const firstVariant: MessageVariant = {
        content: payload.reply,
        speakerCharacterId: payload.speakerCharacterId,
        speakerName: payload.speakerName,
        retrievedContext: payload.retrievedContext,
      };

      const aiMsgId = makeId('msg');
      const aiMsg: Omit<ChatMessage, 'ownerId' | 'createdAt'> = {
        id: aiMsgId,
        conversationId: activeConv.id,
        role: 'assistant',
        ...firstVariant,
        variants: [firstVariant],
        activeVariantIndex: 0,
      };
      await addChatMessage(uid, aiMsg);

      const finalMessages = [...currentMessages, { ...aiMsg, ownerId: uid }];
      setStreamingDraft(null);
      setMessages(finalMessages);

      await updateConversation(activeConv.id, {
        messageCount: finalMessages.length,
        lastMessagePreview: payload.reply.slice(0, 140),
      });

      if (payload.usage) {
        await onUsageUpdate(
          payload.usage.inputTokens,
          payload.usage.outputTokens,
          payload.usage.estimatedCostUsd,
        );
      }

      await onRefreshConversations();
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err: unknown) {
      setStreamingDraft(null);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send turn.');
    } finally {
      setSending(false);
    }
  }

  async function handleSelectVariant(
    msg: ChatMessage,
    nextIndex: number,
    dir: 'left' | 'right',
  ) {
    if (!activeConv || sending || regeneratingMsgId) return;
    const { variants, activeIndex } = getMessageVariants(msg);
    if (nextIndex < 0 || nextIndex >= variants.length || nextIndex === activeIndex) return;

    const chosen = variants[nextIndex];
    setSwipeAnim({ msgId: msg.id, dir });

    setMessages((prev) =>
      prev.map((m) =>
        m.id === msg.id
          ? {
              ...m,
              content: chosen.content,
              speakerCharacterId: chosen.speakerCharacterId,
              speakerName: chosen.speakerName,
              retrievedContext: chosen.retrievedContext,
              variants,
              activeVariantIndex: nextIndex,
            }
          : m,
      ),
    );

    try {
      await updateChatMessageVariantState(activeConv.id, msg.id, variants, nextIndex);
      if (messages[messages.length - 1]?.id === msg.id) {
        await updateConversation(activeConv.id, {
          lastMessagePreview: chosen.content.slice(0, 140),
        });
        await onRefreshConversations();
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save selected response.');
    }
  }

  async function handleRegenerateLast() {
    if (!activeConv || messages.length === 0 || sending || regeneratingMsgId) return;
    if (!isOnline) {
      setErrorMsg(
        'Generating a new AI reply requires an internet connection. You can still switch between existing reply slides offline.',
      );
      return;
    }
    const lastMsg = messages[messages.length - 1];
    if (lastMsg.role !== 'assistant') return;

    const { variants } = getMessageVariants(lastMsg);
    if (variants.length >= 15) {
      setErrorMsg('Maximum of 15 response variations reached for this message.');
      return;
    }

    const lastUserIdx = [...messages].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIdx === -1) return;
    const actualUserIdx = messages.length - 1 - lastUserIdx;
    const lastUserMsg = messages[actualUserIdx];
    const historyBeforeAi = messages.slice(0, actualUserIdx + 1);

    setRegeneratingMsgId(lastMsg.id);
    setRegeneratingStreamText('');
    setSwipeAnim({ msgId: lastMsg.id, dir: 'right' });
    setErrorMsg('');

    try {
      const payload = await requestAiReplyStream(historyBeforeAi, lastUserMsg.content, {
        onDelta: (partial) => setRegeneratingStreamText(partial),
      });
      const newVariant: MessageVariant = {
        content: payload.reply,
        speakerCharacterId: payload.speakerCharacterId,
        speakerName: payload.speakerName,
        retrievedContext: payload.retrievedContext,
      };
      const nextVariants = [...variants, newVariant];
      const nextIndex = nextVariants.length - 1;

      setSwipeAnim({ msgId: lastMsg.id, dir: 'right' });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === lastMsg.id
            ? {
                ...m,
                content: newVariant.content,
                speakerCharacterId: newVariant.speakerCharacterId,
                speakerName: newVariant.speakerName,
                retrievedContext: newVariant.retrievedContext,
                variants: nextVariants,
                activeVariantIndex: nextIndex,
              }
            : m,
        ),
      );

      await updateChatMessageVariantState(activeConv.id, lastMsg.id, nextVariants, nextIndex);
      await updateConversation(activeConv.id, {
        lastMessagePreview: newVariant.content.slice(0, 140),
      });

      if (payload.usage) {
        await onUsageUpdate(
          payload.usage.inputTokens,
          payload.usage.outputTokens,
          payload.usage.estimatedCostUsd,
        );
      }
      await onRefreshConversations();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate alternative reply.');
    } finally {
      setRegeneratingMsgId(null);
      setRegeneratingStreamText('');
    }
  }

  async function handleSaveMessageEdit(msg: ChatMessage) {
    if (!activeConv) return;
    const trimmed = editingMsgContent.trim();
    if (!trimmed) {
      setErrorMsg('Message content cannot be empty.');
      return;
    }
    setSavingMsgEdit(true);
    setErrorMsg('');
    try {
      const isLastMsg = messages[messages.length - 1]?.id === msg.id;
      if (msg.role === 'user') {
        await updateUserChatMessageContent(activeConv.id, msg.id, trimmed);
        setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, content: trimmed } : m)));
      } else {
        const { variants, activeIndex } = getMessageVariants(msg);
        const updatedVariants = variants.map((v, i) =>
          i === activeIndex ? { ...v, content: trimmed } : v,
        );
        await updateChatMessageVariantState(
          activeConv.id,
          msg.id,
          updatedVariants,
          activeIndex,
        );
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msg.id
              ? { ...m, content: trimmed, variants: updatedVariants, activeVariantIndex: activeIndex }
              : m,
          ),
        );
      }
      if (isLastMsg) {
        await updateConversation(activeConv.id, { lastMessagePreview: trimmed.slice(0, 140) });
        await onRefreshConversations();
      }
      setEditingMsgId(null);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update message.');
    } finally {
      setSavingMsgEdit(false);
    }
  }

  async function handleRewindToMessage(
    idx: number,
    mode: 'keep' | 'remove_inclusive' = 'keep',
  ) {
    if (!activeConv || idx < 0 || idx >= messages.length) return;
    const cutIndex = mode === 'keep' ? idx + 1 : idx;
    if (cutIndex >= messages.length) return;
    const kept = messages.slice(0, cutIndex);
    const toDelete = messages.slice(cutIndex).map((m) => m.id);
    const nextPreview = kept[kept.length - 1]?.content.slice(0, 140) || '';
    setRewinding(true);
    setErrorMsg('');
    setNoticeMsg('');
    try {
      await rewindChatMessages(activeConv.id, toDelete, kept.length, nextPreview);
      setMessages(kept);
      setConfirmRewindMsgId(null);
      setConfirmDeleteMsgId(null);
      setEditingMsgId(null);
      setPinningMsgId(null);
      setNoticeMsg(`Rewound chat by removing ${toDelete.length} message(s).`);
      await onRefreshConversations();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to rewind conversation.');
    } finally {
      setRewinding(false);
    }
  }

  async function handleDeleteSingleMessage(msgId: string) {
    if (!activeConv) return;
    const target = messages.find((m) => m.id === msgId);
    if (!target) return;
    const kept = messages.filter((m) => m.id !== msgId);
    const nextPreview = kept[kept.length - 1]?.content.slice(0, 140) || '';
    setDeletingMsgs(true);
    setErrorMsg('');
    setNoticeMsg('');
    try {
      await rewindChatMessages(activeConv.id, [msgId], kept.length, nextPreview);
      setMessages(kept);
      setConfirmDeleteMsgId(null);
      setConfirmRewindMsgId(null);
      setEditingMsgId(null);
      setPinningMsgId(null);
      setSelectedMsgIds((prev) => prev.filter((id) => id !== msgId));
      await onRefreshConversations();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete message.');
    } finally {
      setDeletingMsgs(false);
    }
  }

  function toggleSelectMessage(msgId: string) {
    setConfirmBulkDelete(false);
    setSelectedMsgIds((prev) =>
      prev.includes(msgId) ? prev.filter((id) => id !== msgId) : [...prev, msgId],
    );
  }

  async function handleDeleteSelectedMessages() {
    if (!activeConv || selectedMsgIds.length === 0) return;
    const deleteSet = new Set(selectedMsgIds);
    const toDelete = messages.filter((m) => deleteSet.has(m.id)).map((m) => m.id);
    if (toDelete.length === 0) return;
    const kept = messages.filter((m) => !deleteSet.has(m.id));
    const nextPreview = kept[kept.length - 1]?.content.slice(0, 140) || '';
    setDeletingMsgs(true);
    setErrorMsg('');
    setNoticeMsg('');
    try {
      await rewindChatMessages(activeConv.id, toDelete, kept.length, nextPreview);
      setMessages(kept);
      setSelectedMsgIds([]);
      setSelectMode(false);
      setConfirmBulkDelete(false);
      setConfirmDeleteMsgId(null);
      setConfirmRewindMsgId(null);
      setEditingMsgId(null);
      setPinningMsgId(null);
      setNoticeMsg(`Deleted ${toDelete.length} selected message(s).`);
      await onRefreshConversations();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete selected messages.');
    } finally {
      setDeletingMsgs(false);
    }
  }

  function openSaveSceneModal(msg: ChatMessage, idx: number) {
    if (!activeConv) return;
    const prevMsg = idx > 0 ? messages[idx - 1] : null;
    const sceneExcerpt =
      prevMsg && msg.role === 'assistant'
        ? `[${prevMsg.speakerName}]: ${prevMsg.content}\n\n[${msg.speakerName}]: ${msg.content}`
        : `[${msg.speakerName}]: ${msg.content}`;

    setSceneModal({
      title: `${activeConv.scenarioTitle || activeConv.title} — Scene`,
      kind: activeConv.continuity === 'non-canon' ? 'Non-Canon Scenario' : 'Scene',
      continuity: 'non-canon',
      summary: msg.content.slice(0, 260),
      content: sceneExcerpt,
      referencedCharacterIds: activeConv.characterIds,
      referencedLoreIds: activeConv.activeLoreIds || [],
    });
  }

  async function handleConfirmSaveScene(e: React.FormEvent) {
    e.preventDefault();
    if (!sceneModal || !sceneModal.title.trim()) return;
    setSavingScene(true);
    setErrorMsg('');
    try {
      await onSaveStoryline(
        {
          id: makeId('story'),
          title: sceneModal.title.trim(),
          kind: sceneModal.kind,
          continuity: sceneModal.continuity,
          parentStorylineId: '',
          chronologyOrder: storylines.length + 1,
          eraOrDate: '',
          summary: sceneModal.summary.trim(),
          content: sceneModal.content.trim(),
          status: 'Active',
          tags: ['Saved from Chat'],
          referencedCharacterIds: sceneModal.referencedCharacterIds,
          referencedLoreIds: sceneModal.referencedLoreIds,
          storyIds: activeConv?.storyId
            ? [activeConv.storyId]
            : activeStoryId && activeStoryId !== 'all'
              ? [activeStoryId]
              : [],
        },
        true,
      );
      setSceneModal(null);
      setNoticeMsg('Scene saved to your Storylines archive.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save scene to Storyline.');
    } finally {
      setSavingScene(false);
    }
  }

  async function handleConsolidateMemory() {
    if (!activeConv || messages.length === 0) return;
    if (!isOnline) {
      setErrorMsg(
        'Auto-Recap requires an internet connection, though you can manually edit the Story Recap or pin facts offline.',
      );
      return;
    }
    setSummarizing(true);
    setErrorMsg('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Session expired.');
      const res = await fetch('/api/roleplay/summarize-memory', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          conversation: activeConv,
          messages,
          settings,
        }),
      });
      const data = (await res.json()) as {
        memorySummary?: string;
        pinnedFacts?: string[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Failed to consolidate memory.');

      const mergedFacts = Array.from(
        new Set([...(activeConv.pinnedFacts || []), ...(data.pinnedFacts || [])]),
      ).slice(0, 40);

      await updateConversation(activeConv.id, {
        memorySummary: data.memorySummary || activeConv.memorySummary,
        pinnedFacts: mergedFacts,
      });
      await onRefreshConversations();
      setNoticeMsg('Auto-Recap updated with latest scene developments.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Memory recap failed.');
    } finally {
      setSummarizing(false);
    }
  }

  async function handleConfirmPinMessage() {
    if (!activeConv || !pinDraftText.trim()) return;
    setSavingPin(true);
    setErrorMsg('');
    try {
      const fact = pinDraftText.trim().slice(0, 380);
      const nextFacts = Array.from(new Set([...(activeConv.pinnedFacts || []), fact])).slice(0, 40);
      await updateConversation(activeConv.id, { pinnedFacts: nextFacts });
      await onRefreshConversations();
      setPinningMsgId(null);
      setPinDraftText('');
      setNoticeMsg('Moment pinned to conversation memory.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to pin memory.');
    } finally {
      setSavingPin(false);
    }
  }

  async function handleSaveSummaryEdit() {
    if (!activeConv) return;
    setSavingSummary(true);
    setErrorMsg('');
    try {
      await updateConversation(activeConv.id, { memorySummary: summaryDraft.trim() });
      await onRefreshConversations();
      setEditingSummary(false);
      setNoticeMsg('Memory summary saved.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update summary.');
    } finally {
      setSavingSummary(false);
    }
  }

  async function handleBranchAlternativeTimeline() {
    if (!activeConv) return;
    const id = makeId('conv');
    await createConversation(uid, {
      id,
      title: `${activeConv.title} (AU Branch)`,
      characterIds: activeConv.characterIds,
      storylineId: activeConv.storylineId,
      storyId: activeConv.storyId || '',
      continuity: 'non-canon',
      scenarioTitle: activeConv.scenarioTitle || 'Alternative Branch',
      scenarioPrompt: activeConv.scenarioPrompt,
      memorySummary: activeConv.memorySummary,
      pinnedFacts: [...(activeConv.pinnedFacts || [])],
      activeLoreIds: [...(activeConv.activeLoreIds || [])],
      userPersonaName: activeConv.userPersonaName,
      userPersonaSummary: activeConv.userPersonaSummary,
      archived: false,
      messageCount: 0,
      lastMessagePreview: 'Branched into an isolated non-canon alternative timeline.',
    });
    await onRefreshConversations();
    setActiveConvId(id);
  }

  async function handleRenameSubmit() {
    if (!activeConv || !renameValue.trim()) return;
    await updateConversation(activeConv.id, { title: renameValue.trim() });
    await onRefreshConversations();
    setRenaming(false);
  }

  async function handleToggleArchive() {
    if (!activeConv) return;
    await updateConversation(activeConv.id, { archived: !activeConv.archived });
    await onRefreshConversations();
  }

  async function handleDeleteConversation() {
    if (!activeConv) return;
    await deleteConversationAndMessages(uid, activeConv.id);
    setConfirmDeleteConv(false);
    setActiveConvId('');
    await onRefreshConversations();
  }

  async function handleAddPinnedFact() {
    if (!activeConv || !newFactInput.trim()) return;
    const nextFacts = [...(activeConv.pinnedFacts || []), newFactInput.trim()].slice(0, 40);
    await updateConversation(activeConv.id, { pinnedFacts: nextFacts });
    setNewFactInput('');
    await onRefreshConversations();
  }

  async function handleRemovePinnedFact(idx: number) {
    if (!activeConv) return;
    const nextFacts = (activeConv.pinnedFacts || []).filter((_, i) => i !== idx);
    await updateConversation(activeConv.id, { pinnedFacts: nextFacts });
    await onRefreshConversations();
  }

  async function handleToggleLorePin(loreId: string) {
    if (!activeConv) return;
    const existing = activeConv.activeLoreIds || [];
    const next = existing.includes(loreId)
      ? existing.filter((x) => x !== loreId)
      : [...existing, loreId];
    await updateConversation(activeConv.id, { activeLoreIds: next });
    await onRefreshConversations();
  }

  return (
    <div className="max-w-[1400px] mx-auto space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#1D1924] dark:text-[#F2ECE2]">
            AI Roleplay Chats
          </h1>
          <p className="text-sm text-[#544B61] dark:text-[#ABA1B8]">
            Isolated continuity scenes grounded in your character dossiers, lore archive, and
            storylines.
          </p>
        </div>

        <button
          type="button"
          onClick={openNewChatDialog}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold hover:bg-[#D5B26E] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>New Conversation</span>
        </button>
      </div>

      {/* Main Chat Architecture */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch min-h-[700px]">
        {/* Left Conversation Sidebar */}
        <div className="lg:col-span-3 rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-4 flex flex-col gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#7B7188] dark:text-[#8E849C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search chats…"
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-xs focus:outline-none focus:border-[#C6A15B]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EAE4D9] dark:bg-[#120E18]">
            <button
              type="button"
              onClick={() => setShowArchived(false)}
              className={`flex-1 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                !showArchived
                  ? 'bg-white dark:bg-[#251D31] text-[#1D1924] dark:text-[#E8D5B5]'
                  : 'text-[#544B61] dark:text-[#8E849C]'
              }`}
            >
              Active
            </button>
            <button
              type="button"
              onClick={() => setShowArchived(true)}
              className={`flex-1 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                showArchived
                  ? 'bg-white dark:bg-[#251D31] text-[#1D1924] dark:text-[#E8D5B5]'
                  : 'text-[#544B61] dark:text-[#8E849C]'
              }`}
            >
              Archived
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#EAE4D9] dark:divide-[#282033] max-h-[580px]">
            {filteredConversations.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#7B7188] dark:text-[#8E849C]">
                {showArchived ? 'No archived conversations.' : 'No active conversations yet.'}
              </p>
            ) : (
              filteredConversations.map((conv) => {
                const active = conv.id === activeConvId;
                const leadChar = characters.find((c) => c.id === conv.characterIds[0]);
                const img = sanitizeImageSrc(leadChar?.imageUrl);
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setActiveConvId(conv.id)}
                    className={`w-full py-3 px-2.5 flex items-start gap-2.5 text-left rounded-lg transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#4D2B63]/10 dark:bg-[#C6A15B]/12'
                        : 'hover:bg-[#FAF8F4] dark:hover:bg-[#1F1829]'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-lg overflow-hidden border border-[#DDD6C9] dark:border-[#32283E] bg-[#221B2C] shrink-0 flex items-center justify-center mt-0.5">
                      {img ? (
                        <img
                          src={img}
                          alt={conv.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="font-display text-sm text-[#C6A15B]">
                          {conv.title.charAt(0)}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#1D1924] dark:text-[#EDE8F0] truncate">
                        {conv.title}
                      </p>
                      <p className="text-[11px] text-[#7B7188] dark:text-[#8E849C] truncate">
                        {conv.continuity === 'canon' ? 'Canon' : 'Non-Canon'} ·{' '}
                        <span className="font-mono-tabular">{conv.messageCount}</span> turns
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Center Chat Stage */}
        <div
          className={`${
            showMemoryDrawer && activeConv ? 'lg:col-span-6' : 'lg:col-span-9'
          } rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] flex flex-col overflow-hidden`}
        >
          {activeConv ? (
            <>
              {/* Conversation Top Bar */}
              <div className="px-5 py-3.5 border-b border-[#EAE4D9] dark:border-[#2C2338] flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  {renaming ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        className="px-2.5 py-1 rounded border border-[#C6A15B] bg-[#FAF8F4] dark:bg-[#120E18] text-sm w-full max-w-xs"
                      />
                      <button
                        type="button"
                        onClick={handleRenameSubmit}
                        className="p-1.5 rounded bg-[#C6A15B] text-[#140F1A] cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenaming(false)}
                        className="p-1.5 rounded border border-[#32283E] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="font-display text-xl font-semibold text-[#1D1924] dark:text-[#F2ECE2] truncate">
                          {activeConv.title}
                        </h2>
                        <button
                          type="button"
                          onClick={() => {
                            setRenameValue(activeConv.title);
                            setRenaming(true);
                          }}
                          title="Rename conversation"
                          className="p-1 text-[#7B7188] hover:text-[#C6A15B] cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-xs text-[#7B7188] dark:text-[#8E849C] truncate">
                        {activeCharacters.map((c) => c.fullName.split(',')[0]).join(', ')} ·{' '}
                        {activeConv.continuity === 'canon'
                          ? 'Canon Continuity'
                          : 'Non-Canon / Alternative Timeline'}
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {messages.length > 0 && (
                    <button
                      type="button"
                      disabled={sending || Boolean(regeneratingMsgId)}
                      onClick={() => {
                        setSelectMode((v) => !v);
                        setSelectedMsgIds([]);
                        setConfirmBulkDelete(false);
                        setConfirmDeleteMsgId(null);
                        setConfirmRewindMsgId(null);
                      }}
                      title={selectMode ? 'Exit message selection' : 'Pick messages to delete'}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-40 ${
                        selectMode
                          ? 'border-red-500/60 bg-red-500/10 text-red-600 dark:text-red-400'
                          : 'border-[#DDD6C9] dark:border-[#32283E] text-[#544B61] dark:text-[#ABA1B8] hover:border-[#C6A15B] hover:text-[#C6A15B]'
                      }`}
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{selectMode ? 'Done' : 'Pick Delete'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleBranchAlternativeTimeline}
                    title="Branch as Non-Canon AU"
                    className="p-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-[#544B61] dark:text-[#ABA1B8] hover:border-[#C6A15B] hover:text-[#C6A15B] cursor-pointer"
                  >
                    <GitFork className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleArchive}
                    title={activeConv.archived ? 'Restore conversation' : 'Archive conversation'}
                    className="p-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-[#544B61] dark:text-[#ABA1B8] hover:border-[#C6A15B] cursor-pointer"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteConv((v) => !v)}
                    title="Delete conversation"
                    className="p-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-[#544B61] dark:text-[#ABA1B8] hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMemoryDrawer((v) => !v)}
                    title="Toggle Memory & Lore Panel"
                    className="p-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-[#8F6A28] dark:text-[#C6A15B] hover:bg-[#C6A15B]/10 cursor-pointer"
                  >
                    {showMemoryDrawer ? (
                      <PanelRightClose className="w-4 h-4" />
                    ) : (
                      <PanelRightOpen className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {confirmDeleteConv && (
                <div className="px-5 py-3 bg-red-950/20 border-b border-red-500/30 flex items-center justify-between gap-3">
                  <span className="text-xs text-red-400">
                    Delete this conversation and its entire message history?
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteConv(false)}
                      className="px-2.5 py-1 text-xs rounded border border-[#3E324D] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteConversation}
                      className="px-2.5 py-1 text-xs rounded bg-red-600 text-white font-medium cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}

              {/* Scenario Banner */}
              {(activeConv.scenarioTitle || activeConv.scenarioPrompt) && (
                <div className="px-5 py-3 bg-[#FAF8F4] dark:bg-[#120E18] border-b border-[#EAE4D9] dark:border-[#282033]">
                  <p className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                    {activeConv.scenarioTitle || 'Opening Scenario'}
                  </p>
                  {activeConv.scenarioPrompt && (
                    <p className="text-xs text-[#544B61] dark:text-[#ABA1B8] mt-0.5 leading-relaxed">
                      {activeConv.scenarioPrompt}
                    </p>
                  )}
                </div>
              )}

              {/* Multi-Select Pick & Delete Toolbar */}
              {selectMode && messages.length > 0 && (
                <div className="px-5 py-2.5 bg-red-50 dark:bg-red-950/20 border-b border-red-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-red-700 dark:text-red-300">
                      {selectedMsgIds.length} message(s) picked
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmBulkDelete(false);
                        if (selectedMsgIds.length === messages.length) {
                          setSelectedMsgIds([]);
                        } else {
                          setSelectedMsgIds(messages.map((m) => m.id));
                        }
                      }}
                      className="text-xs underline text-[#544B61] dark:text-[#ABA1B8] hover:text-[#C6A15B] cursor-pointer"
                    >
                      {selectedMsgIds.length === messages.length ? 'Clear all' : 'Select all'}
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {confirmBulkDelete ? (
                      <>
                        <span className="text-red-700 dark:text-red-300 font-medium">
                          Permanently delete {selectedMsgIds.length}?
                        </span>
                        <button
                          type="button"
                          onClick={() => setConfirmBulkDelete(false)}
                          className="px-2.5 py-1 rounded border border-[#DDD6C9] dark:border-[#3E324D] text-[#544B61] dark:text-[#EDE8F0] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={deletingMsgs}
                          onClick={handleDeleteSelectedMessages}
                          className="px-2.5 py-1 rounded bg-red-600 text-white font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {deletingMsgs ? 'Deleting…' : 'Confirm Delete'}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectMode(false);
                            setSelectedMsgIds([]);
                          }}
                          className="px-2.5 py-1 rounded border border-[#DDD6C9] dark:border-[#3E324D] text-[#544B61] dark:text-[#EDE8F0] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={selectedMsgIds.length === 0 || deletingMsgs}
                          onClick={() => setConfirmBulkDelete(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-red-600 text-white font-semibold cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete Picked ({selectedMsgIds.length})</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Message Thread */}
              <div className="flex-1 overflow-y-auto p-5 space-y-5 max-h-[520px]">
                {loadingMsgs ? (
                  <p className="text-sm text-center py-8 text-[#7B7188]">
                    Loading conversation transcript…
                  </p>
                ) : messages.length === 0 ? (
                  <div className="py-12 text-center space-y-3 max-w-md mx-auto">
                    <p className="font-display text-2xl text-[#1D1924] dark:text-[#E8D5B5]">
                      The Scene Awaits
                    </p>
                    <p className="text-sm text-[#7B7188] dark:text-[#8E849C] leading-relaxed">
                      Write your opening action or dialogue below. The AI will retrieve relevant
                      character profiles, world lore, and storylines automatically—and will never
                      speak or act for your character.
                    </p>
                  </div>
                ) : (
                  messages.map((msg, idx) => {
                    const isUser = msg.role === 'user';
                    const speakerChar = msg.speakerCharacterId
                      ? characters.find((c) => c.id === msg.speakerCharacterId)
                      : activeCharacters[0];
                    const avatar = !isUser ? sanitizeImageSrc(speakerChar?.imageUrl) : '';
                    const isLastMsg = idx === messages.length - 1;
                    const hasPrecedingUserTurn = messages.slice(0, idx).some((m) => m.role === 'user');
                    const { variants, activeIndex } = !isUser
                      ? getMessageVariants(msg)
                      : { variants: [], activeIndex: 0 };
                    const isRegeneratingThis = regeneratingMsgId === msg.id;
                    const slideClass =
                      swipeAnim?.msgId === msg.id
                        ? swipeAnim.dir === 'right'
                          ? 'animate-slide-from-right'
                          : 'animate-slide-from-left'
                        : '';

                    const isSelected = selectMode && selectedMsgIds.includes(msg.id);

                    return (
                      <div
                        key={msg.id}
                        className={`flex items-start gap-3.5 ${isUser ? 'justify-end' : 'justify-start'}`}
                      >
                        {selectMode && (
                          <button
                            type="button"
                            onClick={() => toggleSelectMessage(msg.id)}
                            aria-label={isSelected ? 'Deselect message' : 'Select message'}
                            className={`mt-2 p-1 rounded transition-colors cursor-pointer shrink-0 ${
                              isSelected
                                ? 'text-red-500'
                                : 'text-[#7B7188] hover:text-[#C6A15B]'
                            }`}
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        )}

                        {!isUser && (
                          <div className="w-9 h-9 rounded-lg overflow-hidden border border-[#DDD6C9] dark:border-[#32283E] bg-[#221B2C] shrink-0 flex items-center justify-center mt-0.5">
                            {avatar ? (
                              <img
                                src={avatar}
                                alt={msg.speakerName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="font-display text-sm text-[#C6A15B]">
                                {msg.speakerName.charAt(0)}
                              </span>
                            )}
                          </div>
                        )}

                        <div
                          onClick={selectMode ? () => toggleSelectMessage(msg.id) : undefined}
                          onTouchStart={
                            !selectMode && !isUser && isLastMsg && hasPrecedingUserTurn
                              ? (e) => {
                                  touchStartXRef.current = e.touches[0]?.clientX ?? null;
                                }
                              : undefined
                          }
                          onTouchEnd={
                            !selectMode && !isUser && isLastMsg && hasPrecedingUserTurn
                              ? (e) => {
                                  const startX = touchStartXRef.current;
                                  touchStartXRef.current = null;
                                  const endX = e.changedTouches[0]?.clientX;
                                  if (startX === null || endX === undefined) return;
                                  const deltaX = endX - startX;
                                  if (deltaX > 55 && activeIndex > 0) {
                                    handleSelectVariant(msg, activeIndex - 1, 'left');
                                  } else if (deltaX < -55) {
                                    if (activeIndex < variants.length - 1) {
                                      handleSelectVariant(msg, activeIndex + 1, 'right');
                                    } else {
                                      handleRegenerateLast();
                                    }
                                  }
                                }
                              : undefined
                          }
                          className={`max-w-[85%] rounded-xl px-4 py-3 space-y-2 overflow-hidden transition-all ${
                            selectMode ? 'cursor-pointer' : ''
                          } ${isSelected ? 'ring-2 ring-red-500/80' : ''} ${
                            isUser
                              ? 'bg-[#4D2B63] text-[#F7F3FA] dark:bg-[#3A224B]'
                              : 'bg-[#FAF8F4] dark:bg-[#120E18] border border-[#EAE4D9] dark:border-[#2C2338] text-[#1D1924] dark:text-[#EDE8F0]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span
                              className={`text-xs font-semibold ${
                                isUser
                                  ? 'text-[#E8D5B5]'
                                  : 'text-[#8F6A28] dark:text-[#C6A15B]'
                              }`}
                            >
                              {msg.speakerName}
                            </span>

                            {!sending && !isRegeneratingThis && !selectMode && (
                              <div className="flex items-center gap-2 shrink-0">
                                {!isUser && isLastMsg && hasPrecedingUserTurn && (
                                  <button
                                    type="button"
                                    disabled={!isOnline || variants.length >= 15}
                                    onClick={handleRegenerateLast}
                                    title={
                                      !isOnline
                                        ? 'Requires internet connection'
                                        : 'Generate a new response slide'
                                    }
                                    className="inline-flex items-center gap-1 text-[11px] text-[#7B7188] hover:text-[#C6A15B] cursor-pointer disabled:opacity-40"
                                  >
                                    <RefreshCw className="w-3 h-3" />
                                    <span>Regenerate</span>
                                  </button>
                                )}

                                {!isUser && (
                                  <button
                                    type="button"
                                    onClick={() => openSaveSceneModal(msg, idx)}
                                    title="Save scene to Storylines"
                                    aria-label="Save scene to Storylines"
                                    className="text-[#7B7188] hover:text-[#C6A15B] cursor-pointer"
                                  >
                                    <BookmarkPlus className="w-3.5 h-3.5" />
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => {
                                    const snippet = msg.content.replace(/\s+/g, ' ').trim().slice(0, 220);
                                    setPinningMsgId((cur) => (cur === msg.id ? null : msg.id));
                                    setPinDraftText(`${msg.speakerName}: ${snippet}`);
                                    setConfirmRewindMsgId(null);
                                    setConfirmDeleteMsgId(null);
                                  }}
                                  title="Pin this moment to chat memory"
                                  aria-label="Pin this moment to chat memory"
                                  className={`${
                                    isUser
                                      ? 'text-[#D6C6E3] hover:text-[#E8D5B5]'
                                      : 'text-[#7B7188] hover:text-[#C6A15B]'
                                  } cursor-pointer`}
                                >
                                  <Pin className="w-3 h-3" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMsgId(msg.id);
                                    setEditingMsgContent(msg.content);
                                    setConfirmRewindMsgId(null);
                                    setConfirmDeleteMsgId(null);
                                    setPinningMsgId(null);
                                  }}
                                  title="Edit message"
                                  aria-label="Edit message"
                                  className={`${
                                    isUser
                                      ? 'text-[#D6C6E3] hover:text-[#E8D5B5]'
                                      : 'text-[#7B7188] hover:text-[#C6A15B]'
                                  } cursor-pointer`}
                                >
                                  <Edit2 className="w-3 h-3" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmRewindMsgId((cur) => (cur === msg.id ? null : msg.id));
                                    setConfirmDeleteMsgId(null);
                                    setPinningMsgId(null);
                                    setEditingMsgId(null);
                                  }}
                                  title={
                                    isLastMsg
                                      ? 'Rewind past this message'
                                      : 'Rewind chat to this point'
                                  }
                                  aria-label="Rewind chat to this point"
                                  className={`${
                                    isUser
                                      ? 'text-[#D6C6E3] hover:text-amber-300'
                                      : 'text-[#7B7188] hover:text-amber-500'
                                  } cursor-pointer`}
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteMsgId((cur) => (cur === msg.id ? null : msg.id));
                                    setConfirmRewindMsgId(null);
                                    setPinningMsgId(null);
                                    setEditingMsgId(null);
                                  }}
                                  title="Delete this message"
                                  aria-label="Delete this message"
                                  className={`${
                                    isUser
                                      ? 'text-[#D6C6E3] hover:text-red-300'
                                      : 'text-[#7B7188] hover:text-red-500'
                                  } cursor-pointer`}
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            )}

                            {isRegeneratingThis && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-[#C6A15B]">
                                <RefreshCw className="w-3 h-3 animate-spin" />
                                <span>Streaming…</span>
                              </span>
                            )}
                          </div>

                          {pinningMsgId === msg.id && (
                            <div className="p-2.5 rounded-lg border border-[#C6A15B]/50 bg-white dark:bg-[#17121E] text-[#1D1924] dark:text-[#EDE8F0] space-y-2 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[#8F6A28] dark:text-[#C6A15B] flex items-center gap-1.5">
                                  <Pin className="w-3 h-3" />
                                  <span>Pin Memory Fact</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setPinningMsgId(null)}
                                  className="text-[#7B7188] hover:text-[#1D1924] dark:hover:text-[#EDE8F0] cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                              <input
                                type="text"
                                value={pinDraftText}
                                onChange={(e) => setPinDraftText(e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-xs"
                              />
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setPinningMsgId(null)}
                                  className="px-2 py-1 rounded border border-[#DDD6C9] dark:border-[#32283E] text-[11px] cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={savingPin || !pinDraftText.trim()}
                                  onClick={handleConfirmPinMessage}
                                  className="px-2.5 py-1 rounded bg-[#C6A15B] text-[#140F1A] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  {savingPin ? 'Pinning…' : 'Pin Fact'}
                                </button>
                              </div>
                            </div>
                          )}

                          {confirmDeleteMsgId === msg.id && (
                            <div className="p-2.5 rounded-lg border border-red-500/40 bg-red-50 dark:bg-red-950/25 flex flex-wrap items-center justify-between gap-2 text-xs text-[#1D1924] dark:text-[#EDE8F0]">
                              <span className="text-red-700 dark:text-red-300 font-medium">
                                Delete this message?
                              </span>
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteMsgId(null)}
                                  className="px-2 py-1 rounded border border-[#DDD6C9] dark:border-[#3E324D] text-[11px] cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingMsgs}
                                  onClick={() => handleDeleteSingleMessage(msg.id)}
                                  className="px-2.5 py-1 rounded bg-red-600 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  {deletingMsgs ? 'Deleting…' : 'Delete'}
                                </button>
                              </div>
                            </div>
                          )}

                          {confirmRewindMsgId === msg.id && (
                            <div className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-950/25 flex flex-wrap items-center justify-between gap-2 text-xs text-[#1D1924] dark:text-[#E8D5B5]">
                              <span>
                                {isLastMsg
                                  ? 'Rewind past this message (remove it to step back)?'
                                  : `Rewind chat to here (${messages.length - 1 - idx} later message(s) after this)?`}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setConfirmRewindMsgId(null)}
                                  className="px-2 py-1 rounded border border-[#DDD6C9] dark:border-[#3E324D] text-[11px] cursor-pointer"
                                >
                                  Cancel
                                </button>
                                {!isLastMsg && (
                                  <button
                                    type="button"
                                    disabled={rewinding}
                                    onClick={() => handleRewindToMessage(idx, 'keep')}
                                    className="px-2.5 py-1 rounded bg-amber-600 text-white text-[11px] font-medium cursor-pointer disabled:opacity-50"
                                  >
                                    {rewinding ? 'Rewinding…' : 'Keep this & rewind'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={rewinding}
                                  onClick={() => handleRewindToMessage(idx, 'remove_inclusive')}
                                  className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer disabled:opacity-50 ${
                                    isLastMsg
                                      ? 'bg-amber-600 text-white'
                                      : 'border border-amber-500/60 text-amber-800 dark:text-amber-300 hover:bg-amber-500/15'
                                  }`}
                                >
                                  {rewinding
                                    ? 'Rewinding…'
                                    : isLastMsg
                                      ? 'Rewind'
                                      : 'Remove this & after'}
                                </button>
                              </div>
                            </div>
                          )}

                          {editingMsgId === msg.id ? (
                            <div className="space-y-2 pt-1">
                              <textarea
                                rows={4}
                                value={editingMsgContent}
                                onChange={(e) => setEditingMsgContent(e.target.value)}
                                className="w-full px-3 py-2 rounded-lg border border-[#C6A15B] bg-white dark:bg-[#17121E] text-[#1D1924] dark:text-[#EDE8F0] text-sm leading-relaxed"
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingMsgId(null)}
                                  className="px-2.5 py-1 rounded border border-[#DDD6C9] dark:border-[#32283E] text-xs text-[#544B61] dark:text-[#ABA1B8] cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={savingMsgEdit || !editingMsgContent.trim()}
                                  onClick={() => handleSaveMessageEdit(msg)}
                                  className="px-3 py-1 rounded bg-[#C6A15B] text-[#140F1A] text-xs font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  {savingMsgEdit ? 'Saving…' : 'Save Edit'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div
                              key={`${msg.id}-${activeIndex}`}
                              className={`text-[14.5px] leading-relaxed whitespace-pre-wrap ${slideClass}`}
                            >
                              {isRegeneratingThis ? (
                                regeneratingStreamText ? (
                                  renderFormattedProse(regeneratingStreamText)
                                ) : (
                                  <span className="text-xs italic text-[#8F6A28] dark:text-[#C6A15B]">
                                    Sliding in an alternative response…
                                  </span>
                                )
                              ) : (
                                renderFormattedProse(msg.content)
                              )}
                            </div>
                          )}

                          {!isUser && (variants.length > 1 || (isLastMsg && hasPrecedingUserTurn)) && !sending && (
                            <div className="pt-1.5 flex items-center justify-between gap-3 border-t border-[#EAE4D9] dark:border-[#251D30]">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={activeIndex === 0 || isRegeneratingThis}
                                  onClick={() => handleSelectVariant(msg, activeIndex - 1, 'left')}
                                  aria-label="Previous response variation"
                                  className="p-1 rounded border border-[#DDD6C9] dark:border-[#32283E] text-[#544B61] dark:text-[#ABA1B8] hover:border-[#C6A15B] hover:text-[#C6A15B] disabled:opacity-35 cursor-pointer"
                                >
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                                <span className="px-2 font-mono-tabular text-[11px] text-[#7B7188] dark:text-[#ABA1B8]">
                                  {activeIndex + 1} / {variants.length}
                                </span>
                                <button
                                  type="button"
                                  disabled={
                                    isRegeneratingThis ||
                                    (!isLastMsg && activeIndex >= variants.length - 1) ||
                                    (activeIndex >= variants.length - 1 &&
                                      (!isOnline || variants.length >= 15))
                                  }
                                  onClick={() => {
                                    if (activeIndex < variants.length - 1) {
                                      handleSelectVariant(msg, activeIndex + 1, 'right');
                                    } else if (isLastMsg && isOnline) {
                                      handleRegenerateLast();
                                    }
                                  }}
                                  aria-label={
                                    activeIndex < variants.length - 1
                                      ? 'Next response variation'
                                      : 'Generate next response variation'
                                  }
                                  title={
                                    activeIndex < variants.length - 1
                                      ? 'Next response'
                                      : !isOnline
                                        ? 'Requires internet to generate new response'
                                        : 'Swipe to generate a new response'
                                  }
                                  className="p-1 rounded border border-[#DDD6C9] dark:border-[#32283E] text-[#544B61] dark:text-[#ABA1B8] hover:border-[#C6A15B] hover:text-[#C6A15B] disabled:opacity-35 cursor-pointer"
                                >
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              {variants.length > 1 && isLastMsg && (
                                <span className="text-[10.5px] text-[#7B7188] dark:text-[#8E849C]">
                                  Selected reply guides next turn
                                </span>
                              )}
                            </div>
                          )}

                          {!isUser && msg.retrievedContext && msg.retrievedContext.length > 0 && (
                            <p className="pt-1.5 border-t border-[#EAE4D9] dark:border-[#251D30] text-[11px] text-[#7B7188] dark:text-[#7C728A]">
                              Context used:{' '}
                              {msg.retrievedContext.map((r) => r.title).join(' · ')}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}

                {sending && streamingDraft && (
                  <div className="flex gap-3.5 justify-start">
                    <div className="w-9 h-9 rounded-lg overflow-hidden border border-[#DDD6C9] dark:border-[#32283E] bg-[#221B2C] shrink-0 flex items-center justify-center mt-0.5">
                      <span className="font-display text-sm text-[#C6A15B]">
                        {streamingDraft.speakerName.charAt(0)}
                      </span>
                    </div>
                    <div className="max-w-[85%] rounded-xl px-4 py-3 space-y-2 bg-[#FAF8F4] dark:bg-[#120E18] border border-[#C6A15B]/50 text-[#1D1924] dark:text-[#EDE8F0]">
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                          {streamingDraft.speakerName}
                        </span>
                        <span className="text-[11px] text-[#8F6A28] dark:text-[#C6A15B]">
                          Streaming…
                        </span>
                      </div>
                      <div className="text-[14.5px] leading-relaxed whitespace-pre-wrap">
                        {streamingDraft.content ? (
                          renderFormattedProse(streamingDraft.content)
                        ) : (
                          <span className="text-xs italic text-[#7B7188] dark:text-[#8E849C]">
                            Retrieving character lore and composing reply…
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Notice / Error Bar */}
              {noticeMsg && (
                <div className="mx-5 mb-2 p-2.5 rounded-lg border border-emerald-500/40 bg-emerald-950/15 text-xs text-emerald-400 flex items-center justify-between gap-2">
                  <span>{noticeMsg}</span>
                  <button
                    type="button"
                    onClick={() => setNoticeMsg('')}
                    className="text-emerald-400 hover:opacity-75 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {errorMsg && (
                <div className="mx-5 mb-2 p-3 rounded-lg border border-red-500/40 bg-red-950/20 text-xs text-red-400">
                  {errorMsg}
                </div>
              )}

              {!isOnline && (
                <div className="mx-5 mb-2 p-2.5 rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-950/25 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                  <WifiOff className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Offline — Reading, editing, pinning, rewinding, and deleting messages work
                    offline. Connect to the internet to chat with AI.
                  </span>
                </div>
              )}

              {/* Message Composer + Narrator Whisper Direction */}
              <div className="p-4 border-t border-[#EAE4D9] dark:border-[#2C2338] space-y-2.5 bg-[#FAF8F4]/70 dark:bg-[#130F1A]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    {activeCharacters.length > 1 && (
                      <div className="flex items-center gap-1.5">
                        <span className="text-[#7B7188] dark:text-[#8E849C]">Next Responder:</span>
                        <select
                          value={targetCharacterId}
                          onChange={(e) => setTargetCharacterId(e.target.value)}
                          className="px-2.5 py-1 rounded border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-xs"
                        >
                          <option value="">Scene Flow (All Present)</option>
                          {activeCharacters.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.fullName}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowWhisperBar((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs transition-colors cursor-pointer ${
                        showWhisperBar || directorNote.trim()
                          ? 'border-[#C6A15B] bg-[#C6A15B]/12 text-[#8F6A28] dark:text-[#E8D5B5]'
                          : 'border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-[#544B61] dark:text-[#ABA1B8] hover:border-[#C6A15B]'
                      }`}
                    >
                      <Feather className="w-3 h-3 text-[#C6A15B]" />
                      <span>
                        {directorNote.trim() ? 'Narrator Whisper Active' : 'Narrator Whisper'}
                      </span>
                    </button>
                  </div>

                  {!showMemoryDrawer && messages.length >= 12 && !activeConv.memorySummary && (
                    <button
                      type="button"
                      disabled={!isOnline || summarizing}
                      onClick={handleConsolidateMemory}
                      title={!isOnline ? 'Requires internet connection' : 'Auto-Recap Long Chat'}
                      className="inline-flex items-center gap-1 text-[11px] text-[#8F6A28] dark:text-[#C6A15B] hover:underline disabled:opacity-40 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{summarizing ? 'Recapping…' : 'Auto-Recap Long Chat'}</span>
                    </button>
                  )}
                </div>

                {(showWhisperBar || directorNote.trim().length > 0) && (
                  <div className="p-2.5 rounded-xl border border-[#C6A15B]/45 bg-[#FFFBF2] dark:bg-[#181320] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#8F6A28] dark:text-[#C6A15B] flex items-center gap-1.5">
                        <Feather className="w-3 h-3" />
                        <span>Private Scene Direction (Guides next reply &amp; regenerations)</span>
                      </span>
                      <div className="flex items-center gap-3">
                        <label className="flex items-center gap-1.5 text-[11px] text-[#544B61] dark:text-[#ABA1B8] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={directorSticky}
                            onChange={(e) => setDirectorSticky(e.target.checked)}
                            className="accent-[#C6A15B]"
                          />
                          <span>Keep active across turns</span>
                        </label>
                        {directorNote && (
                          <button
                            type="button"
                            onClick={() => setDirectorNote('')}
                            className="text-[11px] text-[#7B7188] hover:text-red-500 cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>

                    <input
                      type="text"
                      value={directorNote}
                      onChange={(e) => setDirectorNote(e.target.value)}
                      placeholder='e.g., "Have him notice the torn letter in her glove" or "Shift tone to playful banter"…'
                      className="w-full px-3 py-1.5 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#120E18] text-xs focus:outline-none focus:border-[#C6A15B]"
                    />

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-[#7B7188] dark:text-[#8E849C]">Quick cues:</span>
                      {[
                        'Notice a hidden detail',
                        'Raise emotional tension',
                        'Softer, warmer tone',
                        'Introduce an interruption',
                      ].map((cue) => (
                        <button
                          key={cue}
                          type="button"
                          onClick={() => setDirectorNote(cue)}
                          className="px-2 py-0.5 rounded border border-[#DDD6C9] dark:border-[#32283E] text-[#544B61] dark:text-[#C4BBD0] hover:border-[#C6A15B] cursor-pointer"
                        >
                          {cue}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex gap-2.5 items-end">
                  <textarea
                    rows={2}
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (isOnline && !sending && inputText.trim()) handleSendTurn();
                      }
                    }}
                    placeholder={
                      isOnline
                        ? `Write ${activeConv.userPersonaName || 'your'} dialogue or action (*wrap actions in asterisks*)…`
                        : 'You are offline — connect to the internet to send new AI chat turns…'
                    }
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-sm leading-relaxed resize-none focus:outline-none focus:border-[#C6A15B]"
                  />
                  <button
                    type="button"
                    disabled={!isOnline || sending || !inputText.trim()}
                    onClick={() => handleSendTurn()}
                    title={!isOnline ? 'Requires internet connection' : 'Send message'}
                    className="px-4 py-3 rounded-xl bg-[#C6A15B] text-[#140F1A] font-semibold text-sm hover:bg-[#D5B26E] transition-colors disabled:opacity-50 cursor-pointer shrink-0 inline-flex items-center gap-1.5"
                  >
                    <Send className="w-4 h-4" />
                    <span className="hidden sm:inline">{isOnline ? 'Send' : 'Offline'}</span>
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-4">
              <h2 className="font-display text-2xl text-[#1D1924] dark:text-[#E8D5B5]">
                Start a Roleplay Conversation
              </h2>
              <p className="text-sm text-[#7B7188] dark:text-[#8E849C] max-w-md">
                Choose one or more characters from your archive, set a canon or non-canon scenario,
                and step into your world.
              </p>
              <button
                type="button"
                onClick={openNewChatDialog}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create Conversation</span>
              </button>
            </div>
          )}
        </div>

        {/* Right Dual-Memory & Lore Context Drawer */}
        {showMemoryDrawer && activeConv && (
          <div className="lg:col-span-3 rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-4 space-y-5 max-h-[700px] overflow-y-auto">
            {/* Conversation Memory */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Brain className="w-4 h-4 text-[#C6A15B]" />
                  <h3 className="text-xs font-semibold tracking-wider text-[#8F6A28] dark:text-[#C6A15B]">
                    Pinned Memory &amp; Recap
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={!isOnline || summarizing || messages.length === 0}
                  onClick={handleConsolidateMemory}
                  title={
                    !isOnline
                      ? 'Auto-Recap requires internet connection'
                      : 'Summarize the conversation so far into memory'
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8F6A28] dark:text-[#C6A15B] hover:underline disabled:opacity-40 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{summarizing ? 'Recapping…' : 'Auto-Recap'}</span>
                </button>
              </div>

              <p className="text-[11px] text-[#7B7188] dark:text-[#8E849C]">
                Hover any message and click the pin icon to lock key moments, or generate an
                auto-recap anytime.
              </p>

              {messages.length >= 12 && !activeConv.memorySummary && !editingSummary && (
                <div className="p-2.5 rounded-lg border border-[#C6A15B]/40 bg-[#C6A15B]/10 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#1D1924] dark:text-[#E8D5B5]">
                    {messages.length} turns recorded — update story recap?
                  </span>
                  <button
                    type="button"
                    disabled={!isOnline || summarizing}
                    onClick={handleConsolidateMemory}
                    title={!isOnline ? 'Requires internet connection' : 'Generate Auto-Recap'}
                    className="px-2 py-1 rounded bg-[#C6A15B] text-[#140F1A] font-semibold shrink-0 cursor-pointer disabled:opacity-40"
                  >
                    {summarizing ? 'Working…' : 'Recap'}
                  </button>
                </div>
              )}

              {editingSummary ? (
                <div className="space-y-2">
                  <textarea
                    rows={4}
                    value={summaryDraft}
                    onChange={(e) => setSummaryDraft(e.target.value)}
                    placeholder="Write or refine the recap for this conversation…"
                    className="w-full p-2.5 rounded-lg border border-[#C6A15B] bg-[#FAF8F4] dark:bg-[#120E18] text-xs leading-relaxed"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingSummary(false)}
                      className="px-2.5 py-1 rounded border border-[#DDD6C9] dark:border-[#32283E] text-[11px] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingSummary}
                      onClick={handleSaveSummaryEdit}
                      className="px-2.5 py-1 rounded bg-[#C6A15B] text-[#140F1A] text-[11px] font-semibold cursor-pointer"
                    >
                      {savingSummary ? 'Saving…' : 'Save Recap'}
                    </button>
                  </div>
                </div>
              ) : activeConv.memorySummary ? (
                <div className="p-2.5 rounded-lg bg-[#FAF8F4] dark:bg-[#120E18] border border-[#EAE4D9] dark:border-[#282033] space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                      Story Recap
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSummaryDraft(activeConv.memorySummary);
                        setEditingSummary(true);
                      }}
                      className="text-[10px] text-[#7B7188] hover:text-[#C6A15B] cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>
                  <p className="text-xs leading-relaxed text-[#2D2736] dark:text-[#D9D1E3]">
                    {activeConv.memorySummary}
                  </p>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSummaryDraft('');
                    setEditingSummary(true);
                  }}
                  className="text-[11px] text-[#7B7188] hover:text-[#C6A15B] underline cursor-pointer"
                >
                  + Write manual recap note
                </button>
              )}

              <div className="space-y-1.5">
                {(activeConv.pinnedFacts || []).map((fact, idx) => (
                  <div
                    key={idx}
                    className="flex items-start justify-between gap-2 p-2 rounded bg-[#FAF8F4] dark:bg-[#120E18] border border-[#EAE4D9] dark:border-[#282033] text-[11px]"
                  >
                    <span className="text-[#2D2736] dark:text-[#D9D1E3]">{fact}</span>
                    <button
                      type="button"
                      onClick={() => handleRemovePinnedFact(idx)}
                      className="text-[#7B7188] hover:text-red-500 shrink-0 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newFactInput}
                  onChange={(e) => setNewFactInput(e.target.value)}
                  placeholder="Pin a scene event…"
                  className="flex-1 px-2.5 py-1.5 rounded border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddPinnedFact}
                  className="px-2.5 py-1.5 rounded bg-[#C6A15B] text-[#140F1A] text-xs font-semibold cursor-pointer"
                >
                  Pin
                </button>
              </div>
            </div>

            {/* Universe & Lore Context */}
            <div className="pt-4 border-t border-[#EAE4D9] dark:border-[#2C2338] space-y-2.5">
              <div className="flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-[#C6A15B]" />
                <h3 className="text-xs font-semibold tracking-wider text-[#8F6A28] dark:text-[#C6A15B]">
                  Pinned Lore Context
                </h3>
              </div>
              <p className="text-[11px] text-[#7B7188] dark:text-[#8E849C]">
                Relevant lore is retrieved automatically each turn; check entries to force-include
                them.
              </p>
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {lore.map((entry) => (
                  <label
                    key={entry.id}
                    className="flex items-start gap-2 text-xs text-[#2D2736] dark:text-[#D9D1E3] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={(activeConv.activeLoreIds || []).includes(entry.id)}
                      onChange={() => handleToggleLorePin(entry.id)}
                      className="accent-[#C6A15B] mt-0.5"
                    />
                    <span className="truncate">
                      {entry.title}{' '}
                      <span className="text-[10px] text-[#7B7188]">({entry.category})</span>
                    </span>
                  </label>
                ))}
                {lore.length === 0 && (
                  <p className="text-xs text-[#7B7188]">No lore entries archived yet.</p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* New Conversation Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="max-w-2xl w-full max-h-[90vh] overflow-y-auto rounded-2xl border border-[#32283E] bg-white dark:bg-[#17121E] p-6 md:p-7 space-y-5">
            <div className="flex items-center justify-between border-b border-[#EAE4D9] dark:border-[#2C2338] pb-3">
              <h2 className="font-display text-2xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
                New AI Roleplay Conversation
              </h2>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="p-1.5 rounded-lg text-[#7B7188] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateConversation} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">Conversation Title</label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g., Vigil at the Obsidian Bridge"
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">Continuity Mode</label>
                  <select
                    value={newContinuity}
                    onChange={(e) => setNewContinuity(e.target.value as 'canon' | 'non-canon')}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  >
                    <option value="canon">Canon (Respects Official Timeline)</option>
                    <option value="non-canon">Non-Canon / Alternative Universe</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">
                    Linked Storyline (Optional)
                  </label>
                  <select
                    value={newStorylineId}
                    onChange={(e) => setNewStorylineId(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  >
                    <option value="">Freeform / None</option>
                    {storylines.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} ({s.continuity})
                      </option>
                    ))}
                  </select>
                </div>

                {storyWorlds.length > 0 && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium mb-1">
                      Story / Universe Workspace
                    </label>
                    <select
                      value={newStoryId}
                      onChange={(e) => setNewStoryId(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                    >
                      <option value="">Unassigned (All Stories)</option>
                      {storyWorlds.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Character Multi-Select */}
              <div className="space-y-2">
                <label className="block text-xs font-medium">
                  Select Character(s) * ({newCharIds.length} selected)
                </label>
                {characters.length === 0 ? (
                  <p className="text-xs text-amber-500">
                    Create at least one character in the Characters tab first.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
                    {characters.map((c) => {
                      const checked = newCharIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className={`flex items-center gap-2.5 p-2 rounded-lg border text-xs cursor-pointer ${
                            checked
                              ? 'border-[#C6A15B] bg-[#C6A15B]/10'
                              : 'border-[#DDD6C9] dark:border-[#32283E]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNewCharIds((prev) =>
                                prev.includes(c.id)
                                  ? prev.filter((x) => x !== c.id)
                                  : [...prev, c.id],
                              )
                            }
                            className="accent-[#C6A15B]"
                          />
                          <span className="truncate font-medium">{c.fullName}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Scenario Starters */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium">Scenario &amp; Setting</label>
                  <div className="flex flex-wrap gap-1.5">
                    {SCENARIO_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.title}
                        type="button"
                        onClick={() => {
                          setNewScenarioTitle(tpl.title);
                          setNewScenarioPrompt(tpl.prompt);
                        }}
                        className="px-2 py-1 rounded border border-[#DDD6C9] dark:border-[#32283E] text-[11px] hover:border-[#C6A15B] cursor-pointer"
                      >
                        {tpl.title}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="text"
                  value={newScenarioTitle}
                  onChange={(e) => setNewScenarioTitle(e.target.value)}
                  placeholder="Scenario title…"
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                />
                <textarea
                  rows={3}
                  value={newScenarioPrompt}
                  onChange={(e) => setNewScenarioPrompt(e.target.value)}
                  placeholder="Describe the setting, stakes, and opening situation…"
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                />
              </div>

              {/* Opening Greeting Option */}
              {modalGreetingChar && (
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[#C6A15B]/40 bg-[#C6A15B]/8 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useOpeningGreeting}
                    onChange={(e) => setUseOpeningGreeting(e.target.checked)}
                    className="accent-[#C6A15B] mt-0.5"
                  />
                  <div className="min-w-0 space-y-1">
                    <span className="font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
                      Start with {modalGreetingChar.fullName.split(',')[0]}&apos;s opening greeting
                    </span>
                    <p className="text-[11px] text-[#544B61] dark:text-[#ABA1B8] line-clamp-2 italic">
                      {modalGreetingChar.firstGreeting}
                    </p>
                  </div>
                </label>
              )}

              {/* User Persona */}
              <div className="space-y-3 p-3.5 rounded-xl border border-[#EAE4D9] dark:border-[#2C2338] bg-[#FAF8F4]/70 dark:bg-[#120E18]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                    Your Roleplay Persona
                  </label>
                  {personas.length > 0 && (
                    <select
                      value={selectedPersonaId}
                      onChange={(e) => handleSelectSavedPersona(e.target.value)}
                      aria-label="Choose a saved roleplay persona"
                      className="px-2.5 py-1 rounded border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-xs"
                    >
                      <option value="">Custom / One-off persona…</option>
                      {personas.map((p) => (
                        <option key={p.id} value={p.id}>
                          Preset: {p.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Character / Persona Name
                    </label>
                    <input
                      type="text"
                      value={newPersonaName}
                      onChange={(e) => {
                        setNewPersonaName(e.target.value);
                        setSelectedPersonaId('');
                      }}
                      placeholder="Archivist / Your Persona"
                      className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Brief Persona Note (Optional)
                    </label>
                    <input
                      type="text"
                      value={newPersonaSummary}
                      onChange={(e) => {
                        setNewPersonaSummary(e.target.value);
                        setSelectedPersonaId('');
                      }}
                      placeholder="e.g., Envoys' courier carrying sealed orders"
                      className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-sm"
                    />
                  </div>
                </div>

                {newPersonaName.trim() && !selectedPersonaId && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingQuickPersona}
                      onClick={handleQuickSavePersona}
                      className="text-[11px] font-medium text-[#8F6A28] dark:text-[#C6A15B] hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {savingQuickPersona ? 'Saving preset…' : '+ Save this persona for future chats'}
                    </button>
                  </div>
                )}
              </div>

              {lore.length > 0 && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium">
                    Force-Pin Specific Lore (Optional)
                  </label>
                  <div className="max-h-28 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                    {lore.map((l) => (
                      <label key={l.id} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newPinnedLoreIds.includes(l.id)}
                          onChange={() =>
                            setNewPinnedLoreIds((prev) =>
                              prev.includes(l.id)
                                ? prev.filter((x) => x !== l.id)
                                : [...prev, l.id],
                            )
                          }
                          className="accent-[#C6A15B]"
                        />
                        <span className="truncate">{l.title}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-[#EAE4D9] dark:border-[#2C2338]">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-4 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingConv || newCharIds.length === 0}
                  className="px-5 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold hover:bg-[#D5B26E] disabled:opacity-50 cursor-pointer"
                >
                  {creatingConv ? 'Starting Scene…' : 'Start Conversation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Save Scene to Storyline Modal */}
      {sceneModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="max-w-lg w-full max-h-[90vh] overflow-y-auto rounded-2xl border border-[#32283E] bg-white dark:bg-[#17121E] p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#EAE4D9] dark:border-[#2C2338] pb-3">
              <div className="flex items-center gap-2">
                <BookmarkPlus className="w-4 h-4 text-[#C6A15B]" />
                <h2 className="font-display text-2xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
                  Save Scene to Storylines
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSceneModal(null)}
                className="p-1.5 rounded-lg text-[#7B7188] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmSaveScene} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Scene Title *</label>
                <input
                  type="text"
                  required
                  value={sceneModal.title}
                  onChange={(e) =>
                    setSceneModal((prev) => (prev ? { ...prev, title: e.target.value } : prev))
                  }
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Storyline Kind</label>
                  <select
                    value={sceneModal.kind}
                    onChange={(e) =>
                      setSceneModal((prev) =>
                        prev ? { ...prev, kind: e.target.value as StorylineKind } : prev,
                      )
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  >
                    {(
                      [
                        'Scene',
                        'Chapter',
                        'Non-Canon Scenario',
                        'Plot Note',
                        'Important Event',
                        'Character Arc',
                      ] as StorylineKind[]
                    ).map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">Continuity Status</label>
                  <select
                    value={sceneModal.continuity}
                    onChange={(e) =>
                      setSceneModal((prev) =>
                        prev
                          ? { ...prev, continuity: e.target.value as ContinuityMode }
                          : prev,
                      )
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  >
                    <option value="non-canon">Non-Canon / AU (Protects Main Canon)</option>
                    <option value="canon">Official Canon</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Brief Summary</label>
                <input
                  type="text"
                  value={sceneModal.summary}
                  onChange={(e) =>
                    setSceneModal((prev) => (prev ? { ...prev, summary: e.target.value } : prev))
                  }
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Scene Transcript / Content</label>
                <textarea
                  rows={6}
                  value={sceneModal.content}
                  onChange={(e) =>
                    setSceneModal((prev) => (prev ? { ...prev, content: e.target.value } : prev))
                  }
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm leading-relaxed"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-[#EAE4D9] dark:border-[#2C2338]">
                <button
                  type="button"
                  onClick={() => setSceneModal(null)}
                  className="px-4 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingScene || !sceneModal.title.trim()}
                  className="px-5 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold hover:bg-[#D5B26E] disabled:opacity-50 cursor-pointer"
                >
                  {savingScene ? 'Saving…' : 'Save to Storylines'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
