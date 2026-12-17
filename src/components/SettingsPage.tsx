import React, { useEffect, useState } from 'react';
import {
  Save,
  Download,
  Upload,
  KeyRound,
  Shield,
  Trash2,
  CheckCircle2,
  UserCheck,
  Plus,
  Edit3,
  X,
} from 'lucide-react';
import type {
  AIProvider,
  MemoryBehaviour,
  ResponseLength,
  RoleplayStyle,
  UserPersona,
  UserSettings,
} from '../types/archive';
import {
  MEMORY_BEHAVIOUR_LABELS,
  MODEL_CATALOG,
  RESPONSE_LENGTH_LABELS,
  ROLEPLAY_STYLE_LABELS,
} from '../lib/constants';
import { auth } from '../lib/firebase';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { makeId } from '../lib/archiveDb';

interface SettingsPageProps {
  settings: UserSettings;
  personas: UserPersona[];
  onSaveSettings: (
    patch: Partial<Omit<UserSettings, 'ownerId' | 'createdAt' | 'updatedAt'>>,
  ) => Promise<void>;
  onSavePersona: (
    persona: Omit<UserPersona, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) => Promise<void>;
  onDeletePersona: (id: string) => Promise<void>;
  onExportArchive: () => Promise<void>;
  onImportArchive: (file: File) => Promise<number>;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  personas,
  onSaveSettings,
  onSavePersona,
  onDeletePersona,
  onExportArchive,
  onImportArchive,
}) => {
  const isOnline = useOnlineStatus();
  const [provider, setProvider] = useState<AIProvider>(settings.provider);
  const [model, setModel] = useState(settings.model);
  const [externalBaseUrl, setExternalBaseUrl] = useState(
    settings.externalBaseUrl || 'https://openrouter.ai/api/v1',
  );
  const [creativity, setCreativity] = useState(settings.creativity);
  const [responseLength, setResponseLength] = useState<ResponseLength>(settings.responseLength);
  const [roleplayStyle, setRoleplayStyle] = useState<RoleplayStyle>(settings.roleplayStyle);
  const [memoryBehaviour, setMemoryBehaviour] = useState<MemoryBehaviour>(
    settings.memoryBehaviour,
  );
  const [characterInstructions, setCharacterInstructions] = useState(
    settings.characterInstructions || '',
  );
  const [customSystemInstructions, setCustomSystemInstructions] = useState(
    settings.customSystemInstructions || '',
  );
  const [theme, setTheme] = useState<'dark' | 'light'>(settings.theme);

  const [externalKeyInput, setExternalKeyInput] = useState('');
  const [serverKeyStatus, setServerKeyStatus] = useState<{
    geminiConfigured: boolean;
    externalKeyConfigured: boolean;
    externalKeyLast4: string;
    externalKeySource: string;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Saved Personas management state
  const [editingPersona, setEditingPersona] = useState<{
    id: string;
    name: string;
    summary: string;
    appearance: string;
    abilities: string;
    isNew: boolean;
  } | null>(null);
  const [savingPersona, setSavingPersona] = useState(false);

  useEffect(() => {
    setProvider(settings.provider);
    setModel(settings.model);
    setExternalBaseUrl(settings.externalBaseUrl || 'https://openrouter.ai/api/v1');
    setCreativity(settings.creativity);
    setResponseLength(settings.responseLength);
    setRoleplayStyle(settings.roleplayStyle);
    setMemoryBehaviour(settings.memoryBehaviour);
    setCharacterInstructions(settings.characterInstructions || '');
    setCustomSystemInstructions(settings.customSystemInstructions || '');
    setTheme(settings.theme);
  }, [settings]);

  useEffect(() => {
    loadKeyStatus();
  }, []);

  async function loadKeyStatus() {
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/settings/usage-info', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setServerKeyStatus(data);
      }
    } catch {
      // ignore transient fetch errors
    }
  }

  async function handleTestBuiltInAi() {
    if (!isOnline) {
      setErrorMessage('Testing AI connection requires an internet connection.');
      return;
    }
    setTestingAi(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Authentication expired.');
      const res = await fetch('/api/settings/test-ai', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { ok?: boolean; model?: string; sample?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'AI test failed.');
      setStatusMessage(`Built-in AI responded via ${data.model}: "${data.sample}"`);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Built-in AI test failed.');
    } finally {
      setTestingAi(false);
    }
  }

  async function handleSavePreferences(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      await onSaveSettings({
        provider,
        model: model.trim() || 'gemini-4-hydrogen',
        externalBaseUrl: externalBaseUrl.trim(),
        creativity,
        responseLength,
        roleplayStyle,
        memoryBehaviour,
        characterInstructions,
        customSystemInstructions,
        theme,
      });
      setStatusMessage('AI configuration and archive preferences saved.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  }

  async function handleStoreExternalKey() {
    if (!externalKeyInput.trim()) return;
    if (!isOnline) {
      setErrorMessage('Saving an external API key to the server requires an internet connection.');
      return;
    }
    setSavingKey(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Authentication expired.');
      const res = await fetch('/api/settings/external-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ apiKey: externalKeyInput.trim() }),
      });
      const data = (await res.json()) as {
        configured?: boolean;
        last4?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Unable to store external key.');
      setExternalKeyInput('');
      await onSaveSettings({
        externalKeyConfigured: true,
        externalKeyLast4: data.last4 || '',
      });
      await loadKeyStatus();
      setStatusMessage('External provider API key stored securely on the backend.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save key.');
    } finally {
      setSavingKey(false);
    }
  }

  async function handleClearExternalKey() {
    setSavingKey(true);
    setErrorMessage('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Authentication expired.');
      await fetch('/api/settings/external-key', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      await onSaveSettings({ externalKeyConfigured: false, externalKeyLast4: '' });
      await loadKeyStatus();
      setStatusMessage('External provider key cleared from backend session.');
    } finally {
      setSavingKey(false);
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage('');
    setStatusMessage('');
    try {
      const count = await onImportArchive(file);
      setStatusMessage(`Imported ${count} archive records successfully.`);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to import archive JSON.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleSavePersonaForm(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPersona || !editingPersona.name.trim()) return;
    setSavingPersona(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      await onSavePersona(
        {
          id: editingPersona.id,
          name: editingPersona.name.trim(),
          summary: editingPersona.summary.trim(),
          appearance: editingPersona.appearance.trim(),
          abilities: editingPersona.abilities.trim(),
        },
        editingPersona.isNew,
      );
      setEditingPersona(null);
      setStatusMessage('Roleplay persona saved to your archive.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save persona.');
    } finally {
      setSavingPersona(false);
    }
  }

  const providerModels = MODEL_CATALOG.filter((m) => m.provider === provider);

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#1D1924] dark:text-[#F2ECE2]">
          Settings &amp; AI Configuration
        </h1>
        <p className="text-sm text-[#544B61] dark:text-[#ABA1B8]">
          Configure models, roleplay style, memory behaviour, usage tracking, and private backups.
        </p>
      </div>

      {statusMessage && (
        <div className="p-3.5 rounded-xl border border-emerald-500/40 bg-emerald-950/15 flex items-center gap-2 text-xs text-emerald-400">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 rounded-xl border border-red-500/40 bg-red-950/20 text-xs text-red-400">
          {errorMessage}
        </div>
      )}

      <form onSubmit={handleSavePreferences} className="space-y-6">
        {/* AI Provider & Model */}
        <section className="rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
              AI Provider &amp; Model
            </h2>
            <span className="text-xs text-[#7B7188] dark:text-[#8E849C]">
              All AI calls execute strictly on the backend
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Provider</label>
              <select
                value={provider}
                onChange={(e) => {
                  const nextProv = e.target.value as AIProvider;
                  setProvider(nextProv);
                  const firstMatch = MODEL_CATALOG.find((m) => m.provider === nextProv);
                  if (firstMatch) setModel(firstMatch.id);
                }}
                className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
              >
                <option value="gemini">Built-In Server Gemini (Uses Server Secret)</option>
                <option value="openai_compatible">
                  External OpenAI-Compatible API (OpenRouter, DeepSeek, OpenAI)
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Preset Model</label>
              <select
                value={providerModels.some((m) => m.id === model) ? model : 'custom'}
                onChange={(e) => {
                  if (e.target.value !== 'custom') setModel(e.target.value);
                }}
                className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
              >
                {providerModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                <option value="custom">Custom Model Identifier…</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium mb-1">Active Model ID</label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm font-mono-tabular"
              />
            </div>

            {provider === 'gemini' ? (
              <div className="md:col-span-2 p-3.5 rounded-lg bg-[#FAF8F4] dark:bg-[#120E18] border border-[#EAE4D9] dark:border-[#2C2338] text-xs text-[#544B61] dark:text-[#ABA1B8] flex flex-wrap items-center justify-between gap-4">
                <span>
                  Gemini Server Secret Status:{' '}
                  <strong className="text-[#1D1924] dark:text-[#E8D5B5]">
                    {serverKeyStatus?.geminiConfigured
                      ? 'Configured on server'
                      : 'Managed in AI Studio Settings > Secrets'}
                  </strong>
                </span>
                <button
                  type="button"
                  disabled={!isOnline || testingAi}
                  onClick={handleTestBuiltInAi}
                  title={!isOnline ? 'Requires internet connection' : 'Test Built-In AI'}
                  className="px-3 py-1.5 rounded-lg border border-[#C6A15B]/60 text-[#8F6A28] dark:text-[#E8D5B5] font-medium hover:bg-[#C6A15B]/10 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {testingAi ? 'Testing AI…' : !isOnline ? 'Offline' : 'Test Built-In AI'}
                </button>
              </div>
            ) : (
              <div className="md:col-span-2 space-y-4 pt-2 border-t border-[#EAE4D9] dark:border-[#2C2338]">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    External HTTPS Base URL
                  </label>
                  <input
                    type="url"
                    value={externalBaseUrl}
                    onChange={(e) => setExternalBaseUrl(e.target.value)}
                    placeholder="https://openrouter.ai/api/v1"
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-[#C6A15B]" />
                      <span>External Provider API Key (Stored on Backend Only)</span>
                    </label>
                    {serverKeyStatus?.externalKeyConfigured && (
                      <span className="font-mono-tabular text-xs text-emerald-500">
                        Active · ••••{serverKeyStatus.externalKeyLast4}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={externalKeyInput}
                      onChange={(e) => setExternalKeyInput(e.target.value)}
                      placeholder="Paste external API key to store on server…"
                      className="flex-1 px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                    />
                    <button
                      type="button"
                      disabled={!isOnline || savingKey || !externalKeyInput.trim()}
                      onClick={handleStoreExternalKey}
                      title={!isOnline ? 'Requires internet connection' : 'Save key on server'}
                      className="px-4 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-xs font-semibold hover:bg-[#D5B26E] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      Save Key
                    </button>
                    {serverKeyStatus?.externalKeyConfigured && (
                      <button
                        type="button"
                        disabled={!isOnline || savingKey}
                        onClick={handleClearExternalKey}
                        aria-label="Clear stored external key"
                        className="p-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-[#7B7188] hover:text-red-500 disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Roleplay & Memory Behaviour */}
        <section className="rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-6 space-y-5">
          <h2 className="font-display text-2xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
            Roleplay, Memory &amp; Instructions
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium">Response Creativity</label>
                <span className="font-mono-tabular text-xs text-[#8F6A28] dark:text-[#C6A15B]">
                  {creativity.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={creativity}
                onChange={(e) => setCreativity(Number(e.target.value))}
                className="w-full accent-[#C6A15B]"
              />
              <p className="text-[11px] text-[#7B7188] dark:text-[#8E849C] mt-1">
                Lower values keep dialogue grounded and literal; higher values invite expressive
                improvisation.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Interface Theme</label>
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value as 'dark' | 'light')}
                className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
              >
                <option value="dark">Dark Fantasy (Plum &amp; Charcoal)</option>
                <option value="light">Light Parchment (Alabaster &amp; Bronze)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Response Length</label>
              <select
                value={responseLength}
                onChange={(e) => setResponseLength(e.target.value as ResponseLength)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
              >
                {Object.entries(RESPONSE_LENGTH_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label} — {v.detail}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Roleplay Style</label>
              <select
                value={roleplayStyle}
                onChange={(e) => setRoleplayStyle(e.target.value as RoleplayStyle)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
              >
                {Object.entries(ROLEPLAY_STYLE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium mb-1">Memory Behaviour</label>
              <select
                value={memoryBehaviour}
                onChange={(e) => setMemoryBehaviour(e.target.value as MemoryBehaviour)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
              >
                {Object.entries(MEMORY_BEHAVIOUR_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label} — {v.detail}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium mb-1">
                Global Character Instructions
              </label>
              <textarea
                rows={3}
                value={characterInstructions}
                onChange={(e) => setCharacterInstructions(e.target.value)}
                placeholder="Instructions applied to all character portrayals (e.g. formatting conventions, emotional pacing)…"
                className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium mb-1">
                Custom System Instructions
              </label>
              <textarea
                rows={3}
                value={customSystemInstructions}
                onChange={(e) => setCustomSystemInstructions(e.target.value)}
                placeholder="Additional universe-wide rules or narrative constraints…"
                className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold hover:bg-[#D5B26E] transition-colors cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving…' : 'Save Configuration'}</span>
            </button>
          </div>
        </section>
      </form>

      {/* Saved Roleplay Personas */}
      <section className="rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#C6A15B]" />
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
                Saved Roleplay Personas
              </h2>
              <p className="text-xs text-[#7B7188] dark:text-[#8E849C]">
                Reusable personas you can select in one click when starting any AI roleplay chat.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              setEditingPersona({
                id: makeId('persona'),
                name: '',
                summary: '',
                appearance: '',
                abilities: '',
                isNew: true,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-xs font-semibold hover:bg-[#D5B26E] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Persona</span>
          </button>
        </div>

        {editingPersona && (
          <form
            onSubmit={handleSavePersonaForm}
            className="p-4 rounded-xl border border-[#C6A15B]/50 bg-[#FAF8F4] dark:bg-[#120E18] space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
                {editingPersona.isNew ? 'Create Persona' : `Edit ${editingPersona.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPersona(null)}
                className="p-1 text-[#7B7188] hover:text-[#EDE8F0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">Persona Name *</label>
                <input
                  type="text"
                  required
                  value={editingPersona.name}
                  onChange={(e) =>
                    setEditingPersona((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                  }
                  placeholder="e.g., Lyra Vane, Imperial Cartographer"
                  className="w-full px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">Role &amp; Background</label>
                <textarea
                  rows={2}
                  value={editingPersona.summary}
                  onChange={(e) =>
                    setEditingPersona((prev) =>
                      prev ? { ...prev, summary: e.target.value } : prev,
                    )
                  }
                  placeholder="Who you are, demeanor, allegiance, or stakes…"
                  className="w-full px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Appearance</label>
                <input
                  type="text"
                  value={editingPersona.appearance}
                  onChange={(e) =>
                    setEditingPersona((prev) =>
                      prev ? { ...prev, appearance: e.target.value } : prev,
                    )
                  }
                  placeholder="Cloak, scars, bearing…"
                  className="w-full px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Abilities / Skills</label>
                <input
                  type="text"
                  value={editingPersona.abilities}
                  onChange={(e) =>
                    setEditingPersona((prev) =>
                      prev ? { ...prev, abilities: e.target.value } : prev,
                    )
                  }
                  placeholder="Magic, weapons, specialties…"
                  className="w-full px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPersona(null)}
                className="px-3 py-1.5 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPersona || !editingPersona.name.trim()}
                className="px-4 py-1.5 rounded-lg bg-[#C6A15B] text-[#140F1A] text-xs font-semibold hover:bg-[#D5B26E] disabled:opacity-50 cursor-pointer"
              >
                {savingPersona ? 'Saving…' : 'Save Persona'}
              </button>
            </div>
          </form>
        )}

        {personas.length === 0 ? (
          <p className="text-xs text-[#7B7188] dark:text-[#8E849C] py-2">
            No saved personas yet. Create one to avoid re-typing your character details in every new chat.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {personas.map((p) => (
              <div
                key={p.id}
                className="p-3.5 rounded-xl border border-[#EAE4D9] dark:border-[#2C2338] bg-[#FAF8F4] dark:bg-[#120E18] flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-[#1D1924] dark:text-[#EDE8F0] truncate">
                    {p.name}
                  </p>
                  {p.summary && (
                    <p className="text-xs text-[#544B61] dark:text-[#ABA1B8] line-clamp-2">
                      {p.summary}
                    </p>
                  )}
                  {(p.appearance || p.abilities) && (
                    <p className="text-[11px] text-[#7B7188] dark:text-[#8E849C] truncate">
                      {[p.appearance, p.abilities].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Edit ${p.name}`}
                    onClick={() =>
                      setEditingPersona({
                        id: p.id,
                        name: p.name,
                        summary: p.summary || '',
                        appearance: p.appearance || '',
                        abilities: p.abilities || '',
                        isNew: false,
                      })
                    }
                    className="p-1.5 rounded border border-[#DDD6C9] dark:border-[#32283E] text-[#7B7188] hover:text-[#C6A15B] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${p.name}`}
                    onClick={() => onDeletePersona(p.id)}
                    className="p-1.5 rounded border border-[#DDD6C9] dark:border-[#32283E] text-[#7B7188] hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* API Usage Limits & Cost Transparency */}
      <section className="rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-6 space-y-5">
        <h2 className="font-display text-2xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
          API Usage &amp; Cost Reference
        </h2>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pb-4 border-b border-[#EAE4D9] dark:border-[#2C2338]">
          <div>
            <p className="text-xs text-[#7B7188] dark:text-[#8E849C]">Roleplay Turns</p>
            <p className="font-mono-tabular text-xl font-semibold mt-0.5">
              {settings.totalRequests || 0}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#7B7188] dark:text-[#8E849C]">Est. Input Tokens</p>
            <p className="font-mono-tabular text-xl font-semibold mt-0.5">
              {(settings.totalInputTokens || 0).toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#7B7188] dark:text-[#8E849C]">Est. Output Tokens</p>
            <p className="font-mono-tabular text-xl font-semibold mt-0.5">
              {(settings.totalOutputTokens || 0).toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#7B7188] dark:text-[#8E849C]">Estimated Cost</p>
            <p className="font-mono-tabular text-xl font-semibold text-[#8F6A28] dark:text-[#C6A15B] mt-0.5">
              ${(settings.estimatedCostUsd || 0).toFixed(4)}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#EAE4D9] dark:border-[#2C2338] text-[#7B7188] dark:text-[#8E849C]">
                <th className="py-2 pr-4 font-medium">Model</th>
                <th className="py-2 pr-4 font-medium">Tier / Access</th>
                <th className="py-2 pr-4 font-medium text-right">Input / 1M</th>
                <th className="py-2 font-medium text-right">Output / 1M</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE4D9] dark:divide-[#261E30]">
              {MODEL_CATALOG.map((item) => (
                <tr key={item.id}>
                  <td className="py-2.5 pr-4 font-medium text-[#1D1924] dark:text-[#EDE8F0]">
                    {item.label}
                  </td>
                  <td className="py-2.5 pr-4 text-[#544B61] dark:text-[#ABA1B8]">{item.tier}</td>
                  <td className="py-2.5 pr-4 text-right font-mono-tabular">
                    ${item.inputPerMillionUsd.toFixed(3)}
                  </td>
                  <td className="py-2.5 text-right font-mono-tabular">
                    ${item.outputPerMillionUsd.toFixed(3)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Privacy, Export & Backup */}
      <section className="rounded-xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#C6A15B]" />
          <h2 className="font-display text-2xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
            Privacy &amp; Archive Backups
          </h2>
        </div>
        <p className="text-sm text-[#544B61] dark:text-[#ABA1B8]">
          All characters, lore, storylines, and chat histories are restricted to your verified
          account. Export a full JSON snapshot at any time or restore from an archive backup.
        </p>

        <div className="flex flex-wrap gap-3 pt-1">
          <button
            type="button"
            onClick={onExportArchive}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold hover:bg-[#D5B26E] transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export Full Archive JSON</span>
          </button>

          <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-sm font-medium hover:border-[#C6A15B] cursor-pointer">
            <Upload className="w-4 h-4 text-[#C6A15B]" />
            <span>Import Archive Backup</span>
            <input
              type="file"
              accept="application/json,.json"
              onChange={handleImportFile}
              className="hidden"
            />
          </label>
        </div>
      </section>
    </div>
  );
};
