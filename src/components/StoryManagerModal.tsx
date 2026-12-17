import React, { useEffect, useState } from 'react';
import { X, Plus, Trash2, Save, Layers, Check } from 'lucide-react';
import type {
  Character,
  Conversation,
  LoreEntry,
  Storyline,
  StoryMap,
  StoryWorld,
} from '../types/archive';
import { makeId } from '../lib/archiveDb';

interface StoryManagerModalProps {
  open: boolean;
  onClose: () => void;
  storyWorlds: StoryWorld[];
  activeStoryId: string;
  onSelectStory: (storyId: string) => void;
  characters: Character[];
  lore: LoreEntry[];
  storylines: Storyline[];
  conversations: Conversation[];
  storyMaps: StoryMap[];
  onSaveStoryWorld: (
    story: Omit<StoryWorld, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) => Promise<void>;
  onDeleteStoryWorld: (id: string) => Promise<void>;
  onSyncStoryMembership: (
    storyId: string,
    selection: {
      characterIds: string[];
      loreIds: string[];
      storylineIds: string[];
      conversationIds: string[];
      storyMapIds: string[];
    },
  ) => Promise<void>;
}

const GENRE_SUGGESTIONS = [
  'Victorian Mystery',
  'Modern Romcom',
  'High Fantasy',
  'Gothic Horror',
  'Sci-Fi / Cyberpunk',
  'Historical Drama',
  'Slice of Life',
];

export const StoryManagerModal: React.FC<StoryManagerModalProps> = ({
  open,
  onClose,
  storyWorlds,
  activeStoryId,
  onSelectStory,
  characters,
  lore,
  storylines,
  conversations,
  storyMaps,
  onSaveStoryWorld,
  onDeleteStoryWorld,
  onSyncStoryMembership,
}) => {
  const [mode, setMode] = useState<'create' | 'edit'>('create');
  const [editingId, setEditingId] = useState('');
  const [title, setTitle] = useState('');
  const [genre, setGenre] = useState('');
  const [description, setDescription] = useState('');

  const [charIds, setCharIds] = useState<string[]>([]);
  const [loreIds, setLoreIds] = useState<string[]>([]);
  const [storylineIds, setStorylineIds] = useState<string[]>([]);
  const [convIds, setConvIds] = useState<string[]>([]);
  const [mapIds, setMapIds] = useState<string[]>([]);

  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    setConfirmDeleteId('');
    if (activeStoryId !== 'all') {
      const existing = storyWorlds.find((s) => s.id === activeStoryId);
      if (existing) {
        loadStoryIntoEditor(existing);
        return;
      }
    }
    startNewStoryDraft();
  }, [open, activeStoryId]);

  function startNewStoryDraft() {
    setMode('create');
    setEditingId(makeId('world'));
    setTitle('');
    setGenre('');
    setDescription('');
    setCharIds([]);
    setLoreIds([]);
    setStorylineIds([]);
    setConvIds([]);
    setMapIds([]);
    setConfirmDeleteId('');
    setErrorMsg('');
  }

  function loadStoryIntoEditor(story: StoryWorld) {
    setMode('edit');
    setEditingId(story.id);
    setTitle(story.title);
    setGenre(story.genre || '');
    setDescription(story.description || '');
    setCharIds(characters.filter((c) => c.storyIds?.includes(story.id)).map((c) => c.id));
    setLoreIds(lore.filter((l) => l.storyIds?.includes(story.id)).map((l) => l.id));
    setStorylineIds(storylines.filter((s) => s.storyIds?.includes(story.id)).map((s) => s.id));
    setConvIds(conversations.filter((c) => c.storyId === story.id).map((c) => c.id));
    setMapIds(storyMaps.filter((m) => m.storyId === story.id).map((m) => m.id));
    setConfirmDeleteId('');
    setErrorMsg('');
  }

  function toggleId(list: string[], id: string, setter: (next: string[]) => void) {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('Please enter a story title.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const storyId = editingId || makeId('world');
      await onSaveStoryWorld(
        {
          id: storyId,
          title: title.trim(),
          genre: genre.trim(),
          description: description.trim(),
        },
        mode === 'create',
      );
      await onSyncStoryMembership(storyId, {
        characterIds: charIds,
        loreIds,
        storylineIds,
        conversationIds: convIds,
        storyMapIds: mapIds,
      });
      onSelectStory(storyId);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save story workspace.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setSaving(true);
    setErrorMsg('');
    try {
      await onSyncStoryMembership(id, {
        characterIds: [],
        loreIds: [],
        storylineIds: [],
        conversationIds: [],
        storyMapIds: [],
      });
      await onDeleteStoryWorld(id);
      if (activeStoryId === id) {
        onSelectStory('all');
      }
      startNewStoryDraft();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete story.');
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="max-w-3xl w-full max-h-[90vh] overflow-y-auto rounded-2xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 pb-3 border-b border-[#EAE4D9] dark:border-[#2C2338]">
          <div className="flex items-center gap-2.5">
            <Layers className="w-5 h-5 text-[#C6A15B]" />
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
                Story &amp; Universe Workspaces
              </h2>
              <p className="text-xs text-[#7B7188] dark:text-[#8E849C]">
                Organize characters, lore, storylines, maps, and chats into separate stories.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Story Manager"
            className="p-1.5 rounded-lg text-[#7B7188] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Existing Stories Selector */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
              Your Stories ({storyWorlds.length})
            </span>
            <button
              type="button"
              onClick={startNewStoryDraft}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#C6A15B]/50 text-xs font-medium text-[#8F6A28] dark:text-[#E8D5B5] hover:bg-[#C6A15B]/10 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Story</span>
            </button>
          </div>

          {storyWorlds.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {storyWorlds.map((st) => {
                const isEditingThis = mode === 'edit' && editingId === st.id;
                const isActive = activeStoryId === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => loadStoryIntoEditor(st)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                      isEditingThis
                        ? 'border-[#C6A15B] bg-[#C6A15B]/15 text-[#8F6A28] dark:text-[#E8D5B5] font-semibold'
                        : 'border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-[#2D2736] dark:text-[#C4BBD0] hover:border-[#C6A15B]/60'
                    }`}
                  >
                    {isActive && <Check className="w-3 h-3 text-[#C6A15B]" />}
                    <span>{st.title}</span>
                    {st.genre && (
                      <span className="text-[10px] text-[#7B7188] dark:text-[#8E849C]">
                        · {st.genre}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="p-3 rounded-lg border border-red-500/40 bg-red-950/20 text-xs text-red-400">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 pt-2 border-t border-[#EAE4D9] dark:border-[#2C2338]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#1D1924] dark:text-[#F2ECE2]">
              {mode === 'create' ? 'Create New Story' : `Edit "${title}"`}
            </h3>
            {mode === 'edit' && editingId && (
              <div className="flex items-center gap-2">
                {activeStoryId !== editingId && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectStory(editingId);
                      onClose();
                    }}
                    className="px-2.5 py-1 rounded border border-[#C6A15B]/50 text-xs text-[#8F6A28] dark:text-[#E8D5B5] cursor-pointer"
                  >
                    Switch Into Story
                  </button>
                )}
                {confirmDeleteId === editingId ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleDelete(editingId)}
                    className="px-2.5 py-1 rounded bg-red-600 text-white text-xs font-medium cursor-pointer"
                  >
                    Confirm Delete
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(editingId)}
                    className="p-1.5 rounded border border-[#DDD6C9] dark:border-[#32283E] text-[#7B7188] hover:text-red-500 cursor-pointer"
                    title="Delete Story Workspace"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                Story Name *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Victorian RP or Modern Romcom"
                className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                Genre / Setting
              </label>
              <input
                type="text"
                list="story-genre-presets"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                placeholder="Victorian Mystery, Modern Romcom…"
                className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
              />
              <datalist id="story-genre-presets">
                {GENRE_SUGGESTIONS.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                Story Premise (Optional)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short summary of this story's setting or mood…"
                className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
              />
            </div>
          </div>

          {/* Membership Assignment */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="p-3 rounded-xl border border-[#EAE4D9] dark:border-[#2C2338] bg-[#FAF8F4]/70 dark:bg-[#120E18] space-y-2">
              <p className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                Characters ({charIds.length})
              </p>
              <div className="max-h-32 overflow-y-auto space-y-1.5 pr-1">
                {characters.length === 0 ? (
                  <p className="text-[11px] text-[#7B7188]">No characters created yet.</p>
                ) : (
                  characters.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={charIds.includes(c.id)}
                        onChange={() => toggleId(charIds, c.id, setCharIds)}
                        className="accent-[#C6A15B]"
                      />
                      <span className="truncate">{c.fullName}</span>
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="p-3 rounded-xl border border-[#EAE4D9] dark:border-[#2C2338] bg-[#FAF8F4]/70 dark:bg-[#120E18] space-y-2">
              <p className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                Lore Entries ({loreIds.length})
              </p>
              <div className="max-h-32 overflow-y-auto space-y-1.5 pr-1">
                {lore.length === 0 ? (
                  <p className="text-[11px] text-[#7B7188]">No lore entries created yet.</p>
                ) : (
                  lore.map((l) => (
                    <label key={l.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={loreIds.includes(l.id)}
                        onChange={() => toggleId(loreIds, l.id, setLoreIds)}
                        className="accent-[#C6A15B]"
                      />
                      <span className="truncate">
                        {l.title} ({l.category})
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="p-3 rounded-xl border border-[#EAE4D9] dark:border-[#2C2338] bg-[#FAF8F4]/70 dark:bg-[#120E18] space-y-2">
              <p className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                Storylines &amp; Scenes ({storylineIds.length})
              </p>
              <div className="max-h-28 overflow-y-auto space-y-1.5 pr-1">
                {storylines.length === 0 ? (
                  <p className="text-[11px] text-[#7B7188]">No storylines created yet.</p>
                ) : (
                  storylines.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={storylineIds.includes(s.id)}
                        onChange={() => toggleId(storylineIds, s.id, setStorylineIds)}
                        className="accent-[#C6A15B]"
                      />
                      <span className="truncate">{s.title}</span>
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="p-3 rounded-xl border border-[#EAE4D9] dark:border-[#2C2338] bg-[#FAF8F4]/70 dark:bg-[#120E18] space-y-2">
              <p className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                Chats &amp; Story Maps ({convIds.length + mapIds.length})
              </p>
              <div className="max-h-28 overflow-y-auto space-y-1.5 pr-1">
                {conversations.length === 0 && storyMaps.length === 0 ? (
                  <p className="text-[11px] text-[#7B7188]">No chats or maps yet.</p>
                ) : (
                  <>
                    {conversations.map((c) => (
                      <label key={c.id} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={convIds.includes(c.id)}
                          onChange={() => toggleId(convIds, c.id, setConvIds)}
                          className="accent-[#C6A15B]"
                        />
                        <span className="truncate">Chat: {c.title}</span>
                      </label>
                    ))}
                    {storyMaps.map((m) => (
                      <label key={m.id} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={mapIds.includes(m.id)}
                          onChange={() => toggleId(mapIds, m.id, setMapIds)}
                          className="accent-[#C6A15B]"
                        />
                        <span className="truncate">Map: {m.title}</span>
                      </label>
                    ))}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-xs font-semibold hover:bg-[#D5B26E] disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving…' : 'Save & Switch to Story'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
