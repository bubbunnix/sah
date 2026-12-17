import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import net from 'net';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type {
  Character,
  ChatMessage,
  Conversation,
  LoreEntry,
  RetrievedContextRef,
  Storyline,
  UserSettings,
} from './src/types/archive';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

// Load Firebase config safely
interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

let firebaseConfig: FirebaseAppletConfig = {};
try {
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseAppletConfig;
  }
} catch (err) {
  console.error('Failed to read firebase-applet-config.json:', err);
}

const isFirebaseConfigured =
  Boolean(firebaseConfig.projectId) &&
  firebaseConfig.projectId !== 'remixed-project-id';

const adminApp = isFirebaseConfigured
  ? getApps().length
    ? getApp()
    : initializeApp({ projectId: firebaseConfig.projectId })
  : null;

// Server-side in-memory vault for optional external AI API keys (never exposed to browser)
const externalKeyVault = new Map<string, string>();

// Shared Gemini client utility (server-only)
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Model pricing table (USD per 1M tokens)
const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  'gemini-4-hydrogen': { input: 0.15, output: 0.6 },
  'gemini-3.5-flash-lite': { input: 0.075, output: 0.3 },
  'gemini-4-neon': { input: 1.25, output: 5.0 },
  'deepseek/deepseek-chat': { input: 0.27, output: 1.1 },
  'openai/gpt-4o-mini': { input: 0.15, output: 0.6 },
  'anthropic/claude-3.5-haiku': { input: 0.8, output: 4.0 },
};

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function calculateEstimatedCost(model: string, inputTokens: number, outputTokens: number): number {
  const rates = MODEL_PRICING[model] || { input: 0.25, output: 1.0 };
  const cost = (inputTokens / 1_000_000) * rates.input + (outputTokens / 1_000_000) * rates.output;
  return Number(cost.toFixed(6));
}

// Strict SSRF check for user-supplied OpenAI-compatible base URLs
function validateExternalBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid external provider Base URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('External provider Base URL must use HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Disallowed external provider hostname.');
  }
  if (net.isIP(host)) {
    if (
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80')
    ) {
      throw new Error('Private or loopback IP addresses are not allowed.');
    }
    const parts = host.split('.').map(Number);
    if (parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) {
      throw new Error('Private network IP addresses are not allowed.');
    }
  }
  return parsed.toString().replace(/\/+$/, '');
}

interface AuthedRequest extends Request {
  authUser?: {
    uid: string;
    email: string;
  };
}

async function requireAuthorizedUser(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
) {
  if (!adminApp) {
    res.status(503).json({ error: 'Authentication service is not configured yet.' });
    return;
  }
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  try {
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    const email = (decoded.email || '').toLowerCase();
    if (!decoded.email_verified || !email) {
      res.status(403).json({
        error: 'Email verification is required to access your archive.',
      });
      return;
    }
    req.authUser = { uid: decoded.uid, email };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session token.' });
  }
}

// ── Lore & Storyline Retrieval Engine ────────────────────────────────────────
function tokenize(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/'s\b/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  return new Set(words);
}

function retrieveRelevantContext(params: {
  characters: Character[];
  loreEntries: LoreEntry[];
  storylines: Storyline[];
  conversation: Conversation;
  recentMessages: ChatMessage[];
  userMessage: string;
  memoryBehaviour: UserSettings['memoryBehaviour'];
}): {
  selectedLore: LoreEntry[];
  selectedStorylines: Storyline[];
  refs: RetrievedContextRef[];
} {
  const {
    characters,
    loreEntries,
    storylines,
    conversation,
    recentMessages,
    userMessage,
    memoryBehaviour,
  } = params;

  const activeCharIds = new Set(characters.map((c) => c.id));
  const pinnedLoreIds = new Set(conversation.activeLoreIds || []);

  const queryCorpus = [
    userMessage,
    conversation.title,
    conversation.scenarioTitle,
    conversation.scenarioPrompt,
    conversation.memorySummary,
    ...(conversation.pinnedFacts || []),
    ...characters.map(
      (c) =>
        `${c.fullName} ${c.nicknames} ${c.classification} ${c.relationships} ${c.backstory} ${(c.tags || []).join(' ')}`,
    ),
    ...recentMessages.slice(-6).map((m) => m.content),
  ].join(' ');

  const queryCorpusLower = queryCorpus.toLowerCase();
  const queryTokens = tokenize(queryCorpus);

  // Respect canon isolation for lore entries unless explicitly pinned by the user
  const eligibleLore = loreEntries.filter((entry) => {
    if (pinnedLoreIds.has(entry.id)) return true;
    if (conversation.continuity === 'canon') return entry.isCanon !== false;
    return true;
  });

  // First pass: score Lore entries directly
  const loreScores = new Map<string, number>();
  for (const entry of eligibleLore) {
    let score = 0;
    if (pinnedLoreIds.has(entry.id)) score += 70;
    if (entry.relatedCharacterIds?.some((id) => activeCharIds.has(id))) score += 40;
    if (memoryBehaviour === 'strict_canon' && entry.isCanon) score += 10;

    if (entry.title && queryCorpusLower.includes(entry.title.toLowerCase())) {
      score += 28;
    }
    for (const tag of entry.tags || []) {
      if (tag.trim().length >= 2 && queryCorpusLower.includes(tag.toLowerCase())) {
        score += 12;
      }
    }

    const titleTokens = tokenize(`${entry.title} ${entry.category} ${(entry.tags || []).join(' ')}`);
    for (const tok of titleTokens) {
      if (queryTokens.has(tok)) score += 9;
    }

    const bodyTokens = tokenize(`${entry.description || ''} ${entry.additionalNotes || ''}`);
    let bodyHits = 0;
    for (const tok of bodyTokens) {
      if (queryTokens.has(tok)) bodyHits++;
    }
    score += Math.min(bodyHits * 2, 26);

    if (
      entry.category === 'Magic systems' ||
      entry.category === 'Laws and rules' ||
      entry.category === 'World history'
    ) {
      score += 7;
    }

    loreScores.set(entry.id, score);
  }

  // Second pass: multi-hop boost for lore entries linked to high-scoring entries
  for (const entry of eligibleLore) {
    const baseScore = loreScores.get(entry.id) || 0;
    if (baseScore >= 25) {
      for (const linkedId of [
        ...(entry.relatedLocationIds || []),
        ...(entry.relatedLoreIds || []),
      ]) {
        if (loreScores.has(linkedId)) {
          loreScores.set(linkedId, (loreScores.get(linkedId) || 0) + 18);
        }
      }
    }
  }

  const scoredLore = eligibleLore
    .map((entry) => ({ entry, score: loreScores.get(entry.id) || 0 }))
    .sort((a, b) => b.score - a.score);

  const maxLore = memoryBehaviour === 'minimal_context' ? 5 : 10;
  const isTiedOnlyToUnchosenChar = (charIds?: string[]) =>
    Boolean(charIds && charIds.length > 0 && !charIds.some((id) => activeCharIds.has(id)));

  const selectedLore = scoredLore
    .filter((item, idx) => {
      if (pinnedLoreIds.has(item.entry.id)) return true;
      // Do not pull lore entries that belong strictly to unchosen characters unless directly matched in the prompt/chat
      if (isTiedOnlyToUnchosenChar(item.entry.relatedCharacterIds) && item.score < 20) {
        return false;
      }
      return item.score > 0 || idx < 3;
    })
    .slice(0, maxLore)
    .map((item) => item.entry);

  const selectedLoreIds = new Set(selectedLore.map((l) => l.id));

  // Score Storylines (respecting canon isolation!)
  const eligibleStorylines = storylines.filter((s) => {
    if (conversation.continuity === 'canon') {
      return s.continuity === 'canon' || s.id === conversation.storylineId;
    }
    return s.continuity === 'canon' || s.id === conversation.storylineId;
  });

  const scoredStorylines = eligibleStorylines.map((story) => {
    let score = 0;
    if (story.id === conversation.storylineId) score += 80;
    if (story.continuity === 'canon' && story.status === 'Active') score += 20;
    if (story.referencedCharacterIds?.some((id) => activeCharIds.has(id))) score += 30;
    if (story.referencedLoreIds?.some((id) => selectedLoreIds.has(id))) score += 18;
    if (story.title && queryCorpusLower.includes(story.title.toLowerCase())) score += 22;

    const storyTokens = tokenize(
      `${story.title} ${story.kind} ${story.eraOrDate} ${story.summary} ${(story.tags || []).join(' ')}`,
    );
    for (const tok of storyTokens) {
      if (queryTokens.has(tok)) score += 7;
    }
    return { story, score };
  });

  scoredStorylines.sort((a, b) => b.score - a.score);
  const maxStories = memoryBehaviour === 'minimal_context' ? 3 : 6;
  const selectedStorylines = scoredStorylines
    .filter((item, idx) => {
      if (item.story.id === conversation.storylineId) return true;
      if (isTiedOnlyToUnchosenChar(item.story.referencedCharacterIds) && item.score < 25) {
        return false;
      }
      return item.score > 0 || idx === 0;
    })
    .slice(0, maxStories)
    .map((item) => item.story);

  const refs: RetrievedContextRef[] = [
    ...characters.map((c) => ({ type: 'character' as const, id: c.id, title: c.fullName })),
    ...selectedLore.map((l) => ({ type: 'lore' as const, id: l.id, title: l.title })),
    ...selectedStorylines.map((s) => ({ type: 'storyline' as const, id: s.id, title: s.title })),
  ];

  return { selectedLore, selectedStorylines, refs };
}

function extractInteractionText(interaction: {
  output_text?: string;
  steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
}): string {
  if (interaction.output_text && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  if (Array.isArray(interaction.steps)) {
    const parts: string[] = [];
    for (const step of interaction.steps) {
      if (step.type === 'model_output' && Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block.type === 'text' && block.text) {
            parts.push(block.text);
          }
        }
      }
    }
    return parts.join('').trim();
  }
  return '';
}

function isTransientCapacityError(err: unknown): boolean {
  const status = (err as { status?: number; statusCode?: number })?.status ??
    (err as { status?: number; statusCode?: number })?.statusCode;
  if (status === 503 || status === 429) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('rate limit') ||
    msg.includes('high demand') ||
    msg.includes('service_unavailable') ||
    msg.includes('timed out')
  );
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function callGeminiWithRetryAndFallback(params: {
  ai: GoogleGenAI;
  primaryModel: string;
  input: string;
  systemInstruction: string;
  thinkingLevel?: 'low' | 'medium';
  responseFormat?: {
    type: 'text';
    mime_type: 'application/json';
    schema?: Record<string, unknown>;
  };
}): Promise<{ text: string; usedModel: string }> {
  const { ai, primaryModel, input, systemInstruction, thinkingLevel = 'low', responseFormat } = params;
  const candidates =
    primaryModel === 'gemini-3.5-flash-lite'
      ? ['gemini-3.5-flash-lite']
      : [primaryModel, 'gemini-3.5-flash-lite'];

  let lastErr: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    // Cap primary at 14s and fast fallback at 12s so total response stays strictly under 30s
    const timeoutMs = i === 0 && candidates.length > 1 ? 14_000 : 12_000;
    try {
      const isGemini4 = model.startsWith('gemini-4-');
      const interaction = await withTimeout(
        ai.interactions.create({
          model,
          input,
          system_instruction: systemInstruction,
          ...(isGemini4 && thinkingLevel ? { generation_config: { thinking_level: thinkingLevel } } : {}),
          ...(responseFormat ? { response_format: responseFormat } : {}),
          store: false,
        }),
        timeoutMs,
        `Model ${model}`,
      );
      const text = extractInteractionText(
        interaction as unknown as {
          output_text?: string;
          steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
        },
      );
      return { text, usedModel: model };
    } catch (err) {
      lastErr = err;
      if (!isTransientCapacityError(err) || i === candidates.length - 1) {
        throw err;
      }
    }
  }
  throw lastErr;
}

async function streamGeminiWithFallback(params: {
  ai: GoogleGenAI;
  primaryModel: string;
  input: string;
  systemInstruction: string;
  thinkingLevel?: 'low' | 'medium';
  onDelta: (chunk: string) => void;
  isAborted: () => boolean;
}): Promise<{ text: string; usedModel: string }> {
  const { ai, primaryModel, input, systemInstruction, thinkingLevel = 'low', onDelta, isAborted } =
    params;
  const candidates =
    primaryModel === 'gemini-3.5-flash-lite'
      ? ['gemini-3.5-flash-lite']
      : [primaryModel, 'gemini-3.5-flash-lite'];

  let lastErr: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    const startTimeoutMs = i === 0 && candidates.length > 1 ? 14_000 : 12_000;
    let emittedAny = false;
    let fullText = '';

    try {
      const isGemini4 = model.startsWith('gemini-4-');
      const stream = await withTimeout(
        ai.interactions.create({
          model,
          input,
          system_instruction: systemInstruction,
          ...(isGemini4 && thinkingLevel ? { generation_config: { thinking_level: thinkingLevel } } : {}),
          stream: true,
          store: false,
        }),
        startTimeoutMs,
        `Model ${model}`,
      );

      const startedAt = Date.now();
      const maxStreamDurationMs = 26_000;
      const iterator = (stream as AsyncIterable<unknown>)[Symbol.asyncIterator]();

      while (!isAborted()) {
        const elapsed = Date.now() - startedAt;
        const waitMs = emittedAny
          ? Math.max(1_000, maxStreamDurationMs - elapsed)
          : Math.max(1_500, startTimeoutMs - elapsed);

        const nextStep = await withTimeout(
          iterator.next(),
          waitMs,
          `Model ${model} stream`,
        );

        if (nextStep.done) break;
        const event = nextStep.value as {
          event_type?: string;
          delta?: { type?: string; text?: string };
          interaction?: {
            output_text?: string;
            steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
          };
        };

        if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
          emittedAny = true;
          fullText += event.delta.text;
          onDelta(event.delta.text);
        } else if (!emittedAny && event.event_type === 'interaction.completed' && event.interaction) {
          const fallbackText = extractInteractionText(event.interaction);
          if (fallbackText) {
            emittedAny = true;
            fullText += fallbackText;
            onDelta(fallbackText);
          }
        }
      }

      return { text: fullText.trim(), usedModel: model };
    } catch (err) {
      lastErr = err;
      if (emittedAny || !isTransientCapacityError(err) || i === candidates.length - 1) {
        throw err;
      }
    }
  }
  throw lastErr;
}

function formatCharacterDossier(c: Character): string {
  const lines: string[] = [
    `### CHARACTER: ${c.fullName}${c.nicknames ? ` (Aliases/Nicknames: ${c.nicknames})` : ''}`,
    `Classification: ${c.classification}${c.age ? ` | Age: ${c.age}` : ''}${c.gender ? ` | Gender: ${c.gender}` : ''}`,
  ];
  const fields: Array<[string, string | undefined]> = [
    ['Appearance', c.appearance],
    ['Personality', c.personality],
    ['Behaviour & Mannerisms', c.behaviour],
    ['Speech Patterns & Voice', c.speechPatterns],
    ['Background & Backstory', c.backstory],
    ['Abilities & Powers', c.abilitiesAndPowers],
    ['Strengths & Weaknesses', c.strengthsAndWeaknesses],
    ['Relationships', c.relationships],
    ['Likes & Dislikes', c.likesAndDislikes],
    ['Important Memories', c.importantMemories],
    ['Private Secrets (Only known to this character unless revealed)', c.secrets],
    ['Goals & Motivations', c.goalsAndMotivations],
    ['Additional Notes', c.additionalNotes],
  ];
  for (const [label, val] of fields) {
    if (val && val.trim()) {
      lines.push(`- ${label}: ${val.trim()}`);
    }
  }
  if (c.customFields?.length) {
    for (const cf of c.customFields) {
      if (cf.label.trim() && cf.value.trim()) {
        lines.push(`- ${cf.label.trim()}: ${cf.value.trim()}`);
      }
    }
  }
  return lines.join('\n');
}

function buildRoleplaySystemInstruction(params: {
  characters: Character[];
  selectedLore: LoreEntry[];
  selectedStorylines: Storyline[];
  conversation: Conversation;
  settings: UserSettings;
  targetCharacterId?: string;
  directorNote?: string;
}): string {
  const {
    characters,
    selectedLore,
    selectedStorylines,
    conversation,
    settings,
    targetCharacterId,
    directorNote,
  } = params;

  const lengthGuide: Record<UserSettings['responseLength'], string> = {
    concise: 'Keep your response concise: 1–2 crisp, evocative paragraphs.',
    balanced: 'Write 2–3 well-paced paragraphs blending dialogue, physical action, and interiority.',
    expansive: 'Write 3–5 detailed paragraphs with rich scene atmosphere and character nuance.',
    literary: 'Write an immersive, literary-grade scene response (4–6 rich paragraphs) with sensory depth.',
  };

  const styleGuide: Record<UserSettings['roleplayStyle'], string> = {
    immersive_prose: 'Use vivid third-person prose with natural dialogue in quotation marks.',
    dialogue_driven: 'Lead with sharp, character-authentic dialogue supported by terse physical beats.',
    cinematic_action: 'Emphasize dynamic blocking, tension, sensory immediacy, and cause-and-effect.',
    gothic_literary: 'Adopt an atmospheric dark-fantasy literary cadence without sacrificing clarity.',
  };

  const activeSpeaker = targetCharacterId
    ? characters.find((c) => c.id === targetCharacterId)
    : characters[0];

  const multiCharNote =
    characters.length > 1
      ? `Multiple characters are present in this scene: ${characters.map((c) => c.fullName).join(', ')}. ${
          targetCharacterId && activeSpeaker
            ? `Respond primarily as ${activeSpeaker.fullName}, while keeping other present characters consistent if referenced.`
            : 'Bring in the appropriate character(s) naturally—prefix dialogue or perspective clearly if more than one character acts.'
        }`
      : `Portray ${characters[0]?.fullName || 'the character'} exclusively in-character.`;

  const continuityBlock =
    conversation.continuity === 'non-canon'
      ? `CONTINUITY MODE: NON-CANON / ALTERNATIVE UNIVERSE ("What-If"). Respect the characters' core psychology and baseline world rules, while honoring the specific divergence described in this scenario. Do not assume events here alter official canon.`
      : `CONTINUITY MODE: CANON. Strictly adhere to established world history, laws, magic rules, and canonical storyline facts. Do not invent lore that contradicts the archive.`;

  const userPersonaBlock = conversation.userPersonaName
    ? `USER ROLEPLAY PERSONA: "${conversation.userPersonaName}"${
        conversation.userPersonaSummary ? ` — ${conversation.userPersonaSummary}` : ''
      }.`
    : 'USER ROLEPLAY PERSONA: The user is playing their own character in first or third person.';

  const sections: string[] = [
    `You are the roleplay engine for "The World Archives", portraying fictional characters inside a private, persistent worldbuilding universe.`,
    `CORE ROLEPLAY LAWS (NON-NEGOTIABLE):
1. Stay strictly faithful to each character's established personality, speech patterns, mannerisms, flaws, goals, and relationships.
2. ${multiCharNote}
3. ${continuityBlock}
4. EPISTEMIC HONESTY: Distinguish between what a character personally knows and what is secret or unknown to them. Do NOT let a character magically know another character's hidden secrets, unspoken thoughts, or distant events they could not know.
5. DO NOT CONTRADICT LORE: Ground every magical effect, political reference, location detail, and historical fact in the retrieved archive entries below. If a detail is unestablished, keep it restrained and plausible without rewriting canon.
6. NEVER CONTROL THE USER'S CHARACTER: Never write dialogue, decisions, internal feelings, or forced physical outcomes for ${
      conversation.userPersonaName || 'the user character'
    }. React to their actions and leave space for their next move.
7. ${styleGuide[settings.roleplayStyle]} ${lengthGuide[settings.responseLength]}
8. Creativity guidance (scale 0.0–2.0): ${settings.creativity.toFixed(2)}.`,
    userPersonaBlock,
  ];

  if (settings.characterInstructions?.trim()) {
    sections.push(`GLOBAL CHARACTER INSTRUCTIONS:\n${settings.characterInstructions.trim()}`);
  }
  if (settings.customSystemInstructions?.trim()) {
    sections.push(`CUSTOM ARCHIVIST SYSTEM INSTRUCTIONS:\n${settings.customSystemInstructions.trim()}`);
  }
  if (directorNote && directorNote.trim()) {
    sections.push(
      `PRIVATE NARRATOR DIRECTION (Apply strictly to THIS response without quoting, mentioning, or breaking character):\n${directorNote
        .trim()
        .slice(0, 800)}`,
    );
  }

  if (conversation.scenarioTitle || conversation.scenarioPrompt) {
    sections.push(
      `CURRENT SCENE & SCENARIO (${conversation.scenarioTitle || 'Custom Scene'}):\n${
        conversation.scenarioPrompt || 'Begin naturally from the opening interaction.'
      }`,
    );
  }

  if (conversation.memorySummary || (conversation.pinnedFacts && conversation.pinnedFacts.length > 0)) {
    const factsList = (conversation.pinnedFacts || []).map((f) => `- ${f}`).join('\n');
    sections.push(
      `ISOLATED CONVERSATION MEMORY (Events from THIS chat only):\n${
        conversation.memorySummary ? `${conversation.memorySummary}\n` : ''
      }${factsList ? `Key Developments:\n${factsList}` : ''}`.trim(),
    );
  }

  sections.push(`CHARACTER DOSSIERS:\n${characters.map(formatCharacterDossier).join('\n\n')}`);

  if (selectedLore.length > 0) {
    const loreText = selectedLore
      .map(
        (l) =>
          `### LORE [${l.category}${l.isCanon ? ' · Canon' : ' · Non-Canon'}]: ${l.title}\n${
            l.description
          }${l.additionalNotes ? `\nNotes: ${l.additionalNotes}` : ''}`,
      )
      .join('\n\n');
    sections.push(`RETRIEVED WORLDBUILDING LORE:\n${loreText}`);
  }

  if (selectedStorylines.length > 0) {
    const storyText = selectedStorylines
      .map(
        (s) =>
          `### STORYLINE [${s.kind} · ${s.continuity.toUpperCase()}${
            s.eraOrDate ? ` · ${s.eraOrDate}` : ''
          }]: ${s.title}\n${s.summary ? `Summary: ${s.summary}\n` : ''}${s.content}`,
      )
      .join('\n\n');
    sections.push(`RELEVANT STORYLINES & TIMELINE CONTEXT:\n${storyText}`);
  }

  return sections.join('\n\n---\n\n');
}

// ── Express Application ──────────────────────────────────────────────────────
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, firebaseConfigured: isFirebaseConfigured });
});

app.get('/api/settings/usage-info', requireAuthorizedUser, (req: AuthedRequest, res) => {
  const uid = req.authUser!.uid;
  const sessionKey = externalKeyVault.get(uid);
  const envKey = process.env.EXTERNAL_AI_API_KEY;
  const activeExternalKey = sessionKey || (envKey && envKey.trim() ? envKey.trim() : '');

  res.json({
    geminiConfigured: Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY',
    ),
    externalKeyConfigured: Boolean(activeExternalKey),
    externalKeyLast4: activeExternalKey ? activeExternalKey.slice(-4) : '',
    externalKeySource: sessionKey ? 'session' : envKey ? 'env' : 'none',
  });
});

app.post('/api/settings/external-key', requireAuthorizedUser, (req: AuthedRequest, res) => {
  const uid = req.authUser!.uid;
  const { apiKey } = req.body as { apiKey?: unknown };
  if (typeof apiKey !== 'string' || apiKey.trim().length < 8 || apiKey.trim().length > 300) {
    res.status(400).json({ error: 'Please provide a valid external API key (8–300 characters).' });
    return;
  }
  const trimmed = apiKey.trim();
  externalKeyVault.set(uid, trimmed);
  res.json({
    configured: true,
    last4: trimmed.slice(-4),
  });
});

app.delete('/api/settings/external-key', requireAuthorizedUser, (req: AuthedRequest, res) => {
  const uid = req.authUser!.uid;
  externalKeyVault.delete(uid);
  res.json({ configured: false, last4: '' });
});

app.post('/api/settings/test-ai', requireAuthorizedUser, async (_req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key is not configured on the server. Check Settings > Secrets.',
    });
    return;
  }
  try {
    const result = await callGeminiWithRetryAndFallback({
      ai,
      primaryModel: 'gemini-4-hydrogen',
      input: 'Confirm connection in one brief sentence.',
      systemInstruction: 'Respond concisely.',
      thinkingLevel: 'low',
    });
    res.json({
      ok: true,
      model: result.usedModel,
      sample: result.text,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Built-in AI connection test failed.';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/roleplay/respond', requireAuthorizedUser, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.uid;
  try {
    const body = req.body as {
      conversation: Conversation;
      characters: Character[];
      loreEntries: LoreEntry[];
      storylines: Storyline[];
      recentMessages: ChatMessage[];
      userMessage: string;
      settings: UserSettings;
      targetCharacterId?: string;
      directorNote?: string;
    };

    if (!body?.conversation || !Array.isArray(body.characters) || body.characters.length === 0) {
      res.status(400).json({ error: 'At least one character and an active conversation are required.' });
      return;
    }
    if (typeof body.userMessage !== 'string' || !body.userMessage.trim()) {
      res.status(400).json({ error: 'Message content cannot be empty.' });
      return;
    }

    const settings = body.settings;
    const { selectedLore, selectedStorylines, refs } = retrieveRelevantContext({
      characters: body.characters,
      loreEntries: body.loreEntries || [],
      storylines: body.storylines || [],
      conversation: body.conversation,
      recentMessages: body.recentMessages || [],
      userMessage: body.userMessage,
      memoryBehaviour: settings.memoryBehaviour || 'strict_canon',
    });

    const systemInstruction = buildRoleplaySystemInstruction({
      characters: body.characters,
      selectedLore,
      selectedStorylines,
      conversation: body.conversation,
      settings,
      targetCharacterId: body.targetCharacterId,
      directorNote: typeof body.directorNote === 'string' ? body.directorNote : undefined,
    });

    const recentWindow = (body.recentMessages || []).slice(-18);
    const activeSpeaker = body.targetCharacterId
      ? body.characters.find((c) => c.id === body.targetCharacterId) || body.characters[0]
      : body.characters[0];

    let replyText = '';
    let inputTokens = 0;
    let outputTokens = 0;
    let usedModel = settings.model || 'gemini-4-hydrogen';

    if (settings.provider === 'openai_compatible') {
      const extKey =
        externalKeyVault.get(uid) ||
        (process.env.EXTERNAL_AI_API_KEY ? process.env.EXTERNAL_AI_API_KEY.trim() : '');
      if (!extKey) {
        res.status(400).json({
          error:
            'No external provider API key is configured. Add one in Settings or switch to Gemini.',
        });
        return;
      }

      const safeBaseUrl = validateExternalBaseUrl(
        settings.externalBaseUrl || 'https://openrouter.ai/api/v1',
      );
      const maxTokensMap: Record<UserSettings['responseLength'], number> = {
        concise: 320,
        balanced: 650,
        expansive: 1100,
        literary: 1700,
      };

      const chatMessages = [
        { role: 'system', content: systemInstruction },
        ...recentWindow.map((m) => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          content:
            m.role === 'user'
              ? `${m.speakerName || 'User'}: ${m.content}`
              : `${m.speakerName}: ${m.content}`,
        })),
        {
          role: 'user',
          content: `${body.conversation.userPersonaName || 'Archivist'}: ${body.userMessage.trim()}`,
        },
      ];

      const extRes = await fetch(`${safeBaseUrl}/chat/completions`, {
        method: 'POST',
        signal: AbortSignal.timeout(25_000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${extKey}`,
        },
        body: JSON.stringify({
          model: settings.model || 'deepseek/deepseek-chat',
          messages: chatMessages,
          temperature: Math.min(2, Math.max(0, settings.creativity ?? 0.85)),
          max_tokens: maxTokensMap[settings.responseLength || 'balanced'],
        }),
      });

      const extJson = (await extRes.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
        error?: { message?: string };
      };

      if (!extRes.ok) {
        res.status(extRes.status).json({
          error: extJson?.error?.message || `External provider returned HTTP ${extRes.status}.`,
        });
        return;
      }

      replyText = extJson.choices?.[0]?.message?.content?.trim() || '';
      inputTokens =
        extJson.usage?.prompt_tokens ??
        estimateTokens(systemInstruction + chatMessages.map((m) => m.content).join(' '));
      outputTokens = extJson.usage?.completion_tokens ?? estimateTokens(replyText);
    } else {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Gemini API key is not configured on the server. Check Settings > Secrets in AI Studio.',
        });
        return;
      }

      const transcript = recentWindow
        .map((m) =>
          m.role === 'user'
            ? `[${m.speakerName || body.conversation.userPersonaName || 'User'}]: ${m.content}`
            : `[${m.speakerName}]: ${m.content}`,
        )
        .join('\n\n');

      const promptInput = [
        transcript ? `RECENT SCENE TRANSCRIPT:\n${transcript}` : '',
        `NEW USER TURN (${body.conversation.userPersonaName || 'Archivist'}):\n${body.userMessage.trim()}`,
        `Write ${
          body.characters.length > 1 && !body.targetCharacterId
            ? 'the next in-character response'
            : `${activeSpeaker.fullName}'s next in-character response`
        }:`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const modelName = settings.model || 'gemini-4-hydrogen';
      const result = await callGeminiWithRetryAndFallback({
        ai,
        primaryModel: modelName,
        input: promptInput,
        systemInstruction,
        thinkingLevel: 'low',
      });

      replyText = result.text;
      usedModel = result.usedModel;
      inputTokens = estimateTokens(systemInstruction + promptInput);
      outputTokens = estimateTokens(replyText);
    }

    if (!replyText) {
      res.status(502).json({ error: 'The AI model returned an empty response.' });
      return;
    }

    const estimatedCostUsd = calculateEstimatedCost(usedModel, inputTokens, outputTokens);

    res.json({
      reply: replyText,
      speakerCharacterId: activeSpeaker.id,
      speakerName:
        body.characters.length > 1 && !body.targetCharacterId
          ? body.characters.map((c) => c.fullName.split(' ')[0]).join(' & ')
          : activeSpeaker.fullName,
      retrievedContext: refs,
      usage: {
        inputTokens,
        outputTokens,
        estimatedCostUsd,
      },
    });
  } catch (err: unknown) {
    console.error('Roleplay response error:', err);
    const message = err instanceof Error ? err.message : 'Failed to generate roleplay response.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/roleplay/respond-stream', requireAuthorizedUser, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.uid;
  try {
    const body = req.body as {
      conversation: Conversation;
      characters: Character[];
      loreEntries: LoreEntry[];
      storylines: Storyline[];
      recentMessages: ChatMessage[];
      userMessage: string;
      settings: UserSettings;
      targetCharacterId?: string;
      directorNote?: string;
    };

    if (!body?.conversation || !Array.isArray(body.characters) || body.characters.length === 0) {
      res.status(400).json({ error: 'At least one character and an active conversation are required.' });
      return;
    }
    if (typeof body.userMessage !== 'string' || !body.userMessage.trim()) {
      res.status(400).json({ error: 'Message content cannot be empty.' });
      return;
    }

    const settings = body.settings;
    let extKey = '';
    let safeBaseUrl = '';
    let aiClient: GoogleGenAI | null = null;

    if (settings.provider === 'openai_compatible') {
      extKey =
        externalKeyVault.get(uid) ||
        (process.env.EXTERNAL_AI_API_KEY ? process.env.EXTERNAL_AI_API_KEY.trim() : '');
      if (!extKey) {
        res.status(400).json({
          error:
            'No external provider API key is configured. Add one in Settings or switch to Gemini.',
        });
        return;
      }
      safeBaseUrl = validateExternalBaseUrl(
        settings.externalBaseUrl || 'https://openrouter.ai/api/v1',
      );
    } else {
      aiClient = getGeminiClient();
      if (!aiClient) {
        res.status(503).json({
          error:
            'Gemini API key is not configured on the server. Check Settings > Secrets in AI Studio.',
        });
        return;
      }
    }

    const { selectedLore, selectedStorylines, refs } = retrieveRelevantContext({
      characters: body.characters,
      loreEntries: body.loreEntries || [],
      storylines: body.storylines || [],
      conversation: body.conversation,
      recentMessages: body.recentMessages || [],
      userMessage: body.userMessage,
      memoryBehaviour: settings.memoryBehaviour || 'strict_canon',
    });

    const systemInstruction = buildRoleplaySystemInstruction({
      characters: body.characters,
      selectedLore,
      selectedStorylines,
      conversation: body.conversation,
      settings,
      targetCharacterId: body.targetCharacterId,
      directorNote: typeof body.directorNote === 'string' ? body.directorNote : undefined,
    });

    const recentWindow = (body.recentMessages || []).slice(-18);
    const activeSpeaker = body.targetCharacterId
      ? body.characters.find((c) => c.id === body.targetCharacterId) || body.characters[0]
      : body.characters[0];

    const speakerName =
      body.characters.length > 1 && !body.targetCharacterId
        ? body.characters.map((c) => c.fullName.split(' ')[0]).join(' & ')
        : activeSpeaker.fullName;

    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded && !clientClosed) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    writeEvent({
      type: 'meta',
      speakerCharacterId: activeSpeaker.id,
      speakerName,
      retrievedContext: refs,
    });

    let replyText = '';
    let inputTokens = 0;
    let outputTokens = 0;
    let usedModel = settings.model || 'gemini-4-hydrogen';

    try {
      if (settings.provider === 'openai_compatible') {
        const maxTokensMap: Record<UserSettings['responseLength'], number> = {
          concise: 320,
          balanced: 650,
          expansive: 1100,
          literary: 1700,
        };

        const chatMessages = [
          { role: 'system', content: systemInstruction },
          ...recentWindow.map((m) => ({
            role: m.role === 'user' ? 'user' : 'assistant',
            content:
              m.role === 'user'
                ? `${m.speakerName || 'User'}: ${m.content}`
                : `${m.speakerName}: ${m.content}`,
          })),
          {
            role: 'user',
            content: `${body.conversation.userPersonaName || 'Archivist'}: ${body.userMessage.trim()}`,
          },
        ];

        const extRes = await fetch(`${safeBaseUrl}/chat/completions`, {
          method: 'POST',
          signal: AbortSignal.timeout(26_000),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${extKey}`,
          },
          body: JSON.stringify({
            model: settings.model || 'deepseek/deepseek-chat',
            messages: chatMessages,
            temperature: Math.min(2, Math.max(0, settings.creativity ?? 0.85)),
            max_tokens: maxTokensMap[settings.responseLength || 'balanced'],
            stream: true,
          }),
        });

        if (!extRes.ok) {
          const errText = await extRes.text();
          let errMsg = `External provider returned HTTP ${extRes.status}.`;
          try {
            const parsedErr = JSON.parse(errText) as { error?: { message?: string } };
            if (parsedErr.error?.message) errMsg = parsedErr.error.message;
          } catch {
            // keep generic HTTP status message
          }
          writeEvent({ type: 'error', error: errMsg });
          res.end();
          return;
        }

        const reader = extRes.body?.getReader();
        if (!reader) {
          writeEvent({ type: 'error', error: 'External provider stream unavailable.' });
          res.end();
          return;
        }

        const decoder = new TextDecoder();
        let buffer = '';
        while (!clientClosed) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const dataStr = trimmed.slice('data:'.length).trim();
            if (!dataStr || dataStr === '[DONE]') continue;
            try {
              const parsed = JSON.parse(dataStr) as {
                choices?: Array<{ delta?: { content?: string } }>;
              };
              const delta = parsed.choices?.[0]?.delta?.content;
              if (delta) {
                replyText += delta;
                writeEvent({ type: 'delta', text: delta });
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }

        replyText = replyText.trim();
        inputTokens = estimateTokens(
          systemInstruction + chatMessages.map((m) => m.content).join(' '),
        );
        outputTokens = estimateTokens(replyText);
      } else if (aiClient) {
        const transcript = recentWindow
          .map((m) =>
            m.role === 'user'
              ? `[${m.speakerName || body.conversation.userPersonaName || 'User'}]: ${m.content}`
              : `[${m.speakerName}]: ${m.content}`,
          )
          .join('\n\n');

        const promptInput = [
          transcript ? `RECENT SCENE TRANSCRIPT:\n${transcript}` : '',
          `NEW USER TURN (${body.conversation.userPersonaName || 'Archivist'}):\n${body.userMessage.trim()}`,
          `Write ${
            body.characters.length > 1 && !body.targetCharacterId
              ? 'the next in-character response'
              : `${activeSpeaker.fullName}'s next in-character response`
          }:`,
        ]
          .filter(Boolean)
          .join('\n\n');

        const result = await streamGeminiWithFallback({
          ai: aiClient,
          primaryModel: settings.model || 'gemini-4-hydrogen',
          input: promptInput,
          systemInstruction,
          thinkingLevel: 'low',
          onDelta: (chunk) => writeEvent({ type: 'delta', text: chunk }),
          isAborted: () => clientClosed,
        });

        replyText = result.text;
        usedModel = result.usedModel;
        inputTokens = estimateTokens(systemInstruction + promptInput);
        outputTokens = estimateTokens(replyText);
      }

      if (!clientClosed) {
        if (!replyText) {
          writeEvent({ type: 'error', error: 'The AI model returned an empty response.' });
        } else {
          const estimatedCostUsd = calculateEstimatedCost(usedModel, inputTokens, outputTokens);
          writeEvent({
            type: 'done',
            reply: replyText,
            usedModel,
            usage: {
              inputTokens,
              outputTokens,
              estimatedCostUsd,
            },
          });
        }
      }
    } catch (streamErr: unknown) {
      console.error('Roleplay streaming error:', streamErr);
      const message =
        streamErr instanceof Error ? streamErr.message : 'Failed to stream roleplay response.';
      writeEvent({ type: 'error', error: message });
    } finally {
      if (!res.writableEnded) res.end();
    }
  } catch (err: unknown) {
    console.error('Roleplay stream setup error:', err);
    const message = err instanceof Error ? err.message : 'Failed to initialize response stream.';
    if (!res.headersSent) {
      res.status(500).json({ error: message });
    } else if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
      res.end();
    }
  }
});

app.post('/api/roleplay/summarize-memory', requireAuthorizedUser, async (req: AuthedRequest, res) => {
  const uid = req.authUser!.uid;
  try {
    const body = req.body as {
      conversation: Conversation;
      messages: ChatMessage[];
      settings: UserSettings;
    };

    if (!body?.conversation || !Array.isArray(body.messages) || body.messages.length === 0) {
      res.status(400).json({ error: 'Conversation messages are required to consolidate memory.' });
      return;
    }

    const transcript = body.messages
      .slice(-30)
      .map((m) => `${m.speakerName}: ${m.content}`)
      .join('\n\n');

    const prompt = `Consolidate the key events, character relationship shifts, promises, injuries, revelations, and current physical setting from THIS roleplay conversation only.
Keep existing memory accurate and update it with newly occurred developments. Do not invent facts.

EXISTING MEMORY SUMMARY:
${body.conversation.memorySummary || 'None yet.'}

EXISTING PINNED FACTS:
${(body.conversation.pinnedFacts || []).join('\n') || 'None yet.'}

RECENT TRANSCRIPT:
${transcript}`;

    const settings = body.settings;
    let summary = '';
    let pinnedFacts: string[] = [];

    if (settings.provider === 'openai_compatible') {
      const extKey =
        externalKeyVault.get(uid) ||
        (process.env.EXTERNAL_AI_API_KEY ? process.env.EXTERNAL_AI_API_KEY.trim() : '');
      if (!extKey) {
        res.status(400).json({ error: 'External API key not configured.' });
        return;
      }
      const safeBaseUrl = validateExternalBaseUrl(
        settings.externalBaseUrl || 'https://openrouter.ai/api/v1',
      );
      const extRes = await fetch(`${safeBaseUrl}/chat/completions`, {
        method: 'POST',
        signal: AbortSignal.timeout(25_000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${extKey}`,
        },
        body: JSON.stringify({
          model: settings.model || 'deepseek/deepseek-chat',
          messages: [
            {
              role: 'system',
              content:
                'Return strictly valid JSON with keys "memorySummary" (string, max 250 words) and "pinnedFacts" (array of up to 8 short concise strings).',
            },
            { role: 'user', content: prompt },
          ],
          temperature: 0.2,
        }),
      });
      const extJson = (await extRes.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const raw = extJson.choices?.[0]?.message?.content?.trim() || '{}';
      const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
      const parsed = JSON.parse(cleaned) as { memorySummary?: string; pinnedFacts?: string[] };
      summary = parsed.memorySummary || '';
      pinnedFacts = Array.isArray(parsed.pinnedFacts) ? parsed.pinnedFacts.slice(0, 12) : [];
    } else {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }
      const result = await callGeminiWithRetryAndFallback({
        ai,
        primaryModel: 'gemini-4-hydrogen',
        input: prompt,
        systemInstruction:
          'Extract concise, accurate conversation-only continuity memory without inventing lore.',
        thinkingLevel: 'low',
        responseFormat: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              memorySummary: {
                type: 'string',
                description: 'Concise 2-4 sentence summary of current scene state and events.',
              },
              pinnedFacts: {
                type: 'array',
                items: { type: 'string' },
                description: 'Up to 8 concise factual bullet points from this chat.',
              },
            },
            required: ['memorySummary', 'pinnedFacts'],
          },
        },
      });
      const parsed = JSON.parse(result.text || '{}') as {
        memorySummary?: string;
        pinnedFacts?: string[];
      };
      summary = parsed.memorySummary || '';
      pinnedFacts = Array.isArray(parsed.pinnedFacts) ? parsed.pinnedFacts.slice(0, 12) : [];
    }

    res.json({
      memorySummary: summary.slice(0, 11000),
      pinnedFacts: pinnedFacts.map((f) => String(f).slice(0, 380)).slice(0, 12),
    });
  } catch (err: unknown) {
    console.error('Summarize memory error:', err);
    const message = err instanceof Error ? err.message : 'Failed to summarize memory.';
    res.status(500).json({ error: message });
  }
});

// ── Vite / Production Static Middleware ──────────────────────────────────────
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await import('vite');
    const viteServer = await vite.createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`The World Archives server listening on port ${PORT}`);
  });
}

startServer();
