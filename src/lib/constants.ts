import type {
  RoleplayStyle,
  ResponseLength,
  MemoryBehaviour,
  StorylineKind,
  UserSettings,
} from '../types/archive';

export const DEFAULT_CHARACTER_GROUPS = [
  'Protagonist',
  'Deuteragonist',
  'Antagonist',
  'Noble House',
  'Arcane Order',
  'Guild & Syndicate',
  'Deity & Mythic',
  'Companion',
  'Supporting Cast',
];

export const DEFAULT_LORE_CATEGORIES = [
  'World history',
  'Kingdoms and territories',
  'Locations',
  'Magic systems',
  'Supernatural abilities',
  'Species and races',
  'Organisations and factions',
  'Social structures',
  'Laws and rules',
  'Historical events',
  'Classifications',
  'Miscellaneous information',
];

export const STORYLINE_KINDS: StorylineKind[] = [
  'Main Storyline',
  'Story Arc',
  'Chapter',
  'Scene',
  'Character Arc',
  'Important Event',
  'Timeline Milestone',
  'Alternative Universe',
  'Non-Canon Scenario',
  'Plot Note',
];

export interface ModelCatalogItem {
  id: string;
  provider: 'gemini' | 'openai_compatible';
  label: string;
  tier: string;
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  rateLimitNote: string;
  recommended?: boolean;
}

export const MODEL_CATALOG: ModelCatalogItem[] = [
  {
    id: 'gemini-4-hydrogen',
    provider: 'gemini',
    label: 'Gemini 4 Hydrogen (Fast & Capable)',
    tier: 'Free / Standard Tier',
    inputPerMillionUsd: 0.15,
    outputPerMillionUsd: 0.6,
    rateLimitNote: 'Recommended default · Balanced speed, lore recall, and low cost',
    recommended: true,
  },
  {
    id: 'gemini-3.5-flash-lite',
    provider: 'gemini',
    label: 'Gemini 3.5 Flash Lite (Ultra-Affordable)',
    tier: 'Free / Economy Tier',
    inputPerMillionUsd: 0.075,
    outputPerMillionUsd: 0.3,
    rateLimitNote: 'Lowest latency & lowest token cost for rapid roleplay turns',
  },
  {
    id: 'gemini-4-neon',
    provider: 'gemini',
    label: 'Gemini 4 Neon (Deep Narrative Reasoning)',
    tier: 'Paid API Key Required',
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 5.0,
    rateLimitNote: 'Complex multi-character intrigue & subtle lore synthesis',
  },
  {
    id: 'deepseek/deepseek-chat',
    provider: 'openai_compatible',
    label: 'DeepSeek Chat (via OpenRouter / DeepSeek API)',
    tier: 'External Provider',
    inputPerMillionUsd: 0.27,
    outputPerMillionUsd: 1.1,
    rateLimitNote: 'Requires external API key & OpenAI-compatible base URL',
  },
  {
    id: 'openai/gpt-4o-mini',
    provider: 'openai_compatible',
    label: 'GPT-4o Mini (via OpenAI / OpenRouter)',
    tier: 'External Provider',
    inputPerMillionUsd: 0.15,
    outputPerMillionUsd: 0.6,
    rateLimitNote: 'Requires external API key & OpenAI-compatible base URL',
  },
  {
    id: 'anthropic/claude-3.5-haiku',
    provider: 'openai_compatible',
    label: 'Claude 3.5 Haiku (via OpenRouter)',
    tier: 'External Provider',
    inputPerMillionUsd: 0.8,
    outputPerMillionUsd: 4.0,
    rateLimitNote: 'Requires external API key & OpenAI-compatible base URL',
  },
];

export const RESPONSE_LENGTH_LABELS: Record<ResponseLength, { label: string; detail: string }> = {
  concise: { label: 'Concise', detail: '1–2 crisp paragraphs focused on immediate dialogue & action' },
  balanced: { label: 'Balanced', detail: '2–3 rich paragraphs blending action, interiority, and dialogue' },
  expansive: { label: 'Expansive', detail: '3–5 detailed paragraphs with atmospheric scene-setting' },
  literary: { label: 'Literary Novel', detail: 'Long-form immersive prose with deep sensory & lore texture' },
};

export const ROLEPLAY_STYLE_LABELS: Record<RoleplayStyle, { label: string; detail: string }> = {
  immersive_prose: { label: 'Immersive Prose', detail: 'Third-person vivid narration blended with natural character speech' },
  dialogue_driven: { label: 'Dialogue-Driven', detail: 'Fast back-and-forth exchanges with concise physical beats' },
  cinematic_action: { label: 'Cinematic Action', detail: 'Paced dramatic tension, blocking, and reactive movement' },
  gothic_literary: { label: 'Gothic & Archival', detail: 'Rich, atmospheric dark-fantasy cadence and heightened tone' },
};

export const MEMORY_BEHAVIOUR_LABELS: Record<MemoryBehaviour, { label: string; detail: string }> = {
  strict_canon: { label: 'Strict Canon Enforcement', detail: 'Prioritises established lore and prevents speculative contradictions' },
  adaptive_continuity: { label: 'Adaptive Continuity', detail: 'Blends retrieved lore seamlessly with evolving chat memory' },
  minimal_context: { label: 'Focused Immediate Context', detail: 'Keeps prompts compact for maximum speed and minimal token cost' },
};

export const DEFAULT_USER_SETTINGS: Omit<UserSettings, 'ownerId' | 'createdAt' | 'updatedAt'> = {
  provider: 'gemini',
  model: 'gemini-4-hydrogen',
  externalBaseUrl: 'https://openrouter.ai/api/v1',
  externalKeyConfigured: false,
  externalKeyLast4: '',
  creativity: 0.85,
  responseLength: 'balanced',
  roleplayStyle: 'immersive_prose',
  memoryBehaviour: 'strict_canon',
  characterInstructions: '',
  customSystemInstructions: '',
  theme: 'dark',
  customCharacterGroups: [],
  customLoreCategories: [],
  totalRequests: 0,
  totalInputTokens: 0,
  totalOutputTokens: 0,
  estimatedCostUsd: 0,
};

export const ASSET_PATHS = {
  crest: '/src/assets/images/archive_sanctuary_crest_1797493408384.jpg',
  banner: '/src/assets/images/archive_library_banner_1797493408241.jpg',
  magePortrait: '/src/assets/images/chronicle_portrait_mage_1797493408860.jpg',
  knightPortrait: '/src/assets/images/chronicle_portrait_knight_1797493409010.jpg',
  citadelVista: '/src/assets/images/obsidian_citadel_vista_1797493410157.jpg',
} as const;
