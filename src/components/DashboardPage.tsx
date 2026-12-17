import React, { useMemo, useState } from 'react';
import {
  Search,
  UserPlus,
  BookPlus,
  GitBranchPlus,
  MessageSquarePlus,
  Sparkles,
  ArrowRight,
} from 'lucide-react';
import type {
  AppSection,
  Character,
  Conversation,
  LoreEntry,
  Storyline,
} from '../types/archive';
import { ASSET_PATHS } from '../lib/constants';
import { sanitizeImageSrc } from '../lib/imageUtils';

interface DashboardPageProps {
  characters: Character[];
  lore: LoreEntry[];
  storylines: Storyline[];
  conversations: Conversation[];
  onNavigate: (section: AppSection, focusId?: string, createAction?: boolean) => void;
  onSeedStarter: () => Promise<void>;
  seeding: boolean;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  characters,
  lore,
  storylines,
  conversations,
  onNavigate,
  onSeedStarter,
  seeding,
}) => {
  const [globalQuery, setGlobalQuery] = useState('');

  const searchResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return null;

    const charMatches = characters.filter((c) =>
      [c.fullName, c.nicknames, c.classification, c.backstory, c.personality, ...c.tags]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
    const loreMatches = lore.filter((l) =>
      [l.title, l.category, l.description, l.additionalNotes, ...l.tags]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
    const storyMatches = storylines.filter((s) =>
      [s.title, s.kind, s.eraOrDate, s.summary, s.content, ...s.tags]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
    const chatMatches = conversations.filter((c) =>
      [c.title, c.scenarioTitle, c.scenarioPrompt, c.lastMessagePreview]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );

    return {
      characters: charMatches.slice(0, 6),
      lore: loreMatches.slice(0, 6),
      storylines: storyMatches.slice(0, 6),
      conversations: chatMatches.slice(0, 6),
      total:
        charMatches.length + loreMatches.length + storyMatches.length + chatMatches.length,
    };
  }, [globalQuery, characters, lore, storylines, conversations]);

  const activeStorylines = useMemo(
    () => storylines.filter((s) => s.status === 'Active' || s.status === 'Draft').slice(0, 5),
    [storylines],
  );

  const recentChats = useMemo(
    () => conversations.filter((c) => !c.archived).slice(0, 5),
    [conversations],
  );

  const isEmptyUniverse =
    characters.length === 0 && lore.length === 0 && storylines.length === 0;

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      {/* Sanctuary Hero Banner */}
      <section className="relative rounded-2xl overflow-hidden border border-[#DDD6C9] dark:border-[#32283E] bg-[#16111D]">
        <div className="h-56 md:h-64 w-full relative">
          <img
            src={ASSET_PATHS.banner}
            alt="Candlelit archival scriptorium and brass astrolabe"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0E0B12] via-[#0E0B12]/65 to-[#0E0B12]/25" />
          <div className="absolute inset-0 p-6 md:p-8 flex flex-col justify-end">
            <p className="text-xs tracking-wider text-[#C6A15B] mb-1.5">
              Private Worldbuilding Sanctuary
            </p>
            <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#F6F0E6] text-balance max-w-2xl">
              Your Living Universe &amp; Roleplay Chronicle
            </h1>
            <p className="text-sm text-[#CEC6D8] mt-2 max-w-2xl">
              Maintain canonical lore, craft layered characters, branch non-canon scenarios, and
              converse with living personas grounded in your archive.
            </p>
          </div>
        </div>
      </section>

      {/* Global Cross-Archive Search */}
      <section className="space-y-4">
        <div className="relative">
          <Search className="w-4 h-4 text-[#7B7188] dark:text-[#8E849C] absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={globalQuery}
            onChange={(e) => setGlobalQuery(e.target.value)}
            placeholder="Search across all characters, lore entries, storylines, tags, and AI chats…"
            className="w-full pl-11 pr-4 py-3 rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-sm text-[#1D1924] dark:text-[#EDE8F0] placeholder-[#7B7188] dark:placeholder-[#7C728A] focus:outline-none focus:border-[#8F6A28] dark:focus:border-[#C6A15B]"
          />
        </div>

        {searchResults && (
          <div className="rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
                Archive Search Results
              </h2>
              <span className="font-mono-tabular text-xs text-[#7B7188] dark:text-[#8E849C]">
                {searchResults.total} matches
              </span>
            </div>

            {searchResults.total === 0 ? (
              <p className="text-sm text-[#544B61] dark:text-[#ABA1B8]">
                No entries matched &ldquo;{globalQuery}&rdquo;. Try searching a character name,
                location, magic rule, or tag.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {searchResults.characters.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onNavigate('characters', c.id)}
                    className="flex items-center justify-between gap-3 p-3 rounded-lg border border-[#EAE4D9] dark:border-[#2B2236] hover:border-[#C6A15B]/50 text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1D1924] dark:text-[#EDE8F0] truncate">
                        {c.fullName}
                      </p>
                      <p className="text-xs text-[#7B7188] dark:text-[#8E849C] truncate">
                        Character · {c.classification}
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#C6A15B] shrink-0" />
                  </button>
                ))}
                {searchResults.lore.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => onNavigate('lore', l.id)}
                    className="flex items-center justify-between gap-3 p-3 rounded-lg border border-[#EAE4D9] dark:border-[#2B2236] hover:border-[#C6A15B]/50 text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1D1924] dark:text-[#EDE8F0] truncate">
                        {l.title}
                      </p>
                      <p className="text-xs text-[#7B7188] dark:text-[#8E849C] truncate">
                        Lore · {l.category} · {l.isCanon ? 'Canon' : 'Non-Canon'}
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#C6A15B] shrink-0" />
                  </button>
                ))}
                {searchResults.storylines.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onNavigate('storyline', s.id)}
                    className="flex items-center justify-between gap-3 p-3 rounded-lg border border-[#EAE4D9] dark:border-[#2B2236] hover:border-[#C6A15B]/50 text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1D1924] dark:text-[#EDE8F0] truncate">
                        {s.title}
                      </p>
                      <p className="text-xs text-[#7B7188] dark:text-[#8E849C] truncate">
                        Storyline · {s.kind} · {s.continuity === 'canon' ? 'Canon' : 'Non-Canon'}
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#C6A15B] shrink-0" />
                  </button>
                ))}
                {searchResults.conversations.map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => onNavigate('chats', conv.id)}
                    className="flex items-center justify-between gap-3 p-3 rounded-lg border border-[#EAE4D9] dark:border-[#2B2236] hover:border-[#C6A15B]/50 text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1D1924] dark:text-[#EDE8F0] truncate">
                        {conv.title}
                      </p>
                      <p className="text-xs text-[#7B7188] dark:text-[#8E849C] truncate">
                        AI Chat · {conv.continuity === 'canon' ? 'Canon' : 'Non-Canon'} ·{' '}
                        {conv.messageCount} messages
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#C6A15B] shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Quick Actions & Universe Summary */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('characters', undefined, true)}
          className="flex items-center gap-3 p-4 rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] hover:border-[#C6A15B]/60 text-left transition-colors cursor-pointer"
        >
          <UserPlus className="w-5 h-5 text-[#8F6A28] dark:text-[#C6A15B] shrink-0" />
          <div className="min-w-0">
            <span className="text-sm font-medium block truncate">New Character</span>
            <span className="font-mono-tabular text-xs text-[#7B7188] dark:text-[#8E849C]">
              {characters.length} archived
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('lore', undefined, true)}
          className="flex items-center gap-3 p-4 rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] hover:border-[#C6A15B]/60 text-left transition-colors cursor-pointer"
        >
          <BookPlus className="w-5 h-5 text-[#8F6A28] dark:text-[#C6A15B] shrink-0" />
          <div className="min-w-0">
            <span className="text-sm font-medium block truncate">New Lore Entry</span>
            <span className="font-mono-tabular text-xs text-[#7B7188] dark:text-[#8E849C]">
              {lore.length} entries
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('storyline', undefined, true)}
          className="flex items-center gap-3 p-4 rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] hover:border-[#C6A15B]/60 text-left transition-colors cursor-pointer"
        >
          <GitBranchPlus className="w-5 h-5 text-[#8F6A28] dark:text-[#C6A15B] shrink-0" />
          <div className="min-w-0">
            <span className="text-sm font-medium block truncate">New Storyline</span>
            <span className="font-mono-tabular text-xs text-[#7B7188] dark:text-[#8E849C]">
              {storylines.length} arcs
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('chats', undefined, true)}
          className="flex items-center gap-3 p-4 rounded-xl border border-[#C6A15B]/50 bg-[#C6A15B]/12 dark:bg-[#C6A15B]/15 hover:bg-[#C6A15B]/20 text-left transition-colors cursor-pointer"
        >
          <MessageSquarePlus className="w-5 h-5 text-[#8F6A28] dark:text-[#C6A15B] shrink-0" />
          <div className="min-w-0">
            <span className="text-sm font-semibold block truncate text-[#1D1924] dark:text-[#F2ECE2]">
              Start Roleplay
            </span>
            <span className="font-mono-tabular text-xs text-[#544B61] dark:text-[#CBBFA8]">
              {conversations.length} sessions
            </span>
          </div>
        </button>
      </section>

      {/* Optional Empty Universe Starter Pack */}
      {isEmptyUniverse && (
        <section className="rounded-xl border border-[#C6A15B]/40 bg-white dark:bg-[#17121E] p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
              Your Archive Is Blank
            </h2>
            <p className="text-sm text-[#544B61] dark:text-[#ABA1B8]">
              Begin building your own universe from scratch above, or load a starter dark-fantasy
              chronicle (2 illustrated characters, 2 lore entries, and 1 canon arc) to explore
              roleplay immediately.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={onSeedStarter}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold hover:bg-[#D5B26E] transition-colors shrink-0 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" />
            <span>{seeding ? 'Loading Chronicle…' : 'Load Starter Chronicle'}</span>
          </button>
        </section>
      )}

      {/* 2x2 Overview Sections */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recently Edited Characters */}
        <div className="rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
              Recently Edited Characters
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('characters')}
              className="text-xs font-medium text-[#8F6A28] dark:text-[#C6A15B] hover:underline cursor-pointer whitespace-nowrap"
            >
              View all
            </button>
          </div>

          {characters.length === 0 ? (
            <p className="text-sm text-[#7B7188] dark:text-[#8E849C]">
              No characters recorded yet. Create your first profile to populate the cast.
            </p>
          ) : (
            <div className="divide-y divide-[#EAE4D9] dark:divide-[#282033]">
              {characters.slice(0, 5).map((char) => {
                const img = sanitizeImageSrc(char.imageUrl);
                return (
                  <button
                    key={char.id}
                    type="button"
                    onClick={() => onNavigate('characters', char.id)}
                    className="w-full py-3 flex items-center gap-3.5 text-left hover:opacity-85 transition-opacity cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-lg overflow-hidden border border-[#DDD6C9] dark:border-[#32283E] bg-[#221B2C] shrink-0 flex items-center justify-center">
                      {img ? (
                        <img
                          src={img}
                          alt={char.fullName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="font-display text-lg text-[#C6A15B]">
                          {char.fullName.charAt(0)}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#1D1924] dark:text-[#EDE8F0] truncate">
                        {char.fullName}
                      </p>
                      <p className="text-xs text-[#7B7188] dark:text-[#8E849C] truncate">
                        {char.classification}
                        {char.nicknames ? ` · ${char.nicknames}` : ''}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Recently Updated Lore */}
        <div className="rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
              Recently Updated Lore
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('lore')}
              className="text-xs font-medium text-[#8F6A28] dark:text-[#C6A15B] hover:underline cursor-pointer whitespace-nowrap"
            >
              View archive
            </button>
          </div>

          {lore.length === 0 ? (
            <p className="text-sm text-[#7B7188] dark:text-[#8E849C]">
              No worldbuilding records yet. Add locations, magic systems, or factions.
            </p>
          ) : (
            <div className="divide-y divide-[#EAE4D9] dark:divide-[#282033]">
              {lore.slice(0, 5).map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onNavigate('lore', entry.id)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:opacity-85 transition-opacity cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#1D1924] dark:text-[#EDE8F0] truncate">
                      {entry.title}
                    </p>
                    <p className="text-xs text-[#7B7188] dark:text-[#8E849C] truncate">
                      {entry.category} · {entry.isCanon ? 'Canon' : 'Non-Canon'}
                    </p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#7B7188] dark:text-[#8E849C] shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Active Storylines */}
        <div className="rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
              Active Storylines
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('storyline')}
              className="text-xs font-medium text-[#8F6A28] dark:text-[#C6A15B] hover:underline cursor-pointer whitespace-nowrap"
            >
              Open timelines
            </button>
          </div>

          {activeStorylines.length === 0 ? (
            <p className="text-sm text-[#7B7188] dark:text-[#8E849C]">
              No active arcs or chapters yet. Map out your canon and alternative universes.
            </p>
          ) : (
            <div className="divide-y divide-[#EAE4D9] dark:divide-[#282033]">
              {activeStorylines.map((story) => (
                <button
                  key={story.id}
                  type="button"
                  onClick={() => onNavigate('storyline', story.id)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:opacity-85 transition-opacity cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#1D1924] dark:text-[#EDE8F0] truncate">
                      {story.title}
                    </p>
                    <p className="text-xs text-[#7B7188] dark:text-[#8E849C] truncate">
                      {story.kind} · {story.continuity === 'canon' ? 'Canon' : 'Non-Canon'}
                      {story.eraOrDate ? ` · ${story.eraOrDate}` : ''}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-[#8F6A28] dark:text-[#C6A15B] shrink-0">
                    {story.status}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Recent AI Conversations */}
        <div className="rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
              Recent AI Conversations
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('chats')}
              className="text-xs font-medium text-[#8F6A28] dark:text-[#C6A15B] hover:underline cursor-pointer whitespace-nowrap"
            >
              Open roleplay
            </button>
          </div>

          {recentChats.length === 0 ? (
            <p className="text-sm text-[#7B7188] dark:text-[#8E849C]">
              No roleplay sessions yet. Start an AI conversation with any character.
            </p>
          ) : (
            <div className="divide-y divide-[#EAE4D9] dark:divide-[#282033]">
              {recentChats.map((chat) => (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => onNavigate('chats', chat.id)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:opacity-85 transition-opacity cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#1D1924] dark:text-[#EDE8F0] truncate">
                      {chat.title}
                    </p>
                    <p className="text-xs text-[#7B7188] dark:text-[#8E849C] truncate">
                      {chat.continuity === 'canon' ? 'Canon' : 'Non-Canon'} ·{' '}
                      <span className="font-mono-tabular">{chat.messageCount}</span> turns
                      {chat.lastMessagePreview ? ` · ${chat.lastMessagePreview}` : ''}
                    </p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#C6A15B] shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
