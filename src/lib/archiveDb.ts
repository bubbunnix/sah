import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  getDocsFromCache,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Query,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { ASSET_PATHS, DEFAULT_USER_SETTINGS } from './constants';
import type {
  Character,
  ChatMessage,
  Conversation,
  LoreEntry,
  Storyline,
  StoryMap,
  StoryWorld,
  UserPersona,
  UserSettings,
} from '../types/archive';

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function clampStr(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v.slice(0, max);
}

function clampStrList(arr: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .slice(0, maxItems)
    .map((x) => x.trim().slice(0, maxLen));
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isOfflineFirestoreErr(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('offline') ||
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('failed to get document')
  );
}

async function getDocsOfflineAware<T = DocumentData>(q: Query<T>): Promise<QuerySnapshot<T>> {
  if (isBrowserOffline()) {
    return getDocsFromCache(q);
  }
  try {
    return await getDocs(q);
  } catch (err) {
    if (isOfflineFirestoreErr(err)) {
      return getDocsFromCache(q);
    }
    throw err;
  }
}

async function getDocOfflineAware<T = DocumentData>(
  ref: DocumentReference<T>,
): Promise<DocumentSnapshot<T> | null> {
  if (isBrowserOffline()) {
    try {
      return await getDocFromCache(ref);
    } catch {
      return null;
    }
  }
  try {
    return await getDoc(ref);
  } catch (err) {
    if (isOfflineFirestoreErr(err)) {
      try {
        return await getDocFromCache(ref);
      } catch {
        return null;
      }
    }
    throw err;
  }
}

async function commitWriteOfflineAware(writePromise: Promise<unknown>): Promise<void> {
  if (isBrowserOffline()) {
    writePromise.catch((err) => {
      console.warn('Queued offline archive write failed on sync:', err);
    });
    await Promise.race([
      writePromise,
      new Promise<void>((resolve) => setTimeout(resolve, 60)),
    ]);
    return;
  }
  await writePromise;
}

// ── User Settings ────────────────────────────────────────────────────────────
export async function loadOrCreateUserSettings(uid: string): Promise<UserSettings> {
  const path = `userSettings/${uid}`;
  try {
    const ref = doc(db, 'userSettings', uid);
    const snap = await getDocOfflineAware(ref);
    if (snap && snap.exists()) {
      return snap.data() as UserSettings;
    }
    if (isBrowserOffline()) {
      return { ...DEFAULT_USER_SETTINGS, ownerId: uid };
    }
    const initial = {
      ...DEFAULT_USER_SETTINGS,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await commitWriteOfflineAware(setDoc(ref, initial));
    const fresh = await getDocOfflineAware(ref);
    return (fresh?.exists() ? (fresh.data() as UserSettings) : null) || {
      ...DEFAULT_USER_SETTINGS,
      ownerId: uid,
    };
  } catch (error) {
    if (isBrowserOffline()) {
      return { ...DEFAULT_USER_SETTINGS, ownerId: uid };
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserSettings(
  uid: string,
  patch: Partial<Omit<UserSettings, 'ownerId' | 'createdAt' | 'updatedAt'>>,
): Promise<void> {
  const path = `userSettings/${uid}`;
  try {
    const ref = doc(db, 'userSettings', uid);
    const sanitized: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.provider !== undefined) sanitized.provider = patch.provider;
    if (patch.model !== undefined) sanitized.model = clampStr(patch.model, 120) || 'gemini-4-hydrogen';
    if (patch.externalBaseUrl !== undefined)
      sanitized.externalBaseUrl = clampStr(patch.externalBaseUrl, 300);
    if (patch.externalKeyConfigured !== undefined)
      sanitized.externalKeyConfigured = Boolean(patch.externalKeyConfigured);
    if (patch.externalKeyLast4 !== undefined)
      sanitized.externalKeyLast4 = clampStr(patch.externalKeyLast4, 16);
    if (patch.creativity !== undefined)
      sanitized.creativity = Math.min(2, Math.max(0, Number(patch.creativity) || 0.85));
    if (patch.responseLength !== undefined) sanitized.responseLength = patch.responseLength;
    if (patch.roleplayStyle !== undefined) sanitized.roleplayStyle = patch.roleplayStyle;
    if (patch.memoryBehaviour !== undefined) sanitized.memoryBehaviour = patch.memoryBehaviour;
    if (patch.characterInstructions !== undefined)
      sanitized.characterInstructions = clampStr(patch.characterInstructions, 4000);
    if (patch.customSystemInstructions !== undefined)
      sanitized.customSystemInstructions = clampStr(patch.customSystemInstructions, 6000);
    if (patch.theme !== undefined) sanitized.theme = patch.theme;
    if (patch.customCharacterGroups !== undefined)
      sanitized.customCharacterGroups = clampStrList(patch.customCharacterGroups, 30, 80);
    if (patch.customLoreCategories !== undefined)
      sanitized.customLoreCategories = clampStrList(patch.customLoreCategories, 30, 80);
    if (patch.totalRequests !== undefined)
      sanitized.totalRequests = Math.max(0, Math.floor(patch.totalRequests));
    if (patch.totalInputTokens !== undefined)
      sanitized.totalInputTokens = Math.max(0, Math.floor(patch.totalInputTokens));
    if (patch.totalOutputTokens !== undefined)
      sanitized.totalOutputTokens = Math.max(0, Math.floor(patch.totalOutputTokens));
    if (patch.estimatedCostUsd !== undefined)
      sanitized.estimatedCostUsd = Math.max(0, Number(patch.estimatedCostUsd));

    await commitWriteOfflineAware(updateDoc(ref, sanitized));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ── Characters ───────────────────────────────────────────────────────────────
export async function fetchCharacters(uid: string): Promise<Character[]> {
  try {
    const q = query(
      collection(db, 'characters'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(150),
    );
    const snap = await getDocsOfflineAware(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<Character, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'characters');
  }
}

export async function saveCharacter(
  uid: string,
  char: Omit<Character, 'ownerId' | 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const path = `characters/${char.id}`;
  const customFields = (char.customFields || [])
    .filter((f) => f.label.trim().length > 0)
    .slice(0, 30)
    .map((f) => ({
      id: clampStr(f.id || makeId('cf'), 64),
      label: clampStr(f.label.trim(), 120),
      value: clampStr(f.value, 4000),
    }));

  const payload = {
    fullName: clampStr(char.fullName.trim(), 160) || 'Unnamed Character',
    nicknames: clampStr(char.nicknames, 300),
    age: clampStr(char.age, 120),
    gender: clampStr(char.gender, 120),
    classification: clampStr(char.classification.trim(), 120) || 'Supporting Cast',
    tags: clampStrList(char.tags, 25, 60),
    imageUrl: clampStr(char.imageUrl, 350000),
    appearance: clampStr(char.appearance, 6000),
    personality: clampStr(char.personality, 6000),
    behaviour: clampStr(char.behaviour, 6000),
    speechPatterns: clampStr(char.speechPatterns, 6000),
    backstory: clampStr(char.backstory, 15000),
    abilitiesAndPowers: clampStr(char.abilitiesAndPowers, 8000),
    strengthsAndWeaknesses: clampStr(char.strengthsAndWeaknesses, 6000),
    relationships: clampStr(char.relationships, 8000),
    likesAndDislikes: clampStr(char.likesAndDislikes, 6000),
    importantMemories: clampStr(char.importantMemories, 8000),
    secrets: clampStr(char.secrets, 6000),
    goalsAndMotivations: clampStr(char.goalsAndMotivations, 6000),
    additionalNotes: clampStr(char.additionalNotes, 8000),
    firstGreeting: clampStr(char.firstGreeting || '', 6000),
    customFields,
    storyIds: clampStrList(char.storyIds, 30, 128),
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'characters', char.id);
    if (isNew) {
      await commitWriteOfflineAware(
        setDoc(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() }),
      );
    } else {
      await commitWriteOfflineAware(updateDoc(ref, payload));
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCharacter(id: string): Promise<void> {
  const path = `characters/${id}`;
  try {
    await commitWriteOfflineAware(deleteDoc(doc(db, 'characters', id)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Lore ─────────────────────────────────────────────────────────────────────
export async function fetchLore(uid: string): Promise<LoreEntry[]> {
  try {
    const q = query(
      collection(db, 'lore'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(200),
    );
    const snap = await getDocsOfflineAware(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<LoreEntry, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'lore');
  }
}

export async function saveLoreEntry(
  uid: string,
  entry: Omit<LoreEntry, 'ownerId' | 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const path = `lore/${entry.id}`;
  const payload = {
    title: clampStr(entry.title.trim(), 200) || 'Untitled Lore',
    category: clampStr(entry.category.trim(), 120) || 'Miscellaneous information',
    description: clampStr(entry.description, 25000),
    imageUrl: clampStr(entry.imageUrl, 350000),
    tags: clampStrList(entry.tags, 25, 60),
    relatedCharacterIds: clampStrList(entry.relatedCharacterIds, 30, 128),
    relatedLocationIds: clampStrList(entry.relatedLocationIds, 30, 128),
    relatedLoreIds: clampStrList(entry.relatedLoreIds, 30, 128),
    additionalNotes: clampStr(entry.additionalNotes, 10000),
    isCanon: Boolean(entry.isCanon),
    storyIds: clampStrList(entry.storyIds, 30, 128),
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'lore', entry.id);
    if (isNew) {
      await commitWriteOfflineAware(
        setDoc(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() }),
      );
    } else {
      await commitWriteOfflineAware(updateDoc(ref, payload));
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteLoreEntry(id: string): Promise<void> {
  const path = `lore/${id}`;
  try {
    await commitWriteOfflineAware(deleteDoc(doc(db, 'lore', id)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Storylines ───────────────────────────────────────────────────────────────
export async function fetchStorylines(uid: string): Promise<Storyline[]> {
  try {
    const q = query(
      collection(db, 'storylines'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(150),
    );
    const snap = await getDocsOfflineAware(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<Storyline, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'storylines');
  }
}

export async function saveStoryline(
  uid: string,
  story: Omit<Storyline, 'ownerId' | 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const path = `storylines/${story.id}`;
  const payload = {
    title: clampStr(story.title.trim(), 200) || 'Untitled Chronicle',
    kind: story.kind,
    continuity: story.continuity,
    parentStorylineId: clampStr(story.parentStorylineId, 128),
    chronologyOrder: Math.floor(Number(story.chronologyOrder) || 0),
    eraOrDate: clampStr(story.eraOrDate, 120),
    summary: clampStr(story.summary, 4000),
    content: clampStr(story.content, 25000),
    status: story.status,
    tags: clampStrList(story.tags, 25, 60),
    referencedCharacterIds: clampStrList(story.referencedCharacterIds, 30, 128),
    referencedLoreIds: clampStrList(story.referencedLoreIds, 30, 128),
    storyIds: clampStrList(story.storyIds, 30, 128),
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'storylines', story.id);
    if (isNew) {
      await commitWriteOfflineAware(
        setDoc(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() }),
      );
    } else {
      await commitWriteOfflineAware(updateDoc(ref, payload));
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteStoryline(id: string): Promise<void> {
  const path = `storylines/${id}`;
  try {
    await commitWriteOfflineAware(deleteDoc(doc(db, 'storylines', id)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Conversations & Messages ─────────────────────────────────────────────────
export async function fetchConversations(uid: string): Promise<Conversation[]> {
  try {
    const q = query(
      collection(db, 'conversations'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(120),
    );
    const snap = await getDocsOfflineAware(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<Conversation, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'conversations');
  }
}

export async function createConversation(
  uid: string,
  conv: Omit<Conversation, 'ownerId' | 'createdAt' | 'updatedAt'>,
): Promise<void> {
  const path = `conversations/${conv.id}`;
  try {
    await commitWriteOfflineAware(
      setDoc(doc(db, 'conversations', conv.id), {
        ownerId: uid,
        title: clampStr(conv.title.trim(), 200) || 'Untitled Scene',
        characterIds: clampStrList(conv.characterIds, 10, 128),
        storylineId: clampStr(conv.storylineId, 128),
        storyId: clampStr(conv.storyId, 128),
        continuity: conv.continuity,
        scenarioTitle: clampStr(conv.scenarioTitle, 200),
        scenarioPrompt: clampStr(conv.scenarioPrompt, 8000),
        memorySummary: clampStr(conv.memorySummary, 12000),
        pinnedFacts: clampStrList(conv.pinnedFacts, 40, 400),
        activeLoreIds: clampStrList(conv.activeLoreIds, 40, 128),
        userPersonaName: clampStr(conv.userPersonaName, 120),
        userPersonaSummary: clampStr(conv.userPersonaSummary, 2000),
        archived: Boolean(conv.archived),
        messageCount: Math.max(0, Math.floor(conv.messageCount || 0)),
        lastMessagePreview: clampStr(conv.lastMessagePreview, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateConversation(
  conversationId: string,
  patch: Partial<Omit<Conversation, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>,
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    const sanitized: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.title !== undefined) sanitized.title = clampStr(patch.title.trim(), 200) || 'Untitled Scene';
    if (patch.characterIds !== undefined)
      sanitized.characterIds = clampStrList(patch.characterIds, 10, 128);
    if (patch.storylineId !== undefined) sanitized.storylineId = clampStr(patch.storylineId, 128);
    if (patch.storyId !== undefined) sanitized.storyId = clampStr(patch.storyId, 128);
    if (patch.continuity !== undefined) sanitized.continuity = patch.continuity;
    if (patch.scenarioTitle !== undefined)
      sanitized.scenarioTitle = clampStr(patch.scenarioTitle, 200);
    if (patch.scenarioPrompt !== undefined)
      sanitized.scenarioPrompt = clampStr(patch.scenarioPrompt, 8000);
    if (patch.memorySummary !== undefined)
      sanitized.memorySummary = clampStr(patch.memorySummary, 12000);
    if (patch.pinnedFacts !== undefined)
      sanitized.pinnedFacts = clampStrList(patch.pinnedFacts, 40, 400);
    if (patch.activeLoreIds !== undefined)
      sanitized.activeLoreIds = clampStrList(patch.activeLoreIds, 40, 128);
    if (patch.userPersonaName !== undefined)
      sanitized.userPersonaName = clampStr(patch.userPersonaName, 120);
    if (patch.userPersonaSummary !== undefined)
      sanitized.userPersonaSummary = clampStr(patch.userPersonaSummary, 2000);
    if (patch.archived !== undefined) sanitized.archived = Boolean(patch.archived);
    if (patch.messageCount !== undefined)
      sanitized.messageCount = Math.max(0, Math.floor(patch.messageCount));
    if (patch.lastMessagePreview !== undefined)
      sanitized.lastMessagePreview = clampStr(patch.lastMessagePreview, 300);

    await commitWriteOfflineAware(updateDoc(doc(db, 'conversations', conversationId), sanitized));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteConversationAndMessages(
  uid: string,
  conversationId: string,
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    const msgsQuery = query(
      collection(db, 'conversations', conversationId, 'messages'),
      where('ownerId', '==', uid),
      limit(300),
    );
    const msgsSnap = await getDocsOfflineAware(msgsQuery);
    const batch = writeBatch(db);
    msgsSnap.docs.forEach((m) => batch.delete(m.ref));
    batch.delete(doc(db, 'conversations', conversationId));
    await commitWriteOfflineAware(batch.commit());
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchConversationMessages(
  uid: string,
  conversationId: string,
): Promise<ChatMessage[]> {
  const path = `conversations/${conversationId}/messages`;
  try {
    const q = query(
      collection(db, 'conversations', conversationId, 'messages'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'asc'),
      limit(250),
    );
    const snap = await getDocsOfflineAware(q);
    return snap.docs.map((d) => ({ ...(d.data() as Omit<ChatMessage, 'id'>), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addChatMessage(
  uid: string,
  msg: Omit<ChatMessage, 'ownerId' | 'createdAt'>,
): Promise<void> {
  const path = `conversations/${msg.conversationId}/messages/${msg.id}`;
  try {
    const retrievedContext = (msg.retrievedContext || []).slice(0, 20).map((r) => ({
      type: clampStr(r.type, 40),
      id: clampStr(r.id, 128),
      title: clampStr(r.title, 200),
    }));
    const payload: Record<string, unknown> = {
      ownerId: uid,
      conversationId: msg.conversationId,
      role: msg.role,
      speakerCharacterId: clampStr(msg.speakerCharacterId, 128),
      speakerName: clampStr(msg.speakerName, 140) || 'Narrator',
      content: clampStr(msg.content, 20000),
      retrievedContext,
      createdAt: serverTimestamp(),
    };
    if (Array.isArray(msg.variants) && msg.variants.length > 0) {
      payload.variants = msg.variants.slice(0, 15).map((v) => ({
        content: clampStr(v.content, 20000),
        speakerCharacterId: clampStr(v.speakerCharacterId, 128),
        speakerName: clampStr(v.speakerName, 140) || 'Narrator',
        retrievedContext: (v.retrievedContext || []).slice(0, 20).map((r) => ({
          type: clampStr(r.type, 40),
          id: clampStr(r.id, 128),
          title: clampStr(r.title, 200),
        })),
      }));
      payload.activeVariantIndex = Math.max(
        0,
        Math.min((payload.variants as unknown[]).length - 1, Math.floor(msg.activeVariantIndex || 0)),
      );
    }
    await commitWriteOfflineAware(
      setDoc(doc(db, 'conversations', msg.conversationId, 'messages', msg.id), payload),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateChatMessageVariantState(
  conversationId: string,
  messageId: string,
  variants: NonNullable<ChatMessage['variants']>,
  activeVariantIndex: number,
): Promise<void> {
  const path = `conversations/${conversationId}/messages/${messageId}`;
  try {
    const sanitizedVariants = variants.slice(0, 15).map((v) => ({
      content: clampStr(v.content, 20000) || '…',
      speakerCharacterId: clampStr(v.speakerCharacterId, 128),
      speakerName: clampStr(v.speakerName, 140) || 'Narrator',
      retrievedContext: (v.retrievedContext || []).slice(0, 20).map((r) => ({
        type: clampStr(r.type, 40),
        id: clampStr(r.id, 128),
        title: clampStr(r.title, 200),
      })),
    }));
    if (sanitizedVariants.length === 0) return;
    const clampedIndex = Math.max(0, Math.min(sanitizedVariants.length - 1, Math.floor(activeVariantIndex)));
    const chosen = sanitizedVariants[clampedIndex];

    await commitWriteOfflineAware(
      updateDoc(doc(db, 'conversations', conversationId, 'messages', messageId), {
        content: chosen.content,
        speakerCharacterId: chosen.speakerCharacterId,
        speakerName: chosen.speakerName,
        retrievedContext: chosen.retrievedContext,
        variants: sanitizedVariants,
        activeVariantIndex: clampedIndex,
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserChatMessageContent(
  conversationId: string,
  messageId: string,
  content: string,
): Promise<void> {
  const path = `conversations/${conversationId}/messages/${messageId}`;
  const trimmed = clampStr(content.trim(), 20000);
  if (!trimmed) return;
  try {
    await commitWriteOfflineAware(
      updateDoc(doc(db, 'conversations', conversationId, 'messages', messageId), {
        content: trimmed,
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rewindChatMessages(
  conversationId: string,
  messageIdsToDelete: string[],
  nextMessageCount: number,
  nextLastPreview: string,
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    const uniqueIds = Array.from(new Set(messageIdsToDelete)).filter(Boolean);
    const chunkSize = 400;
    if (uniqueIds.length === 0) {
      await commitWriteOfflineAware(
        updateDoc(doc(db, 'conversations', conversationId), {
          messageCount: Math.max(0, Math.floor(nextMessageCount)),
          lastMessagePreview: clampStr(nextLastPreview, 300),
          updatedAt: serverTimestamp(),
        }),
      );
      return;
    }

    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const slice = uniqueIds.slice(i, i + chunkSize);
      const isLastChunk = i + chunkSize >= uniqueIds.length;
      const batch = writeBatch(db);
      for (const msgId of slice) {
        batch.delete(doc(db, 'conversations', conversationId, 'messages', msgId));
      }
      if (isLastChunk) {
        batch.update(doc(db, 'conversations', conversationId), {
          messageCount: Math.max(0, Math.floor(nextMessageCount)),
          lastMessagePreview: clampStr(nextLastPreview, 300),
          updatedAt: serverTimestamp(),
        });
      }
      await commitWriteOfflineAware(batch.commit());
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteChatMessage(conversationId: string, messageId: string): Promise<void> {
  const path = `conversations/${conversationId}/messages/${messageId}`;
  try {
    await commitWriteOfflineAware(
      deleteDoc(doc(db, 'conversations', conversationId, 'messages', messageId)),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Saved Roleplay Personas ──────────────────────────────────────────────────
export async function fetchPersonas(uid: string): Promise<UserPersona[]> {
  try {
    const q = query(
      collection(db, 'personas'),
      where('ownerId', '==', uid),
      limit(60),
    );
    const snap = await getDocsOfflineAware(q);
    const list = snap.docs.map((d) => ({ ...(d.data() as Omit<UserPersona, 'id'>), id: d.id }));
    return list.sort((a, b) => {
      const ta = (a.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      const tb = (b.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'personas');
  }
}

export async function savePersona(
  uid: string,
  persona: Omit<UserPersona, 'ownerId' | 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const path = `personas/${persona.id}`;
  const payload = {
    name: clampStr(persona.name.trim(), 120) || 'Unnamed Persona',
    summary: clampStr(persona.summary, 2000),
    appearance: clampStr(persona.appearance, 2000),
    abilities: clampStr(persona.abilities, 2000),
    updatedAt: serverTimestamp(),
  };
  try {
    const ref = doc(db, 'personas', persona.id);
    if (isNew) {
      await commitWriteOfflineAware(
        setDoc(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() }),
      );
    } else {
      await commitWriteOfflineAware(updateDoc(ref, payload));
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deletePersona(id: string): Promise<void> {
  const path = `personas/${id}`;
  try {
    await commitWriteOfflineAware(deleteDoc(doc(db, 'personas', id)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Per-Story Visual Maps ────────────────────────────────────────────────────
export async function fetchStoryMaps(uid: string): Promise<StoryMap[]> {
  try {
    const q = query(collection(db, 'storyMaps'), where('ownerId', '==', uid), limit(50));
    const snap = await getDocsOfflineAware(q);
    const list = snap.docs.map((d) => ({ ...(d.data() as Omit<StoryMap, 'id'>), id: d.id }));
    return list.sort((a, b) => {
      const ta = (a.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      const tb = (b.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'storyMaps');
  }
}

export async function saveStoryMap(
  uid: string,
  mapData: Omit<StoryMap, 'ownerId' | 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const path = `storyMaps/${mapData.id}`;
  const customLinks = (mapData.customLinks || [])
    .filter((l) => l.fromId && l.toId && l.label.trim())
    .slice(0, 120)
    .map((l) => ({
      id: clampStr(l.id || makeId('link'), 64),
      fromId: clampStr(l.fromId, 140),
      toId: clampStr(l.toId, 140),
      label: clampStr(l.label.trim(), 80),
    }));

  const nodePositions = (mapData.nodePositions || [])
    .filter((p) => p.nodeId && Number.isFinite(p.x) && Number.isFinite(p.y))
    .slice(0, 200)
    .map((p) => ({
      nodeId: clampStr(p.nodeId, 140),
      x: Math.round(p.x),
      y: Math.round(p.y),
    }));

  const payload = {
    title: clampStr(mapData.title.trim(), 160) || 'Untitled Story Map',
    description: clampStr(mapData.description, 1500),
    storylineId: clampStr(mapData.storylineId, 128),
    storyId: clampStr(mapData.storyId, 128),
    characterIds: clampStrList(mapData.characterIds, 60, 128),
    loreIds: clampStrList(mapData.loreIds, 80, 128),
    storylineIds: clampStrList(mapData.storylineIds, 60, 128),
    customLinks,
    nodePositions,
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'storyMaps', mapData.id);
    if (isNew) {
      await commitWriteOfflineAware(
        setDoc(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() }),
      );
    } else {
      await commitWriteOfflineAware(updateDoc(ref, payload));
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteStoryMap(id: string): Promise<void> {
  const path = `storyMaps/${id}`;
  try {
    await commitWriteOfflineAware(deleteDoc(doc(db, 'storyMaps', id)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Story / Universe Workspaces ──────────────────────────────────────────────
export async function fetchStoryWorlds(uid: string): Promise<StoryWorld[]> {
  try {
    const q = query(collection(db, 'storyWorlds'), where('ownerId', '==', uid), limit(40));
    const snap = await getDocsOfflineAware(q);
    const list = snap.docs.map((d) => ({ ...(d.data() as Omit<StoryWorld, 'id'>), id: d.id }));
    return list.sort((a, b) => {
      const ta = (a.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      const tb = (b.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'storyWorlds');
  }
}

export async function saveStoryWorld(
  uid: string,
  story: Omit<StoryWorld, 'ownerId' | 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const path = `storyWorlds/${story.id}`;
  const payload = {
    title: clampStr(story.title.trim(), 140) || 'Untitled Story',
    genre: clampStr(story.genre, 80),
    description: clampStr(story.description, 1000),
    updatedAt: serverTimestamp(),
  };
  try {
    const ref = doc(db, 'storyWorlds', story.id);
    if (isNew) {
      await commitWriteOfflineAware(
        setDoc(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() }),
      );
    } else {
      await commitWriteOfflineAware(updateDoc(ref, payload));
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteStoryWorld(id: string): Promise<void> {
  const path = `storyWorlds/${id}`;
  try {
    await commitWriteOfflineAware(deleteDoc(doc(db, 'storyWorlds', id)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Export / Import & Optional Starter Pack ──────────────────────────────────
export async function exportFullArchive(
  uid: string,
  data: {
    settings: UserSettings;
    characters: Character[];
    lore: LoreEntry[];
    storylines: Storyline[];
    conversations: Conversation[];
  },
): Promise<string> {
  const messagesByConv: Record<string, ChatMessage[]> = {};
  for (const conv of data.conversations) {
    messagesByConv[conv.id] = await fetchConversationMessages(uid, conv.id);
  }

  const backup = {
    archiveVersion: '1.0',
    exportedAt: new Date().toISOString(),
    settings: {
      ...data.settings,
      externalKeyConfigured: false,
      externalKeyLast4: '',
    },
    characters: data.characters,
    lore: data.lore,
    storylines: data.storylines,
    conversations: data.conversations,
    messagesByConversation: messagesByConv,
  };
  return JSON.stringify(backup, null, 2);
}

export async function importArchiveBackup(uid: string, jsonText: string): Promise<number> {
  const parsed = JSON.parse(jsonText) as {
    characters?: Character[];
    lore?: LoreEntry[];
    storylines?: Storyline[];
    conversations?: Conversation[];
    messagesByConversation?: Record<string, ChatMessage[]>;
  };

  let importedCount = 0;
  for (const c of (parsed.characters || []).slice(0, 100)) {
    await saveCharacter(uid, { ...c, id: c.id || makeId('char') }, true);
    importedCount++;
  }
  for (const l of (parsed.lore || []).slice(0, 150)) {
    await saveLoreEntry(uid, { ...l, id: l.id || makeId('lore') }, true);
    importedCount++;
  }
  for (const s of (parsed.storylines || []).slice(0, 100)) {
    await saveStoryline(uid, { ...s, id: s.id || makeId('story') }, true);
    importedCount++;
  }
  for (const conv of (parsed.conversations || []).slice(0, 50)) {
    const convId = conv.id || makeId('conv');
    await createConversation(uid, { ...conv, id: convId });
    const msgs = parsed.messagesByConversation?.[conv.id] || [];
    for (const m of msgs.slice(0, 100)) {
      await addChatMessage(uid, { ...m, id: m.id || makeId('msg'), conversationId: convId });
    }
    importedCount++;
  }
  return importedCount;
}

export async function seedStarterChronicle(uid: string): Promise<void> {
  const char1Id = makeId('char');
  const char2Id = makeId('char');
  const lore1Id = makeId('lore');
  const lore2Id = makeId('lore');
  const story1Id = makeId('story');

  await saveCharacter(
    uid,
    {
      id: char1Id,
      fullName: 'Valerius Thorne, Keeper of the Ash Scriptorium',
      nicknames: 'The Ash Archivist, Magister Thorne',
      age: '54 (appears ageless in candlelight)',
      gender: 'Male',
      classification: 'Arcane Order',
      tags: ['Archivist', 'Astrolabe Guild', 'Vespera Citadel'],
      imageUrl: ASSET_PATHS.magePortrait,
      appearance:
        'Silver-streaked dark hair tied neatly back, sharp ink-stained fingers, tailored deep plum velvet coat fastened with a tarnished brass owl-and-astrolabe clasp.',
      personality:
        'Measured, quietly dry-witted, deeply protective of forbidden knowledge, slow to trust yet fiercely loyal to oath-bound allies.',
      behaviour:
        'Pauses to snuff or trim candlewicks while thinking; speaks softly in rooms full of books; taps his signet ring when sensing an untruth.',
      speechPatterns:
        'Formal, unhurried sentences laced with archival metaphors and dry understatement. Never raises his voice.',
      backstory:
        'Born beneath the soot-stained eaves of Old Vespera, Valerius survived the Sundering of the Seventh Seal and rebuilt the Obsidian Citadel library from charred folios.',
      abilitiesAndPowers:
        'Mnemonic Inkweaving: can anchor spoken oaths and fading memories into treated vellum and brass astrolabes.',
      strengthsAndWeaknesses:
        'Encyclopedic recall and iron composure; physically frail in close combat and haunted by the memories he cannot un-remember.',
      relationships:
        'Sworn confidant of Commander Aldric Veyne; cautious rival of the Glass Concordat.',
      likesAndDislikes:
        'Likes cedar incense, rainy nights, annotated margins. Dislikes reckless pyromancy and burned records.',
      importantMemories:
        'The night the Violet Comet fractured the eastern spire and forced him to seal Vault IV.',
      secrets:
        'Hides the missing eighth page of the Pact of Cinders inside the lining of his travel cloak.',
      goalsAndMotivations:
        'Preserve the true history of the realm before the Concordat rewrites the succession.',
      additionalNotes: 'Always carries a brass pocket astrolabe attuned to Vespera.',
      firstGreeting:
        '*Valerius lowers a silver snuffer over the tallow lamp on the scriptorium desk, his ink-stained fingers lingering beside an unsealed brass astrolabe. Rain taps steadily against the stained-glass lancets.* "You chose a late hour to cross the bridge," *he remarks quietly, peering over half-rimmed spectacles.* "Speak plainly—did the Concordat send you, or did the ledger bring you to my door?"',
      customFields: [
        { id: makeId('cf'), label: 'Sanctuary Title', value: 'Third Keeper of the Ash Vaults' },
      ],
    },
    true,
  );

  await saveCharacter(
    uid,
    {
      id: char2Id,
      fullName: 'Commander Aldric Veyne',
      nicknames: 'The Iron Ledger, Lord Warden of the Bridge',
      age: '49',
      gender: 'Male',
      classification: 'Noble House',
      tags: ['Warden', 'Knight-Scholar', 'Vespera Citadel'],
      imageUrl: ASSET_PATHS.knightPortrait,
      appearance:
        'Scarred brow, salt-and-pepper beard, blackened etched steel cuirass draped with a midnight purple mantle.',
      personality:
        'Stoic, pragmatic, surprisingly well-read, carries quiet grief with disciplined dignity.',
      behaviour:
        'Inspects exits and lantern sightlines upon entering any hall; keeps an iron-bound field ledger under one arm.',
      speechPatterns:
        'Crisp, direct, economical prose. Uses military cadence softened by genuine courtesy toward scholars.',
      backstory:
        'Once heir to House Veyne of the Low Marches, Aldric surrendered his hereditary seat to defend the Stone Span leading to the Obsidian Citadel.',
      abilitiesAndPowers:
        'Master tactician and Oath-Blade duelist; resistant to minor mind-clouding charms.',
      strengthsAndWeaknesses:
        'Unshakeable morale and battlefield command; stubbornly refuses to retreat even when outnumbered.',
      relationships:
        'Longtime protector and sparring-in-wits partner to Valerius Thorne.',
      likesAndDislikes:
        'Likes spiced barley tea, honest steel, quiet watchtowers. Dislikes court flattery and needless bloodshed.',
      importantMemories:
        'Holding the arched bridge for three nights during the Siege of Pale Lanterns.',
      secrets:
        'Knows the true lineage of the missing heir, concealed in a ciphered ledger.',
      goalsAndMotivations:
        'Ensure the Citadel survives the coming winter without bowing to the Concordat.',
      additionalNotes: '',
      firstGreeting:
        '*Commander Veyne rests a gauntleted hand upon the stone parapet of the First Lantern Bridge, watching mist curl up from the gorge below. Without turning, he speaks in an even, measured tone.* "Keep your lantern hooded past the second arch. Tell me your business with Vespera before the watch changes."',
      customFields: [
        { id: makeId('cf'), label: 'Order Oath', value: 'Warden of the Seven Lanterns' },
      ],
    },
    true,
  );

  await saveLoreEntry(
    uid,
    {
      id: lore1Id,
      title: 'The Obsidian Citadel of Vespera',
      category: 'Locations',
      description:
        'Carved into a sheer basalt promontory above the Mistwood Gorge, Vespera Citadel serves as the last neutral sanctuary of scholars, wardens, and chroniclers. Seven arched stone bridges—each lit by brass oil lanterns that burn faint amber even in gale winds—link the fortress to the mountain road.',
      imageUrl: ASSET_PATHS.citadelVista,
      tags: ['Citadel', 'Sanctuary', 'Vespera'],
      relatedCharacterIds: [char1Id, char2Id],
      relatedLocationIds: [],
      relatedLoreIds: [],
      additionalNotes: 'No drawn steel is permitted inside the Inner Scriptorium.',
      isCanon: true,
    },
    true,
  );

  await saveLoreEntry(
    uid,
    {
      id: lore2Id,
      title: 'Mnemonic Inkweaving & Brass Astrolabes',
      category: 'Magic systems',
      description:
        'Magic in the realm exacts a memory toll: every spell binds a fragment of sensory recollection into brass, silver, or iron-gall ink. Unbound casting fractures the caster’s own timeline, whereas Inkweavers preserve clarity by anchoring equations in physical ledgers and astrolabe rings.',
      imageUrl: '',
      tags: ['Magic System', 'Inkweaving', 'Laws'],
      relatedCharacterIds: [char1Id],
      relatedLocationIds: [lore1Id],
      relatedLoreIds: [lore1Id],
      additionalNotes: 'Overuse causes temporary silvering of the irises.',
      isCanon: true,
    },
    true,
  );

  await saveStoryline(
    uid,
    {
      id: story1Id,
      title: 'Act I: The Winter Vigil of Vespera',
      kind: 'Main Storyline',
      continuity: 'canon',
      parentStorylineId: '',
      chronologyOrder: 1,
      eraOrDate: '412th Year of the Brass Calendar',
      summary:
        'Envoys from the Glass Concordat approach the arched bridge as Valerius and Commander Veyne race to decode Vault IV before snow seals the mountain passes.',
      content:
        'Canon Baseline: Snowfall has isolated the lower valley. Commander Veyne commands the bridge watch while Valerius Thorne safeguards the Ash Scriptorium. Neither knows yet that the Concordat carries a forged royal seal.',
      status: 'Active',
      tags: ['Act I', 'Vespera', 'Main Canon'],
      referencedCharacterIds: [char1Id, char2Id],
      referencedLoreIds: [lore1Id, lore2Id],
    },
    true,
  );
}
