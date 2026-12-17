export type ContinuityMode = 'canon' | 'non-canon';

export type AIProvider = 'gemini' | 'openai_compatible';
export type ResponseLength = 'concise' | 'balanced' | 'expansive' | 'literary';
export type RoleplayStyle =
  | 'immersive_prose'
  | 'dialogue_driven'
  | 'cinematic_action'
  | 'gothic_literary';
export type MemoryBehaviour = 'strict_canon' | 'adaptive_continuity' | 'minimal_context';

export interface CustomField {
  id: string;
  label: string;
  value: string;
}

export interface Character {
  id: string;
  ownerId: string;
  fullName: string;
  nicknames: string;
  age: string;
  gender: string;
  classification: string;
  tags: string[];
  imageUrl: string;
  appearance: string;
  personality: string;
  behaviour: string;
  speechPatterns: string;
  backstory: string;
  abilitiesAndPowers: string;
  strengthsAndWeaknesses: string;
  relationships: string;
  likesAndDislikes: string;
  importantMemories: string;
  secrets: string;
  goalsAndMotivations: string;
  additionalNotes: string;
  firstGreeting?: string;
  customFields: CustomField[];
  storyIds?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPersona {
  id: string;
  ownerId: string;
  name: string;
  summary: string;
  appearance: string;
  abilities: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LoreEntry {
  id: string;
  ownerId: string;
  title: string;
  category: string;
  description: string;
  imageUrl: string;
  tags: string[];
  relatedCharacterIds: string[];
  relatedLocationIds: string[];
  relatedLoreIds: string[];
  additionalNotes: string;
  isCanon: boolean;
  storyIds?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type StorylineKind =
  | 'Main Storyline'
  | 'Story Arc'
  | 'Chapter'
  | 'Scene'
  | 'Character Arc'
  | 'Important Event'
  | 'Timeline Milestone'
  | 'Alternative Universe'
  | 'Non-Canon Scenario'
  | 'Plot Note';

export type StorylineStatus = 'Active' | 'Draft' | 'Completed' | 'Archived';

export interface Storyline {
  id: string;
  ownerId: string;
  title: string;
  kind: StorylineKind;
  continuity: ContinuityMode;
  parentStorylineId: string;
  chronologyOrder: number;
  eraOrDate: string;
  summary: string;
  content: string;
  status: StorylineStatus;
  tags: string[];
  referencedCharacterIds: string[];
  referencedLoreIds: string[];
  storyIds?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RetrievedContextRef {
  type: 'character' | 'lore' | 'storyline';
  id: string;
  title: string;
}

export interface Conversation {
  id: string;
  ownerId: string;
  title: string;
  characterIds: string[];
  storylineId: string;
  storyId?: string;
  continuity: ContinuityMode;
  scenarioTitle: string;
  scenarioPrompt: string;
  memorySummary: string;
  pinnedFacts: string[];
  activeLoreIds: string[];
  userPersonaName: string;
  userPersonaSummary: string;
  archived: boolean;
  messageCount: number;
  lastMessagePreview: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MessageVariant {
  content: string;
  speakerCharacterId: string;
  speakerName: string;
  retrievedContext: RetrievedContextRef[];
}

export interface ChatMessage {
  id: string;
  ownerId: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  speakerCharacterId: string;
  speakerName: string;
  content: string;
  retrievedContext: RetrievedContextRef[];
  variants?: MessageVariant[];
  activeVariantIndex?: number;
  createdAt?: unknown;
}

export interface UserSettings {
  ownerId: string;
  provider: AIProvider;
  model: string;
  externalBaseUrl: string;
  externalKeyConfigured: boolean;
  externalKeyLast4: string;
  creativity: number;
  responseLength: ResponseLength;
  roleplayStyle: RoleplayStyle;
  memoryBehaviour: MemoryBehaviour;
  characterInstructions: string;
  customSystemInstructions: string;
  theme: 'dark' | 'light';
  customCharacterGroups: string[];
  customLoreCategories: string[];
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedCostUsd: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoryMapLink {
  id: string;
  fromId: string;
  toId: string;
  label: string;
}

export interface StoryMapNodePos {
  nodeId: string;
  x: number;
  y: number;
}

export interface StoryMap {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  storylineId: string;
  storyId?: string;
  characterIds: string[];
  loreIds: string[];
  storylineIds: string[];
  customLinks: StoryMapLink[];
  nodePositions: StoryMapNodePos[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoryWorld {
  id: string;
  ownerId: string;
  title: string;
  genre: string;
  description: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AppSection =
  | 'dashboard'
  | 'characters'
  | 'lore'
  | 'storyline'
  | 'map'
  | 'chats'
  | 'settings';
