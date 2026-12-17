import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Edit3,
  Trash2,
  Save,
  X,
  MessageSquarePlus,
  Clock,
  List,
} from 'lucide-react';
import type { Character, LoreEntry, Storyline, StorylineStatus, StoryWorld } from '../types/archive';
import { STORYLINE_KINDS } from '../lib/constants';
import { makeId } from '../lib/archiveDb';

interface StorylinePageProps {
  storylines: Storyline[];
  characters: Character[];
  lore: LoreEntry[];
  storyWorlds?: StoryWorld[];
  activeStoryId?: string;
  initialSelectedId?: string;
  initialCreate?: boolean;
  onSaveStoryline: (
    story: Omit<Storyline, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) => Promise<void>;
  onDeleteStoryline: (id: string) => Promise<void>;
  onLaunchRoleplayFromStoryline: (storyline: Storyline) => void;
}

function emptyStorylineDraft(): Omit<Storyline, 'ownerId' | 'createdAt' | 'updatedAt'> {
  return {
    id: makeId('story'),
    title: '',
    kind: 'Main Storyline',
    continuity: 'canon',
    parentStorylineId: '',
    chronologyOrder: 1,
    eraOrDate: '',
    summary: '',
    content: '',
    status: 'Active',
    tags: [],
    referencedCharacterIds: [],
    referencedLoreIds: [],
  };
}

export const StorylinePage: React.FC<StorylinePageProps> = ({
  storylines,
  characters,
  lore,
  storyWorlds = [],
  activeStoryId = 'all',
  initialSelectedId,
  initialCreate,
  onSaveStoryline,
  onDeleteStoryline,
  onLaunchRoleplayFromStoryline,
}) => {
  const [search, setSearch] = useState('');
  const [continuityFilter, setContinuityFilter] = useState<'all' | 'canon' | 'non-canon'>('all');
  const [kindFilter, setKindFilter] = useState('All');
  const [viewMode, setViewMode] = useState<'list' | 'timeline'>('list');
  const [selectedId, setSelectedId] = useState<string>(initialSelectedId || '');
  const [editing, setEditing] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [draft, setDraft] = useState(emptyStorylineDraft);
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (initialCreate) {
      startCreate();
      return;
    }
    if (initialSelectedId) {
      setSelectedId(initialSelectedId);
      setEditing(false);
    } else if (!selectedId && storylines.length > 0) {
      setSelectedId(storylines[0].id);
    }
  }, [initialSelectedId, initialCreate]);

  useEffect(() => {
    if (!selectedId && !editing && storylines.length > 0) {
      setSelectedId(storylines[0].id);
    }
  }, [storylines]);

  const filteredStorylines = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = storylines.filter((s) => {
      if (continuityFilter !== 'all' && s.continuity !== continuityFilter) return false;
      if (kindFilter !== 'All' && s.kind !== kindFilter) return false;
      if (!q) return true;
      return [s.title, s.kind, s.eraOrDate, s.summary, s.content, ...(s.tags || [])]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
    if (viewMode === 'timeline') {
      return [...list].sort((a, b) => (a.chronologyOrder || 0) - (b.chronologyOrder || 0));
    }
    return list;
  }, [storylines, search, continuityFilter, kindFilter, viewMode]);

  const activeStory = useMemo(
    () => storylines.find((s) => s.id === selectedId) || null,
    [storylines, selectedId],
  );

  function startCreate() {
    setDraft({
      ...emptyStorylineDraft(),
      chronologyOrder: storylines.length + 1,
      storyIds: activeStoryId && activeStoryId !== 'all' ? [activeStoryId] : [],
    });
    setTagsInput('');
    setIsNew(true);
    setEditing(true);
    setConfirmDelete(false);
    setErrorMsg('');
  }

  function startEdit(s: Storyline) {
    setDraft({
      ...s,
      referencedCharacterIds: s.referencedCharacterIds || [],
      referencedLoreIds: s.referencedLoreIds || [],
      storyIds: s.storyIds ? [...s.storyIds] : [],
    });
    setTagsInput((s.tags || []).join(', '));
    setIsNew(false);
    setEditing(true);
    setConfirmDelete(false);
    setErrorMsg('');
  }

  function toggleRef(field: 'referencedCharacterIds' | 'referencedLoreIds', id: string) {
    setDraft((prev) => {
      const curr = prev[field] || [];
      return {
        ...prev,
        [field]: curr.includes(id) ? curr.filter((x) => x !== id) : [...curr, id],
      };
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.title.trim()) {
      setErrorMsg('Storyline title is required.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const parsedTags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 25);
      await onSaveStoryline({ ...draft, tags: parsedTags }, isNew);
      setSelectedId(draft.id);
      setEditing(false);
      setIsNew(false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save storyline.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!activeStory) return;
    setSaving(true);
    try {
      await onDeleteStoryline(activeStory.id);
      setConfirmDelete(false);
      setEditing(false);
      setSelectedId('');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#1D1924] dark:text-[#F2ECE2]">
            Storyline &amp; Timelines
          </h1>
          <p className="text-sm text-[#544B61] dark:text-[#ABA1B8]">
            Manage main canon arcs, chapters, character arcs, timelines, and non-canon AUs.
          </p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold hover:bg-[#D5B26E] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>New Storyline</span>
        </button>
      </div>

      {/* Continuity Separation & View Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EAE4D9] dark:bg-[#17121E] border border-[#DDD6C9] dark:border-[#32283E]">
          {(['all', 'canon', 'non-canon'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setContinuityFilter(tab)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                continuityFilter === tab
                  ? 'bg-white dark:bg-[#2A2036] text-[#1D1924] dark:text-[#E8D5B5]'
                  : 'text-[#544B61] dark:text-[#ABA1B8] hover:text-[#1D1924] dark:hover:text-white'
              }`}
            >
              {tab === 'all'
                ? 'All Continuities'
                : tab === 'canon'
                  ? 'Canon Chronicles'
                  : 'Non-Canon & AUs'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EAE4D9] dark:bg-[#17121E] border border-[#DDD6C9] dark:border-[#32283E]">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              viewMode === 'list'
                ? 'bg-white dark:bg-[#2A2036] text-[#1D1924] dark:text-[#E8D5B5]'
                : 'text-[#544B61] dark:text-[#ABA1B8]'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>Arc Index</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('timeline')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              viewMode === 'timeline'
                ? 'bg-white dark:bg-[#2A2036] text-[#1D1924] dark:text-[#E8D5B5]'
                : 'text-[#544B61] dark:text-[#ABA1B8]'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Chronological</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Storyline Index */}
        <div className="lg:col-span-4 rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-4 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#7B7188] dark:text-[#8E849C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search storylines, eras, notes…"
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm focus:outline-none focus:border-[#C6A15B]"
            />
          </div>

          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
            aria-label="Filter by storyline type"
            className="w-full px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-xs font-medium focus:outline-none focus:border-[#C6A15B]"
          >
            <option value="All">All Types ({storylines.length})</option>
            {STORYLINE_KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>

          {filteredStorylines.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <p className="text-sm text-[#7B7188] dark:text-[#8E849C]">No storylines found.</p>
              <button
                type="button"
                onClick={startCreate}
                className="text-xs font-medium text-[#8F6A28] dark:text-[#C6A15B] hover:underline cursor-pointer"
              >
                Create your first storyline
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#EAE4D9] dark:divide-[#282033] max-h-[620px] overflow-y-auto pr-1">
              {filteredStorylines.map((story) => {
                const active = !editing && selectedId === story.id;
                return (
                  <button
                    key={story.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(story.id);
                      setEditing(false);
                      setConfirmDelete(false);
                    }}
                    className={`w-full py-3 px-2.5 text-left rounded-lg transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#4D2B63]/10 dark:bg-[#C6A15B]/12'
                        : 'hover:bg-[#FAF8F4] dark:hover:bg-[#1F1829]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-[#1D1924] dark:text-[#EDE8F0] truncate">
                        {viewMode === 'timeline' ? `#${story.chronologyOrder} · ` : ''}
                        {story.title}
                      </p>
                      <span className="text-[11px] font-medium text-[#8F6A28] dark:text-[#C6A15B] shrink-0">
                        {story.continuity === 'canon' ? 'Canon' : 'Non-Canon'}
                      </span>
                    </div>
                    <p className="text-xs text-[#7B7188] dark:text-[#8E849C] truncate">
                      {story.kind} · {story.status}
                      {story.eraOrDate ? ` · ${story.eraOrDate}` : ''}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Detail / Editor */}
        <div className="lg:col-span-8 rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-6 md:p-8">
          {editing ? (
            <form onSubmit={handleSave} className="space-y-6">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#EAE4D9] dark:border-[#2C2338]">
                <h2 className="font-display text-2xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
                  {isNew ? 'Create Storyline' : `Edit ${draft.title || 'Storyline'}`}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="p-2 rounded-lg text-[#7B7188] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-lg border border-red-500/40 bg-red-950/20 text-xs text-red-400">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    Structure Type
                  </label>
                  <select
                    value={draft.kind}
                    onChange={(e) => {
                      const nextKind = e.target.value as Storyline['kind'];
                      const autoNonCanon =
                        nextKind === 'Alternative Universe' || nextKind === 'Non-Canon Scenario';
                      setDraft({
                        ...draft,
                        kind: nextKind,
                        continuity: autoNonCanon ? 'non-canon' : draft.continuity,
                      });
                    }}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  >
                    {STORYLINE_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    Continuity (Canon vs Non-Canon)
                  </label>
                  <select
                    value={draft.continuity}
                    onChange={(e) =>
                      setDraft({ ...draft, continuity: e.target.value as 'canon' | 'non-canon' })
                    }
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  >
                    <option value="canon">Canon (Official Universe History)</option>
                    <option value="non-canon">Non-Canon (AU / What-If Scenario)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    Parent Arc / Main Storyline
                  </label>
                  <select
                    value={draft.parentStorylineId}
                    onChange={(e) => setDraft({ ...draft, parentStorylineId: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  >
                    <option value="">None (Top-Level)</option>
                    {storylines
                      .filter((s) => s.id !== draft.id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    Status
                  </label>
                  <select
                    value={draft.status}
                    onChange={(e) =>
                      setDraft({ ...draft, status: e.target.value as StorylineStatus })
                    }
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  >
                    {(['Active', 'Draft', 'Completed', 'Archived'] as const).map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    Timeline Order (Integer)
                  </label>
                  <input
                    type="number"
                    value={draft.chronologyOrder}
                    onChange={(e) =>
                      setDraft({ ...draft, chronologyOrder: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    In-Universe Era / Date
                  </label>
                  <input
                    type="text"
                    value={draft.eraOrDate}
                    onChange={(e) => setDraft({ ...draft, eraOrDate: e.target.value })}
                    placeholder="412th Year of the Brass Calendar"
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    Synopsis / Summary
                  </label>
                  <textarea
                    rows={3}
                    value={draft.summary}
                    onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    Full Narrative Events &amp; Plot Notes
                  </label>
                  <textarea
                    rows={7}
                    value={draft.content}
                    onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm leading-relaxed"
                  />
                </div>
              </div>

              {/* Character & Lore References */}
              <div className="pt-4 border-t border-[#EAE4D9] dark:border-[#2C2338] grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                    Referenced Characters
                  </p>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {characters.map((c) => (
                      <label key={c.id} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.referencedCharacterIds.includes(c.id)}
                          onChange={() => toggleRef('referencedCharacterIds', c.id)}
                          className="accent-[#C6A15B]"
                        />
                        <span className="truncate">{c.fullName}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                    Referenced Lore Entries
                  </p>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {lore.map((l) => (
                      <label key={l.id} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.referencedLoreIds.includes(l.id)}
                          onChange={() => toggleRef('referencedLoreIds', l.id)}
                          className="accent-[#C6A15B]"
                        />
                        <span className="truncate">{l.title}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              {storyWorlds.length > 0 && (
                <div className="pt-4 border-t border-[#EAE4D9] dark:border-[#2C2338] space-y-2">
                  <p className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                    Stories / Universes
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {storyWorlds.map((st) => {
                      const checked = (draft.storyIds || []).includes(st.id);
                      return (
                        <label key={st.id} className="flex items-center gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setDraft((prev) => ({
                                ...prev,
                                storyIds: checked
                                  ? (prev.storyIds || []).filter((x) => x !== st.id)
                                  : [...(prev.storyIds || []), st.id],
                              }))
                            }
                            className="accent-[#C6A15B]"
                          />
                          <span>{st.title}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#EAE4D9] dark:border-[#2C2338]">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold hover:bg-[#D5B26E] transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Saving…' : 'Save Storyline'}</span>
                </button>
              </div>
            </form>
          ) : activeStory ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#EAE4D9] dark:border-[#2C2338]">
                <div className="space-y-1">
                  <p className="text-xs text-[#8F6A28] dark:text-[#C6A15B]">
                    {activeStory.kind} ·{' '}
                    {activeStory.continuity === 'canon'
                      ? 'Official Canon'
                      : 'Non-Canon / Alternative Universe'}{' '}
                    · {activeStory.status}
                    {activeStory.eraOrDate ? ` · ${activeStory.eraOrDate}` : ''}
                  </p>
                  <h2 className="font-display text-3xl font-semibold text-[#1D1924] dark:text-[#F2ECE2]">
                    {activeStory.title}
                  </h2>
                  {activeStory.parentStorylineId && (
                    <p className="text-xs text-[#7B7188] dark:text-[#8E849C]">
                      Part of:{' '}
                      {storylines.find((s) => s.id === activeStory.parentStorylineId)?.title ||
                        'Parent Arc'}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onLaunchRoleplayFromStoryline(activeStory)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-xs font-semibold hover:bg-[#D5B26E] cursor-pointer whitespace-nowrap"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                    <span>Roleplay Scene</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => startEdit(activeStory)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-xs font-medium hover:border-[#C6A15B] cursor-pointer whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete((v) => !v)}
                    aria-label="Delete storyline"
                    className="p-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-[#7B7188] hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {confirmDelete && (
                <div className="p-3.5 rounded-lg border border-red-500/40 bg-red-950/15 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-red-400">
                    Delete &ldquo;{activeStory.title}&rdquo;?
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-3 py-1 rounded text-xs border border-[#3E324D] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleDelete}
                      className="px-3 py-1 rounded text-xs bg-red-600 text-white font-medium cursor-pointer"
                    >
                      Confirm Delete
                    </button>
                  </div>
                </div>
              )}

              {activeStory.summary && (
                <div className="p-4 rounded-xl bg-[#FAF8F4] dark:bg-[#120E18] border border-[#EAE4D9] dark:border-[#2C2338]">
                  <p className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B] mb-1">
                    Synopsis
                  </p>
                  <p className="text-sm text-[#2D2736] dark:text-[#DDD5E6] leading-relaxed">
                    {activeStory.summary}
                  </p>
                </div>
              )}

              <div className="max-w-prose">
                <p className="text-[15px] text-[#2D2736] dark:text-[#DDD5E6] leading-relaxed whitespace-pre-wrap">
                  {activeStory.content || 'No narrative events or plot notes recorded yet.'}
                </p>
              </div>

              {((activeStory.referencedCharacterIds?.length || 0) > 0 ||
                (activeStory.referencedLoreIds?.length || 0) > 0) && (
                <div className="pt-5 border-t border-[#EAE4D9] dark:border-[#2C2338] space-y-2">
                  <h3 className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                    Referenced Characters &amp; Lore
                  </h3>
                  <div className="flex flex-wrap gap-2 text-xs">
                    {activeStory.referencedCharacterIds?.map((cid) => {
                      const c = characters.find((x) => x.id === cid);
                      return c ? (
                        <span
                          key={cid}
                          className="px-2.5 py-1 rounded-md border border-[#DDD6C9] dark:border-[#32283E]"
                        >
                          {c.fullName}
                        </span>
                      ) : null;
                    })}
                    {activeStory.referencedLoreIds?.map((lid) => {
                      const l = lore.find((x) => x.id === lid);
                      return l ? (
                        <span
                          key={lid}
                          className="px-2.5 py-1 rounded-md border border-[#C6A15B]/40 text-[#8F6A28] dark:text-[#E8D5B5]"
                        >
                          {l.title}
                        </span>
                      ) : null;
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="py-16 text-center space-y-3">
              <h2 className="font-display text-2xl text-[#1D1924] dark:text-[#E8D5B5]">
                Storylines &amp; Chronologies
              </h2>
              <p className="text-sm text-[#7B7188] dark:text-[#8E849C] max-w-md mx-auto">
                Organize main canon arcs, chapters, and non-canon alternative scenarios. Canon
                changes flow automatically into future AI chats without ever being overwritten by
                roleplay.
              </p>
              <button
                type="button"
                onClick={startCreate}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create Storyline</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
