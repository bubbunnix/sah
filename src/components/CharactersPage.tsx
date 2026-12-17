import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Edit3,
  Trash2,
  Upload,
  Save,
  X,
  MessageSquarePlus,
  FolderPlus,
} from 'lucide-react';
import type { Character, CustomField, LoreEntry, Storyline, StoryWorld } from '../types/archive';
import { DEFAULT_CHARACTER_GROUPS } from '../lib/constants';
import { compressImageFileToDataUrl, sanitizeImageSrc } from '../lib/imageUtils';
import { makeId } from '../lib/archiveDb';

interface CharactersPageProps {
  characters: Character[];
  lore: LoreEntry[];
  storylines: Storyline[];
  customGroups: string[];
  storyWorlds?: StoryWorld[];
  activeStoryId?: string;
  initialSelectedId?: string;
  initialCreate?: boolean;
  onSaveCharacter: (
    char: Omit<Character, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) => Promise<void>;
  onDeleteCharacter: (id: string) => Promise<void>;
  onAddCustomGroup: (groupName: string) => Promise<void>;
  onStartChatWithCharacter: (characterId: string) => void;
}

function emptyCharacterDraft(): Omit<Character, 'ownerId' | 'createdAt' | 'updatedAt'> {
  return {
    id: makeId('char'),
    fullName: '',
    nicknames: '',
    age: '',
    gender: '',
    classification: 'Protagonist',
    tags: [],
    imageUrl: '',
    appearance: '',
    personality: '',
    behaviour: '',
    speechPatterns: '',
    backstory: '',
    abilitiesAndPowers: '',
    strengthsAndWeaknesses: '',
    relationships: '',
    likesAndDislikes: '',
    importantMemories: '',
    secrets: '',
    goalsAndMotivations: '',
    additionalNotes: '',
    firstGreeting: '',
    customFields: [],
  };
}

export const CharactersPage: React.FC<CharactersPageProps> = ({
  characters,
  lore,
  storylines,
  customGroups,
  storyWorlds = [],
  activeStoryId = 'all',
  initialSelectedId,
  initialCreate,
  onSaveCharacter,
  onDeleteCharacter,
  onAddCustomGroup,
  onStartChatWithCharacter,
}) => {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('All');
  const [selectedId, setSelectedId] = useState<string>(initialSelectedId || '');
  const [editing, setEditing] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [draft, setDraft] = useState(emptyCharacterDraft);
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newGroupInput, setNewGroupInput] = useState('');
  const [showGroupInput, setShowGroupInput] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const allGroups = useMemo(() => {
    const merged = new Set([...DEFAULT_CHARACTER_GROUPS, ...customGroups]);
    characters.forEach((c) => {
      if (c.classification) merged.add(c.classification);
    });
    return Array.from(merged);
  }, [customGroups, characters]);

  useEffect(() => {
    if (initialCreate) {
      startCreate();
      return;
    }
    if (initialSelectedId) {
      setSelectedId(initialSelectedId);
      setEditing(false);
    } else if (!selectedId && characters.length > 0) {
      setSelectedId(characters[0].id);
    }
  }, [initialSelectedId, initialCreate]);

  useEffect(() => {
    if (!selectedId && !editing && characters.length > 0) {
      setSelectedId(characters[0].id);
    }
  }, [characters]);

  const filteredCharacters = useMemo(() => {
    const q = search.trim().toLowerCase();
    return characters.filter((c) => {
      if (groupFilter !== 'All' && c.classification !== groupFilter) return false;
      if (!q) return true;
      return [
        c.fullName,
        c.nicknames,
        c.classification,
        c.personality,
        c.backstory,
        ...(c.tags || []),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [characters, search, groupFilter]);

  const activeChar = useMemo(
    () => characters.find((c) => c.id === selectedId) || null,
    [characters, selectedId],
  );

  const linkedLore = useMemo(
    () =>
      activeChar
        ? lore.filter((l) => l.relatedCharacterIds?.includes(activeChar.id))
        : [],
    [lore, activeChar],
  );

  const linkedStories = useMemo(
    () =>
      activeChar
        ? storylines.filter((s) => s.referencedCharacterIds?.includes(activeChar.id))
        : [],
    [storylines, activeChar],
  );

  function startCreate() {
    const fresh = emptyCharacterDraft();
    fresh.storyIds = activeStoryId && activeStoryId !== 'all' ? [activeStoryId] : [];
    setDraft(fresh);
    setTagsInput('');
    setIsNew(true);
    setEditing(true);
    setConfirmDelete(false);
    setErrorMsg('');
  }

  function startEdit(c: Character) {
    setDraft({
      ...c,
      firstGreeting: c.firstGreeting || '',
      customFields: c.customFields ? [...c.customFields] : [],
      storyIds: c.storyIds ? [...c.storyIds] : [],
    });
    setTagsInput((c.tags || []).join(', '));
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

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.fullName.trim()) {
      setErrorMsg('Full name is required.');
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
      await onSaveCharacter({ ...draft, tags: parsedTags }, isNew);
      setSelectedId(draft.id);
      setEditing(false);
      setIsNew(false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save character.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!activeChar) return;
    setSaving(true);
    try {
      await onDeleteCharacter(activeChar.id);
      setConfirmDelete(false);
      setEditing(false);
      setSelectedId('');
    } finally {
      setSaving(false);
    }
  }

  function addCustomField() {
    const next: CustomField = { id: makeId('cf'), label: '', value: '' };
    setDraft((prev) => ({ ...prev, customFields: [...(prev.customFields || []), next] }));
  }

  function updateCustomField(idx: number, key: 'label' | 'value', val: string) {
    setDraft((prev) => {
      const copy = [...(prev.customFields || [])];
      copy[idx] = { ...copy[idx], [key]: val };
      return { ...prev, customFields: copy };
    });
  }

  function removeCustomField(idx: number) {
    setDraft((prev) => ({
      ...prev,
      customFields: (prev.customFields || []).filter((_, i) => i !== idx),
    }));
  }

  async function handleCreateGroup() {
    const trimmed = newGroupInput.trim();
    if (!trimmed) return;
    await onAddCustomGroup(trimmed);
    setDraft((prev) => ({ ...prev, classification: trimmed }));
    setNewGroupInput('');
    setShowGroupInput(false);
  }

  const profileSections: Array<{ label: string; value?: string }> = activeChar
    ? [
        { label: 'Appearance', value: activeChar.appearance },
        { label: 'Personality', value: activeChar.personality },
        { label: 'Behaviour & Mannerisms', value: activeChar.behaviour },
        { label: 'Speech Patterns', value: activeChar.speechPatterns },
        { label: 'Background & Backstory', value: activeChar.backstory },
        { label: 'Abilities & Powers', value: activeChar.abilitiesAndPowers },
        { label: 'Strengths & Weaknesses', value: activeChar.strengthsAndWeaknesses },
        { label: 'Relationships', value: activeChar.relationships },
        { label: 'Likes & Dislikes', value: activeChar.likesAndDislikes },
        { label: 'Important Memories', value: activeChar.importantMemories },
        { label: 'Secrets', value: activeChar.secrets },
        { label: 'Goals & Motivations', value: activeChar.goalsAndMotivations },
        { label: 'Opening Greeting', value: activeChar.firstGreeting },
        { label: 'Additional Notes', value: activeChar.additionalNotes },
      ]
    : [];

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#1D1924] dark:text-[#F2ECE2]">
            Characters
          </h1>
          <p className="text-sm text-[#544B61] dark:text-[#ABA1B8]">
            Detailed character dossiers, psychology, speech voices, secrets, and custom fields.
          </p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold hover:bg-[#D5B26E] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>New Character</span>
        </button>
      </div>

      {/* Main Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Directory */}
        <div className="lg:col-span-4 rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-4 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#7B7188] dark:text-[#8E849C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search characters…"
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm focus:outline-none focus:border-[#C6A15B]"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              aria-label="Filter by group or classification"
              className="flex-1 px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-xs font-medium focus:outline-none focus:border-[#C6A15B]"
            >
              <option value="All">All Classifications ({characters.length})</option>
              {allGroups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          {filteredCharacters.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <p className="text-sm text-[#7B7188] dark:text-[#8E849C]">
                No characters match your filter.
              </p>
              <button
                type="button"
                onClick={startCreate}
                className="text-xs font-medium text-[#8F6A28] dark:text-[#C6A15B] hover:underline cursor-pointer"
              >
                Create your first character
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#EAE4D9] dark:divide-[#282033] max-h-[620px] overflow-y-auto pr-1">
              {filteredCharacters.map((c) => {
                const active = !editing && selectedId === c.id;
                const img = sanitizeImageSrc(c.imageUrl);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(c.id);
                      setEditing(false);
                      setConfirmDelete(false);
                    }}
                    className={`w-full py-3 px-2.5 flex items-center gap-3 text-left rounded-lg transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#4D2B63]/10 dark:bg-[#C6A15B]/12'
                        : 'hover:bg-[#FAF8F4] dark:hover:bg-[#1F1829]'
                    }`}
                  >
                    <div className="w-11 h-11 rounded-lg overflow-hidden border border-[#DDD6C9] dark:border-[#32283E] bg-[#221B2C] shrink-0 flex items-center justify-center">
                      {img ? (
                        <img
                          src={img}
                          alt={c.fullName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="font-display text-lg text-[#C6A15B]">
                          {c.fullName.charAt(0)}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#1D1924] dark:text-[#EDE8F0] truncate">
                        {c.fullName}
                      </p>
                      <p className="text-xs text-[#7B7188] dark:text-[#8E849C] truncate">
                        {c.classification}
                        {c.age ? ` · ${c.age}` : ''}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Detail / Editor Panel */}
        <div className="lg:col-span-8 rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-6 md:p-8">
          {editing ? (
            <form onSubmit={handleSave} className="space-y-6">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#EAE4D9] dark:border-[#2C2338]">
                <h2 className="font-display text-2xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
                  {isNew ? 'Create Character Profile' : `Edit ${draft.fullName || 'Character'}`}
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

              {/* Portrait Upload & Core Identity */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="space-y-3">
                  <div className="aspect-[3/4] rounded-xl overflow-hidden border border-[#DDD6C9] dark:border-[#32283E] bg-[#1F1829] flex items-center justify-center">
                    {sanitizeImageSrc(draft.imageUrl) ? (
                      <img
                        src={sanitizeImageSrc(draft.imageUrl)}
                        alt="Portrait preview"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-xs text-[#7C728A] px-4 text-center">
                        No portrait uploaded
                      </span>
                    )}
                  </div>
                  <label className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-xs font-medium hover:border-[#C6A15B] cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-[#C6A15B]" />
                    <span>Upload Portrait</span>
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
                    className="w-full px-3 py-1.5 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-xs"
                  />
                </div>

                <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={draft.fullName}
                      onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                      Nicknames / Aliases
                    </label>
                    <input
                      type="text"
                      value={draft.nicknames}
                      onChange={(e) => setDraft({ ...draft, nicknames: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                      Age
                    </label>
                    <input
                      type="text"
                      value={draft.age}
                      onChange={(e) => setDraft({ ...draft, age: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                      Gender
                    </label>
                    <input
                      type="text"
                      value={draft.gender}
                      onChange={(e) => setDraft({ ...draft, gender: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium text-[#544B61] dark:text-[#ABA1B8]">
                        Group / Classification
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowGroupInput((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] text-[#8F6A28] dark:text-[#C6A15B] hover:underline cursor-pointer"
                      >
                        <FolderPlus className="w-3 h-3" />
                        <span>New Group</span>
                      </button>
                    </div>
                    <select
                      value={draft.classification}
                      onChange={(e) => setDraft({ ...draft, classification: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                    >
                      {allGroups.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                    {showGroupInput && (
                      <div className="flex gap-2 mt-2">
                        <input
                          type="text"
                          value={newGroupInput}
                          onChange={(e) => setNewGroupInput(e.target.value)}
                          placeholder="Custom group name…"
                          className="flex-1 px-2.5 py-1.5 rounded border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-xs"
                        />
                        <button
                          type="button"
                          onClick={handleCreateGroup}
                          className="px-3 py-1.5 rounded bg-[#C6A15B] text-[#140F1A] text-xs font-semibold cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                      Tags (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={tagsInput}
                      onChange={(e) => setTagsInput(e.target.value)}
                      placeholder="Mage, Royal Guard, Vespera"
                      className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Long-form Character Dossier Fields */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(
                  [
                    ['appearance', 'Appearance', 3],
                    ['personality', 'Personality', 3],
                    ['behaviour', 'Behaviour & Mannerisms', 3],
                    ['speechPatterns', 'Speech Patterns & Voice', 3],
                    ['backstory', 'Background & Backstory', 4],
                    ['abilitiesAndPowers', 'Abilities & Powers', 3],
                    ['strengthsAndWeaknesses', 'Strengths & Weaknesses', 3],
                    ['relationships', 'Relationships', 3],
                    ['likesAndDislikes', 'Likes & Dislikes', 3],
                    ['importantMemories', 'Important Memories', 3],
                    ['secrets', 'Secrets (Private Character Knowledge)', 3],
                    ['goalsAndMotivations', 'Goals & Motivations', 3],
                    ['firstGreeting', 'Opening Greeting (Optional — seeds new chats in character)', 3],
                    ['additionalNotes', 'Additional Notes', 3],
                  ] as const
                ).map(([key, label, rows]) => (
                  <div
                    key={key}
                    className={
                      key === 'backstory' || key === 'additionalNotes' || key === 'firstGreeting'
                        ? 'md:col-span-2'
                        : ''
                    }
                  >
                    <label className="block text-xs font-medium text-[#544B61] dark:text-[#ABA1B8] mb-1">
                      {label}
                    </label>
                    <textarea
                      rows={rows}
                      value={draft[key] || ''}
                      placeholder={
                        key === 'firstGreeting'
                          ? 'Optional opening scene or first line this character speaks when starting a new conversation…'
                          : undefined
                      }
                      onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm leading-relaxed"
                    />
                  </div>
                ))}
              </div>

              {/* Custom Fields */}
              <div className="pt-4 border-t border-[#EAE4D9] dark:border-[#2C2338] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
                    Custom Fields
                  </h3>
                  <button
                    type="button"
                    onClick={addCustomField}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8F6A28] dark:text-[#C6A15B] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Custom Field</span>
                  </button>
                </div>

                {(draft.customFields || []).map((cf, idx) => (
                  <div key={cf.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start">
                    <input
                      type="text"
                      value={cf.label}
                      onChange={(e) => updateCustomField(idx, 'label', e.target.value)}
                      placeholder="Field label (e.g. Patron Deity)"
                      className="sm:col-span-4 px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                    />
                    <input
                      type="text"
                      value={cf.value}
                      onChange={(e) => updateCustomField(idx, 'value', e.target.value)}
                      placeholder="Field value…"
                      className="sm:col-span-7 px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => removeCustomField(idx)}
                      aria-label="Remove custom field"
                      className="sm:col-span-1 p-2 rounded-lg text-[#7B7188] hover:text-red-500 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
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
                  <span>{saving ? 'Saving…' : 'Save Character'}</span>
                </button>
              </div>
            </form>
          ) : activeChar ? (
            <div className="space-y-8">
              {/* Dossier Hero */}
              <div className="flex flex-col md:flex-row gap-6 pb-6 border-b border-[#EAE4D9] dark:border-[#2C2338]">
                {sanitizeImageSrc(activeChar.imageUrl) && (
                  <div className="w-40 md:w-44 aspect-[3/4] rounded-xl overflow-hidden border border-[#DDD6C9] dark:border-[#32283E] shrink-0 bg-[#1B1524]">
                    <img
                      src={sanitizeImageSrc(activeChar.imageUrl)}
                      alt={activeChar.fullName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <div className="flex-1 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-xs text-[#8F6A28] dark:text-[#C6A15B]">
                        {activeChar.classification}
                        {activeChar.age ? ` · Age ${activeChar.age}` : ''}
                        {activeChar.gender ? ` · ${activeChar.gender}` : ''}
                      </p>
                      <h2 className="font-display text-3xl font-semibold text-[#1D1924] dark:text-[#F2ECE2]">
                        {activeChar.fullName}
                      </h2>
                      {activeChar.nicknames && (
                        <p className="text-sm italic text-[#544B61] dark:text-[#ABA1B8]">
                          Known as {activeChar.nicknames}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onStartChatWithCharacter(activeChar.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-xs font-semibold hover:bg-[#D5B26E] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <MessageSquarePlus className="w-3.5 h-3.5" />
                        <span>Roleplay</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(activeChar)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-xs font-medium hover:border-[#C6A15B] cursor-pointer whitespace-nowrap"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete((v) => !v)}
                        aria-label="Delete character"
                        className="p-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-[#7B7188] hover:text-red-500 hover:border-red-500/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {confirmDelete && (
                    <div className="p-3.5 rounded-lg border border-red-500/40 bg-red-950/15 flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs text-red-400">
                        Permanently remove {activeChar.fullName} from the archive?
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

                  {activeChar.tags && activeChar.tags.length > 0 && (
                    <p className="text-xs text-[#7B7188] dark:text-[#8E849C]">
                      Tags: {activeChar.tags.join(' · ')}
                    </p>
                  )}
                </div>
              </div>

              {/* Dossier Content */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {profileSections
                  .filter((s) => s.value && s.value.trim().length > 0)
                  .map((sec) => (
                    <div
                      key={sec.label}
                      className={
                        sec.label === 'Background & Backstory' ||
                        sec.label === 'Additional Notes' ||
                        sec.label === 'Opening Greeting'
                          ? 'md:col-span-2 space-y-1.5'
                          : 'space-y-1.5'
                      }
                    >
                      <h3 className="text-xs font-semibold tracking-wider text-[#8F6A28] dark:text-[#C6A15B]">
                        {sec.label}
                      </h3>
                      <p className="text-sm text-[#2D2736] dark:text-[#D9D1E3] leading-relaxed whitespace-pre-wrap">
                        {sec.value}
                      </p>
                    </div>
                  ))}

                {activeChar.customFields?.map((cf) => (
                  <div key={cf.id} className="space-y-1.5">
                    <h3 className="text-xs font-semibold tracking-wider text-[#8F6A28] dark:text-[#C6A15B]">
                      {cf.label}
                    </h3>
                    <p className="text-sm text-[#2D2736] dark:text-[#D9D1E3] leading-relaxed whitespace-pre-wrap">
                      {cf.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Cross-Referenced Lore & Storylines */}
              {(linkedLore.length > 0 || linkedStories.length > 0) && (
                <div className="pt-6 border-t border-[#EAE4D9] dark:border-[#2C2338] space-y-3">
                  <h3 className="text-xs font-semibold tracking-wider text-[#8F6A28] dark:text-[#C6A15B]">
                    Connected Lore &amp; Storylines
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {linkedLore.map((l) => (
                      <div
                        key={l.id}
                        className="p-3 rounded-lg border border-[#EAE4D9] dark:border-[#2C2338]"
                      >
                        <p className="font-medium text-[#1D1924] dark:text-[#EDE8F0]">{l.title}</p>
                        <p className="text-[#7B7188] dark:text-[#8E849C]">Lore · {l.category}</p>
                      </div>
                    ))}
                    {linkedStories.map((s) => (
                      <div
                        key={s.id}
                        className="p-3 rounded-lg border border-[#EAE4D9] dark:border-[#2C2338]"
                      >
                        <p className="font-medium text-[#1D1924] dark:text-[#EDE8F0]">{s.title}</p>
                        <p className="text-[#7B7188] dark:text-[#8E849C]">
                          {s.kind} · {s.continuity === 'canon' ? 'Canon' : 'Non-Canon'}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="py-16 text-center space-y-3">
              <h2 className="font-display text-2xl text-[#1D1924] dark:text-[#E8D5B5]">
                Character Archive
              </h2>
              <p className="text-sm text-[#7B7188] dark:text-[#8E849C] max-w-md mx-auto">
                Select a character from the directory or create a new character profile to begin
                documenting your cast.
              </p>
              <button
                type="button"
                onClick={startCreate}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create Character</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
