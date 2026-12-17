import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Edit3,
  Trash2,
  Upload,
  Save,
  X,
  FolderPlus,
} from 'lucide-react';
import type { Character, LoreEntry, StoryWorld } from '../types/archive';
import { DEFAULT_LORE_CATEGORIES } from '../lib/constants';
import { compressImageFileToDataUrl, sanitizeImageSrc } from '../lib/imageUtils';
import { makeId } from '../lib/archiveDb';

interface LorePageProps {
  lore: LoreEntry[];
  characters: Character[];
  customCategories: string[];
  storyWorlds?: StoryWorld[];
  activeStoryId?: string;
  initialSelectedId?: string;
  initialCreate?: boolean;
  onSaveLore: (
    entry: Omit<LoreEntry, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) => Promise<void>;
  onDeleteLore: (id: string) => Promise<void>;
  onAddCustomCategory: (catName: string) => Promise<void>;
}

function emptyLoreDraft(): Omit<LoreEntry, 'ownerId' | 'createdAt' | 'updatedAt'> {
  return {
    id: makeId('lore'),
    title: '',
    category: 'World history',
    description: '',
    imageUrl: '',
    tags: [],
    relatedCharacterIds: [],
    relatedLocationIds: [],
    relatedLoreIds: [],
    additionalNotes: '',
    isCanon: true,
  };
}

export const LorePage: React.FC<LorePageProps> = ({
  lore,
  characters,
  customCategories,
  storyWorlds = [],
  activeStoryId = 'all',
  initialSelectedId,
  initialCreate,
  onSaveLore,
  onDeleteLore,
  onAddCustomCategory,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [canonFilter, setCanonFilter] = useState<'all' | 'canon' | 'non-canon'>('all');
  const [selectedId, setSelectedId] = useState<string>(initialSelectedId || '');
  const [editing, setEditing] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [draft, setDraft] = useState(emptyLoreDraft);
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showCatInput, setShowCatInput] = useState(false);
  const [newCatInput, setNewCatInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const allCategories = useMemo(() => {
    const merged = new Set([...DEFAULT_LORE_CATEGORIES, ...customCategories]);
    lore.forEach((l) => {
      if (l.category) merged.add(l.category);
    });
    return Array.from(merged);
  }, [customCategories, lore]);

  useEffect(() => {
    if (initialCreate) {
      startCreate();
      return;
    }
    if (initialSelectedId) {
      setSelectedId(initialSelectedId);
      setEditing(false);
    } else if (!selectedId && lore.length > 0) {
      setSelectedId(lore[0].id);
    }
  }, [initialSelectedId, initialCreate]);

  useEffect(() => {
    if (!selectedId && !editing && lore.length > 0) {
      setSelectedId(lore[0].id);
    }
  }, [lore]);

  const filteredLore = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lore.filter((l) => {
      if (categoryFilter !== 'All' && l.category !== categoryFilter) return false;
      if (canonFilter === 'canon' && !l.isCanon) return false;
      if (canonFilter === 'non-canon' && l.isCanon) return false;
      if (!q) return true;
      return [l.title, l.category, l.description, l.additionalNotes, ...(l.tags || [])]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [lore, search, categoryFilter, canonFilter]);

  const activeEntry = useMemo(
    () => lore.find((l) => l.id === selectedId) || null,
    [lore, selectedId],
  );

  const locationEntries = useMemo(
    () => lore.filter((l) => l.category === 'Locations' || l.category === 'Kingdoms and territories'),
    [lore],
  );

  function startCreate() {
    const fresh = emptyLoreDraft();
    fresh.storyIds = activeStoryId && activeStoryId !== 'all' ? [activeStoryId] : [];
    setDraft(fresh);
    setTagsInput('');
    setIsNew(true);
    setEditing(true);
    setConfirmDelete(false);
    setErrorMsg('');
  }

  function startEdit(entry: LoreEntry) {
    setDraft({
      ...entry,
      relatedCharacterIds: entry.relatedCharacterIds || [],
      relatedLocationIds: entry.relatedLocationIds || [],
      relatedLoreIds: entry.relatedLoreIds || [],
      storyIds: entry.storyIds ? [...entry.storyIds] : [],
    });
    setTagsInput((entry.tags || []).join(', '));
    setIsNew(false);
    setEditing(true);
    setConfirmDelete(false);
    setErrorMsg('');
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setDraft((prev) => ({ ...prev, imageUrl: dataUrl }));
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process image.');
    }
  }

  function toggleRelation(
    field: 'relatedCharacterIds' | 'relatedLocationIds' | 'relatedLoreIds',
    id: string,
  ) {
    setDraft((prev) => {
      const existing = prev[field] || [];
      const next = existing.includes(id)
        ? existing.filter((x) => x !== id)
        : [...existing, id];
      return { ...prev, [field]: next };
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.title.trim()) {
      setErrorMsg('Lore title is required.');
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
      await onSaveLore({ ...draft, tags: parsedTags }, isNew);
      setSelectedId(draft.id);
      setEditing(false);
      setIsNew(false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save lore entry.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!activeEntry) return;
    setSaving(true);
    try {
      await onDeleteLore(activeEntry.id);
      setConfirmDelete(false);
      setEditing(false);
      setSelectedId('');
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateCategory() {
    const trimmed = newCatInput.trim();
    if (!trimmed) return;
    await onAddCustomCategory(trimmed);
    setDraft((prev) => ({ ...prev, category: trimmed }));
    setNewCatInput('');
    setShowCatInput(false);
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#1D1924] dark:text-[#F2ECE2]">
            Lore Archive
          </h1>
          <p className="text-sm text-[#544B61] dark:text-[#ABA1B8]">
            World history, magic systems, kingdoms, factions, laws, and cross-referenced records.
          </p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold hover:bg-[#D5B26E] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>New Lore Entry</span>
        </button>
      </div>

      {/* Canon Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EAE4D9] dark:bg-[#17121E] border border-[#DDD6C9] dark:border-[#32283E]">
          {(['all', 'canon', 'non-canon'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setCanonFilter(tab)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                canonFilter === tab
                  ? 'bg-white dark:bg-[#2A2036] text-[#1D1924] dark:text-[#E8D5B5]'
                  : 'text-[#544B61] dark:text-[#ABA1B8] hover:text-[#1D1924] dark:hover:text-white'
              }`}
            >
              {tab === 'all' ? 'All Entries' : tab === 'canon' ? 'Canon Only' : 'Non-Canon'}
            </button>
          ))}
        </div>

        <span className="font-mono-tabular text-xs text-[#7B7188] dark:text-[#8E849C]">
          {filteredLore.length} entries shown
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Directory */}
        <div className="lg:col-span-4 rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-4 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#7B7188] dark:text-[#8E849C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search lore titles, tags, keywords…"
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm focus:outline-none focus:border-[#C6A15B]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by lore category"
            className="w-full px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-xs font-medium focus:outline-none focus:border-[#C6A15B]"
          >
            <option value="All">All Categories ({lore.length})</option>
            {allCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          {filteredLore.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <p className="text-sm text-[#7B7188] dark:text-[#8E849C]">No lore entries found.</p>
              <button
                type="button"
                onClick={startCreate}
                className="text-xs font-medium text-[#8F6A28] dark:text-[#C6A15B] hover:underline cursor-pointer"
              >
                Author first lore entry
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#EAE4D9] dark:divide-[#282033] max-h-[620px] overflow-y-auto pr-1">
              {filteredLore.map((entry) => {
                const active = !editing && selectedId === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(entry.id);
                      setEditing(false);
                      setConfirmDelete(false);
                    }}
                    className={`w-full py-3 px-2.5 text-left rounded-lg transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#4D2B63]/10 dark:bg-[#C6A15B]/12'
                        : 'hover:bg-[#FAF8F4] dark:hover:bg-[#1F1829]'
                    }`}
                  >
                    <p className="text-sm font-medium text-[#1D1924] dark:text-[#EDE8F0] truncate">
                      {entry.title}
                    </p>
                    <p className="text-xs text-[#7B7188] dark:text-[#8E849C] truncate">
                      {entry.category} · {entry.isCanon ? 'Canon' : 'Non-Canon'}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Reader / Editor */}
        <div className="lg:col-span-8 rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-6 md:p-8">
          {editing ? (
            <form onSubmit={handleSave} className="space-y-6">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#EAE4D9] dark:border-[#2C2338]">
                <h2 className="font-display text-2xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
                  {isNew ? 'Create Lore Entry' : `Edit ${draft.title || 'Lore Entry'}`}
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
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[#544B61] dark:text-[#ABA1B8]">
                      Category
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowCatInput((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#8F6A28] dark:text-[#C6A15B] hover:underline cursor-pointer"
                    >
                      <FolderPlus className="w-3 h-3" />
                      <span>Custom Category</span>
                    </button>
                  </div>
                  <select
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  >
                    {allCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  {showCatInput && (
                    <div className="flex gap-2 mt-2">
                      <input
                        type="text"
                        value={newCatInput}
                        onChange={(e) => setNewCatInput(e.target.value)}
                        placeholder="Category name…"
                        className="flex-1 px-2.5 py-1.5 rounded border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleCreateCategory}
                        className="px-3 py-1.5 rounded bg-[#C6A15B] text-[#140F1A] text-xs font-semibold cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    Continuity Status
                  </label>
                  <select
                    value={draft.isCanon ? 'canon' : 'non-canon'}
                    onChange={(e) => setDraft({ ...draft, isCanon: e.target.value === 'canon' })}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  >
                    <option value="canon">Official Canon</option>
                    <option value="non-canon">Non-Canon / Apocrypha</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="Citadel, Blood Magic, Northern Reach"
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  />
                </div>

                <div className="md:col-span-2 space-y-2">
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8]">
                    Illustration / Map Image
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-xs font-medium hover:border-[#C6A15B] cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-[#C6A15B]" />
                      <span>Upload Image</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleImageUpload}
                        className="hidden"
                      />
                    </label>
                    <input
                      type="text"
                      value={draft.imageUrl}
                      onChange={(e) => setDraft({ ...draft, imageUrl: e.target.value })}
                      placeholder="Or paste HTTPS image URL…"
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-xs"
                    />
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    Description &amp; Worldbuilding Details
                  </label>
                  <textarea
                    rows={7}
                    value={draft.description}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm leading-relaxed"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                    Additional Notes
                  </label>
                  <textarea
                    rows={3}
                    value={draft.additionalNotes}
                    onChange={(e) => setDraft({ ...draft, additionalNotes: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  />
                </div>
              </div>

              {/* Cross-References */}
              <div className="pt-4 border-t border-[#EAE4D9] dark:border-[#2C2338] grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                    Related Characters
                  </p>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {characters.map((c) => (
                      <label
                        key={c.id}
                        className="flex items-center gap-2 text-xs text-[#2D2736] dark:text-[#D9D1E3] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={draft.relatedCharacterIds.includes(c.id)}
                          onChange={() => toggleRelation('relatedCharacterIds', c.id)}
                          className="accent-[#C6A15B]"
                        />
                        <span className="truncate">{c.fullName}</span>
                      </label>
                    ))}
                    {characters.length === 0 && (
                      <p className="text-xs text-[#7B7188]">No characters created yet.</p>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                    Related Locations &amp; Lore
                  </p>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {lore
                      .filter((l) => l.id !== draft.id)
                      .map((l) => {
                        const isLoc = locationEntries.some((loc) => loc.id === l.id);
                        const checked = isLoc
                          ? draft.relatedLocationIds.includes(l.id)
                          : draft.relatedLoreIds.includes(l.id);
                        return (
                          <label
                            key={l.id}
                            className="flex items-center gap-2 text-xs text-[#2D2736] dark:text-[#D9D1E3] cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                toggleRelation(
                                  isLoc ? 'relatedLocationIds' : 'relatedLoreIds',
                                  l.id,
                                )
                              }
                              className="accent-[#C6A15B]"
                            />
                            <span className="truncate">
                              {l.title} ({l.category})
                            </span>
                          </label>
                        );
                      })}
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
                  <span>{saving ? 'Saving…' : 'Save Lore'}</span>
                </button>
              </div>
            </form>
          ) : activeEntry ? (
            <div className="space-y-6">
              {sanitizeImageSrc(activeEntry.imageUrl) && (
                <div className="h-56 md:h-64 rounded-xl overflow-hidden border border-[#DDD6C9] dark:border-[#32283E] bg-[#1B1524]">
                  <img
                    src={sanitizeImageSrc(activeEntry.imageUrl)}
                    alt={activeEntry.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#EAE4D9] dark:border-[#2C2338]">
                <div className="space-y-1">
                  <p className="text-xs text-[#8F6A28] dark:text-[#C6A15B]">
                    {activeEntry.category} ·{' '}
                    {activeEntry.isCanon ? 'Official Canon' : 'Non-Canon'}
                  </p>
                  <h2 className="font-display text-3xl font-semibold text-[#1D1924] dark:text-[#F2ECE2]">
                    {activeEntry.title}
                  </h2>
                  {activeEntry.tags && activeEntry.tags.length > 0 && (
                    <p className="text-xs text-[#7B7188] dark:text-[#8E849C]">
                      Tags: {activeEntry.tags.join(' · ')}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(activeEntry)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-xs font-medium hover:border-[#C6A15B] cursor-pointer whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete((v) => !v)}
                    aria-label="Delete lore entry"
                    className="p-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-[#7B7188] hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {confirmDelete && (
                <div className="p-3.5 rounded-lg border border-red-500/40 bg-red-950/15 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-red-400">
                    Permanently delete &ldquo;{activeEntry.title}&rdquo;?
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

              <div className="max-w-prose space-y-5">
                <p className="text-[15px] text-[#2D2736] dark:text-[#DDD5E6] leading-relaxed whitespace-pre-wrap">
                  {activeEntry.description || 'No description added yet.'}
                </p>

                {activeEntry.additionalNotes && (
                  <div className="pt-4 border-t border-[#EAE4D9] dark:border-[#2C2338] space-y-1.5">
                    <h3 className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                      Archivist Notes
                    </h3>
                    <p className="text-sm text-[#544B61] dark:text-[#ABA1B8] leading-relaxed whitespace-pre-wrap">
                      {activeEntry.additionalNotes}
                    </p>
                  </div>
                )}
              </div>

              {/* Cross-References */}
              {((activeEntry.relatedCharacterIds?.length || 0) > 0 ||
                (activeEntry.relatedLocationIds?.length || 0) > 0 ||
                (activeEntry.relatedLoreIds?.length || 0) > 0) && (
                <div className="pt-5 border-t border-[#EAE4D9] dark:border-[#2C2338] space-y-3">
                  <h3 className="text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                    Cross-References
                  </h3>
                  <div className="flex flex-wrap gap-2 text-xs">
                    {activeEntry.relatedCharacterIds?.map((cid) => {
                      const c = characters.find((x) => x.id === cid);
                      return c ? (
                        <span
                          key={cid}
                          className="px-2.5 py-1 rounded-md border border-[#DDD6C9] dark:border-[#32283E] text-[#2D2736] dark:text-[#DDD5E6]"
                        >
                          Character: {c.fullName}
                        </span>
                      ) : null;
                    })}
                    {[...(activeEntry.relatedLocationIds || []), ...(activeEntry.relatedLoreIds || [])].map(
                      (lid) => {
                        const rel = lore.find((x) => x.id === lid);
                        return rel ? (
                          <button
                            key={lid}
                            type="button"
                            onClick={() => setSelectedId(rel.id)}
                            className="px-2.5 py-1 rounded-md border border-[#C6A15B]/40 text-[#8F6A28] dark:text-[#E8D5B5] hover:bg-[#C6A15B]/10 cursor-pointer"
                          >
                            {rel.category}: {rel.title}
                          </button>
                        ) : null;
                      },
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="py-16 text-center space-y-3">
              <h2 className="font-display text-2xl text-[#1D1924] dark:text-[#E8D5B5]">
                Worldbuilding Archive
              </h2>
              <p className="text-sm text-[#7B7188] dark:text-[#8E849C] max-w-md mx-auto">
                Catalog kingdoms, magic systems, factions, laws, and locations so the AI roleplay
                engine retrieves them automatically.
              </p>
              <button
                type="button"
                onClick={startCreate}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create Lore Entry</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
