import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Sparkles,
  Link2,
  Trash2,
  Edit3,
  MessageSquarePlus,
  ExternalLink,
  Search,
  X,
  Network,
} from 'lucide-react';
import type {
  AppSection,
  Character,
  LoreEntry,
  Storyline,
  StoryMap,
  StoryMapLink,
  StoryMapNodePos,
  StoryWorld,
} from '../types/archive';
import { makeId } from '../lib/archiveDb';
import { sanitizeImageSrc } from '../lib/imageUtils';

interface WorldMapPageProps {
  characters: Character[];
  lore: LoreEntry[];
  storylines: Storyline[];
  storyMaps: StoryMap[];
  storyWorlds?: StoryWorld[];
  activeStoryId?: string;
  onSaveStoryMap: (
    mapData: Omit<StoryMap, 'ownerId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean,
  ) => Promise<void>;
  onDeleteStoryMap: (id: string) => Promise<void>;
  onNavigate: (section: AppSection, focusId?: string) => void;
  onStartRoleplayFromNode: (type: 'character' | 'storyline', id: string) => void;
}

type NodeKind = 'character' | 'lore' | 'storyline';

interface MapNode {
  nodeId: string;
  rawId: string;
  kind: NodeKind;
  title: string;
  subtitle: string;
  description: string;
  imageUrl: string;
  continuityLabel: string;
}

interface MapEdge {
  id: string;
  fromId: string;
  toId: string;
  label: string;
  isCustom: boolean;
}

const NODE_W = 204;
const NODE_H = 74;

function truncateLabel(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

function computeAutoLayout(nodes: MapNode[]): Record<string, { x: number; y: number }> {
  const pos: Record<string, { x: number; y: number }> = {};
  const cx = 540;
  const cy = 340;

  const chars = nodes.filter((n) => n.kind === 'character');
  const stories = nodes.filter((n) => n.kind === 'storyline');
  const lores = nodes.filter((n) => n.kind === 'lore');

  // Place characters in an inner circle, storylines top/bottom arcs, lore in outer ring
  chars.forEach((n, idx) => {
    const angle = (idx / Math.max(1, chars.length)) * Math.PI * 2 - Math.PI / 2;
    const rx = chars.length <= 2 ? 170 : Math.min(260, 140 + chars.length * 16);
    const ry = chars.length <= 2 ? 80 : Math.min(185, 110 + chars.length * 12);
    pos[n.nodeId] = {
      x: Math.round(cx + Math.cos(angle) * rx),
      y: Math.round(cy + Math.sin(angle) * ry),
    };
  });

  lores.forEach((n, idx) => {
    const angle = (idx / Math.max(1, lores.length)) * Math.PI * 2 - Math.PI / 4;
    const rx = Math.min(440, 310 + lores.length * 12);
    const ry = Math.min(290, 220 + lores.length * 10);
    pos[n.nodeId] = {
      x: Math.round(cx + Math.cos(angle) * rx),
      y: Math.round(cy + Math.sin(angle) * ry),
    };
  });

  stories.forEach((n, idx) => {
    const spacing = 240;
    const totalW = (stories.length - 1) * spacing;
    pos[n.nodeId] = {
      x: Math.round(cx - totalW / 2 + idx * spacing),
      y: 72,
    };
  });

  return pos;
}

export const WorldMapPage: React.FC<WorldMapPageProps> = ({
  characters,
  lore,
  storylines,
  storyMaps,
  storyWorlds = [],
  activeStoryId = 'all',
  onSaveStoryMap,
  onDeleteStoryMap,
  onNavigate,
  onStartRoleplayFromNode,
}) => {
  const [activeMapId, setActiveMapId] = useState<string>(() => storyMaps[0]?.id || 'all_archive');
  const [typeFilter, setTypeFilter] = useState<'all' | NodeKind>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [confirmDeleteMap, setConfirmDeleteMap] = useState(false);

  // Pan & zoom state
  const [zoom, setZoom] = useState(0.95);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});

  // Custom link creation inside selected node inspector
  const [linkTargetId, setLinkTargetId] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [savingMapUpdate, setSavingMapUpdate] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Create / Edit Story Map Modal
  const [mapModal, setMapModal] = useState<{
    isNew: boolean;
    id: string;
    title: string;
    description: string;
    storylineId: string;
    storyId: string;
    characterIds: string[];
    loreIds: string[];
    storylineIds: string[];
    customLinks: StoryMapLink[];
    nodePositions: StoryMapNodePos[];
  } | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragStateRef = useRef<{
    kind: 'pan' | 'node';
    nodeId?: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const latestPositionsRef = useRef<Record<string, { x: number; y: number }>>({});

  useEffect(() => {
    if (activeMapId !== 'all_archive' && !storyMaps.some((m) => m.id === activeMapId)) {
      setActiveMapId(storyMaps[0]?.id || 'all_archive');
    }
  }, [storyMaps, activeMapId]);

  const activeStoryMap = useMemo(
    () => (activeMapId === 'all_archive' ? null : storyMaps.find((m) => m.id === activeMapId) || null),
    [activeMapId, storyMaps],
  );

  // Build nodes strictly scoped to the selected story map (or entire archive in All Archive mode)
  const scopedNodes = useMemo<MapNode[]>(() => {
    const allowedCharSet = activeStoryMap ? new Set(activeStoryMap.characterIds || []) : null;
    const allowedLoreSet = activeStoryMap ? new Set(activeStoryMap.loreIds || []) : null;
    const allowedStorySet = activeStoryMap ? new Set(activeStoryMap.storylineIds || []) : null;

    const list: MapNode[] = [];
    for (const c of characters) {
      if (allowedCharSet && !allowedCharSet.has(c.id)) continue;
      list.push({
        nodeId: `char:${c.id}`,
        rawId: c.id,
        kind: 'character',
        title: c.fullName,
        subtitle: c.classification || 'Character',
        description: c.personality || c.backstory || c.appearance || '',
        imageUrl: sanitizeImageSrc(c.imageUrl),
        continuityLabel: c.age ? `Age ${c.age}` : 'Character',
      });
    }
    for (const l of lore) {
      if (allowedLoreSet && !allowedLoreSet.has(l.id)) continue;
      list.push({
        nodeId: `lore:${l.id}`,
        rawId: l.id,
        kind: 'lore',
        title: l.title,
        subtitle: l.category || 'Lore',
        description: l.description || l.additionalNotes || '',
        imageUrl: sanitizeImageSrc(l.imageUrl),
        continuityLabel: l.isCanon ? 'Canon' : 'Non-Canon',
      });
    }
    for (const s of storylines) {
      if (allowedStorySet && !allowedStorySet.has(s.id)) continue;
      list.push({
        nodeId: `story:${s.id}`,
        rawId: s.id,
        kind: 'storyline',
        title: s.title,
        subtitle: s.kind,
        description: s.summary || s.content || '',
        imageUrl: '',
        continuityLabel: s.continuity === 'canon' ? 'Canon' : 'Non-Canon',
      });
    }
    return list;
  }, [activeStoryMap, characters, lore, storylines]);

  // Synchronize layout positions whenever active map or scoped nodes change
  useEffect(() => {
    const auto = computeAutoLayout(scopedNodes);
    const savedPos = new Map<string, { x: number; y: number }>();
    if (activeStoryMap?.nodePositions) {
      for (const p of activeStoryMap.nodePositions) {
        savedPos.set(p.nodeId, { x: p.x, y: p.y });
      }
    }
    const merged: Record<string, { x: number; y: number }> = {};
    for (const n of scopedNodes) {
      merged[n.nodeId] = savedPos.get(n.nodeId) || auto[n.nodeId] || { x: 520, y: 320 };
    }
    latestPositionsRef.current = merged;
    setPositions(merged);
    setSelectedNodeId(null);
    setLinkTargetId('');
    setLinkLabel('');
  }, [activeMapId, scopedNodes.map((n) => n.nodeId).join('|')]);

  // Build automatic + custom edges strictly between nodes inside this map
  const allEdges = useMemo<MapEdge[]>(() => {
    const nodeIds = new Set(scopedNodes.map((n) => n.nodeId));
    const edges: MapEdge[] = [];
    const seenPairs = new Set<string>();

    const pushEdge = (edge: MapEdge) => {
      if (!nodeIds.has(edge.fromId) || !nodeIds.has(edge.toId) || edge.fromId === edge.toId) return;
      const pairKey = [edge.fromId, edge.toId].sort().join('<>') + '::' + edge.label;
      if (seenPairs.has(pairKey)) return;
      seenPairs.add(pairKey);
      edges.push(edge);
    };

    // Custom edges saved specifically on this StoryMap
    if (activeStoryMap?.customLinks) {
      for (const link of activeStoryMap.customLinks) {
        pushEdge({
          id: link.id,
          fromId: link.fromId,
          toId: link.toId,
          label: link.label,
          isCustom: true,
        });
      }
    }

    // Automatic archive cross-references within this map
    for (const l of lore) {
      const loreNodeId = `lore:${l.id}`;
      if (!nodeIds.has(loreNodeId)) continue;
      for (const cid of l.relatedCharacterIds || []) {
        pushEdge({
          id: `auto-${loreNodeId}-char:${cid}`,
          fromId: loreNodeId,
          toId: `char:${cid}`,
          label: l.category || 'Lore Link',
          isCustom: false,
        });
      }
      for (const locId of l.relatedLocationIds || []) {
        pushEdge({
          id: `auto-${loreNodeId}-loc:${locId}`,
          fromId: loreNodeId,
          toId: `lore:${locId}`,
          label: 'Located In',
          isCustom: false,
        });
      }
      for (const relLoreId of l.relatedLoreIds || []) {
        pushEdge({
          id: `auto-${loreNodeId}-lore:${relLoreId}`,
          fromId: loreNodeId,
          toId: `lore:${relLoreId}`,
          label: 'Connected Lore',
          isCustom: false,
        });
      }
    }

    for (const s of storylines) {
      const storyNodeId = `story:${s.id}`;
      if (!nodeIds.has(storyNodeId)) continue;
      for (const cid of s.referencedCharacterIds || []) {
        pushEdge({
          id: `auto-${storyNodeId}-char:${cid}`,
          fromId: storyNodeId,
          toId: `char:${cid}`,
          label: s.kind,
          isCustom: false,
        });
      }
      for (const lid of s.referencedLoreIds || []) {
        pushEdge({
          id: `auto-${storyNodeId}-lore:${lid}`,
          fromId: storyNodeId,
          toId: `lore:${lid}`,
          label: 'Featured Lore',
          isCustom: false,
        });
      }
      if (s.parentStorylineId) {
        pushEdge({
          id: `auto-${storyNodeId}-parent:${s.parentStorylineId}`,
          fromId: storyNodeId,
          toId: `story:${s.parentStorylineId}`,
          label: 'Arc Link',
          isCustom: false,
        });
      }
    }

    // Subtle character-to-character relationship mention links (strictly among characters in this map)
    const scopedChars = characters.filter((c) => nodeIds.has(`char:${c.id}`));
    for (const cA of scopedChars) {
      const relText = `${cA.relationships || ''} ${cA.backstory || ''}`.toLowerCase();
      if (!relText.trim()) continue;
      for (const cB of scopedChars) {
        if (cA.id === cB.id) continue;
        const firstName = cB.fullName.split(',')[0].trim().split(' ')[0]?.toLowerCase() || '';
        const fullLower = cB.fullName.split(',')[0].trim().toLowerCase();
        if (
          (fullLower.length >= 3 && relText.includes(fullLower)) ||
          (firstName.length >= 4 && new RegExp(`\\b${firstName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(relText))
        ) {
          pushEdge({
            id: `auto-rel-char:${cA.id}-char:${cB.id}`,
            fromId: `char:${cA.id}`,
            toId: `char:${cB.id}`,
            label: 'Character Tie',
            isCustom: false,
          });
        }
      }
    }

    return edges;
  }, [scopedNodes, activeStoryMap, lore, storylines, characters]);

  const visibleNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedNodes.filter((n) => {
      if (typeFilter !== 'all' && n.kind !== typeFilter) return false;
      if (!q) return true;
      return `${n.title} ${n.subtitle} ${n.description}`.toLowerCase().includes(q);
    });
  }, [scopedNodes, typeFilter, searchQuery]);

  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((n) => n.nodeId)), [visibleNodes]);

  const visibleEdges = useMemo(
    () => allEdges.filter((e) => visibleNodeIds.has(e.fromId) && visibleNodeIds.has(e.toId)),
    [allEdges, visibleNodeIds],
  );

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.08 : -0.08;
      setZoom((z) => Math.max(0.45, Math.min(1.8, Number((z + delta).toFixed(2)))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [visibleNodes.length]);

  const connectedToSelected = useMemo(() => {
    if (!selectedNodeId) return null;
    const set = new Set<string>([selectedNodeId]);
    for (const e of visibleEdges) {
      if (e.fromId === selectedNodeId) set.add(e.toId);
      if (e.toId === selectedNodeId) set.add(e.fromId);
    }
    return set;
  }, [selectedNodeId, visibleEdges]);

  const selectedNode = useMemo(
    () => scopedNodes.find((n) => n.nodeId === selectedNodeId) || null,
    [scopedNodes, selectedNodeId],
  );

  const selectedNodeEdges = useMemo(() => {
    if (!selectedNode) return [];
    return allEdges.filter((e) => e.fromId === selectedNode.nodeId || e.toId === selectedNode.nodeId);
  }, [allEdges, selectedNode]);

  function openNewMapModal() {
    const preselectedStoryId = activeStoryId && activeStoryId !== 'all' ? activeStoryId : '';
    setMapModal({
      isNew: true,
      id: makeId('map'),
      title: '',
      description: '',
      storylineId: '',
      storyId: preselectedStoryId,
      characterIds: preselectedStoryId ? characters.map((c) => c.id) : [],
      loreIds: preselectedStoryId ? lore.map((l) => l.id) : [],
      storylineIds: preselectedStoryId ? storylines.map((s) => s.id) : [],
      customLinks: [],
      nodePositions: [],
    });
  }

  function openEditMapModal() {
    if (!activeStoryMap) return;
    setMapModal({
      isNew: false,
      id: activeStoryMap.id,
      title: activeStoryMap.title,
      description: activeStoryMap.description || '',
      storylineId: activeStoryMap.storylineId || '',
      storyId: activeStoryMap.storyId || '',
      characterIds: [...(activeStoryMap.characterIds || [])],
      loreIds: [...(activeStoryMap.loreIds || [])],
      storylineIds: [...(activeStoryMap.storylineIds || [])],
      customLinks: [...(activeStoryMap.customLinks || [])],
      nodePositions: [...(activeStoryMap.nodePositions || [])],
    });
  }

  function handlePrefillFromStoryline(storylineId: string) {
    if (!mapModal) return;
    if (!storylineId) {
      setMapModal({ ...mapModal, storylineId: '' });
      return;
    }
    const story = storylines.find((s) => s.id === storylineId);
    if (!story) return;

    const charIds = Array.from(
      new Set([...(mapModal.characterIds || []), ...(story.referencedCharacterIds || [])]),
    );
    const loreIds = Array.from(
      new Set([...(mapModal.loreIds || []), ...(story.referencedLoreIds || [])]),
    );
    const storyIds = Array.from(new Set([...(mapModal.storylineIds || []), story.id]));

    setMapModal({
      ...mapModal,
      storylineId,
      title: mapModal.title.trim() ? mapModal.title : `${story.title} Map`,
      characterIds: charIds,
      loreIds,
      storylineIds: storyIds,
    });
  }

  async function handleSaveMapModal(e: React.FormEvent) {
    e.preventDefault();
    if (!mapModal || !mapModal.title.trim()) return;
    setSavingMapUpdate(true);
    setErrorMsg('');
    try {
      await onSaveStoryMap(
        {
          id: mapModal.id,
          title: mapModal.title.trim(),
          description: mapModal.description.trim(),
          storylineId: mapModal.storylineId,
          storyId: mapModal.storyId,
          characterIds: mapModal.characterIds,
          loreIds: mapModal.loreIds,
          storylineIds: mapModal.storylineIds,
          customLinks: mapModal.customLinks,
          nodePositions: mapModal.nodePositions,
        },
        mapModal.isNew,
      );
      setActiveMapId(mapModal.id);
      setMapModal(null);
      setStatusNotice('Story map saved.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save story map.');
    } finally {
      setSavingMapUpdate(false);
    }
  }

  async function handleDeleteCurrentMap() {
    if (!activeStoryMap) return;
    setSavingMapUpdate(true);
    try {
      await onDeleteStoryMap(activeStoryMap.id);
      setConfirmDeleteMap(false);
      setActiveMapId('all_archive');
      setStatusNotice('');
    } finally {
      setSavingMapUpdate(false);
    }
  }

  async function persistPositionsForActiveMap(nextPositions: Record<string, { x: number; y: number }>) {
    if (!activeStoryMap) return;
    const nodePositions: StoryMapNodePos[] = Object.entries(nextPositions).map(([nodeId, pt]) => ({
      nodeId,
      x: Math.round(pt.x),
      y: Math.round(pt.y),
    }));
    await onSaveStoryMap(
      {
        ...activeStoryMap,
        nodePositions,
      },
      false,
    );
    setStatusNotice('Layout saved.');
  }

  async function handleAutoArrange() {
    const arranged = computeAutoLayout(scopedNodes);
    latestPositionsRef.current = arranged;
    setPositions(arranged);
    setPan({ x: 0, y: 0 });
    setZoom(0.92);
    if (activeStoryMap) {
      await persistPositionsForActiveMap(arranged);
    }
  }

  async function handleAddCustomLink(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStoryMap || !selectedNode || !linkTargetId || !linkLabel.trim()) return;
    const nextLink: StoryMapLink = {
      id: makeId('link'),
      fromId: selectedNode.nodeId,
      toId: linkTargetId,
      label: linkLabel.trim(),
    };
    setSavingMapUpdate(true);
    setErrorMsg('');
    try {
      await onSaveStoryMap(
        {
          ...activeStoryMap,
          customLinks: [...(activeStoryMap.customLinks || []), nextLink],
        },
        false,
      );
      setLinkTargetId('');
      setLinkLabel('');
      setStatusNotice('Connection added to this story map.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add link.');
    } finally {
      setSavingMapUpdate(false);
    }
  }

  async function handleRemoveCustomLink(linkId: string) {
    if (!activeStoryMap) return;
    setSavingMapUpdate(true);
    try {
      await onSaveStoryMap(
        {
          ...activeStoryMap,
          customLinks: (activeStoryMap.customLinks || []).filter((l) => l.id !== linkId),
        },
        false,
      );
    } finally {
      setSavingMapUpdate(false);
    }
  }

  function handleSvgPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    dragStateRef.current = {
      kind: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: pan.x,
      origY: pan.y,
      moved: false,
    };
  }

  function handleNodePointerDown(e: React.PointerEvent<SVGGElement>, nodeId: string) {
    e.stopPropagation();
    const cur = positions[nodeId] || { x: 400, y: 300 };
    dragStateRef.current = {
      kind: 'node',
      nodeId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: cur.x,
      origY: cur.y,
      moved: false,
    };
  }

  function handleSvgPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const drag = dragStateRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true;
    }

    if (drag.kind === 'pan') {
      setPan({ x: drag.origX + dx, y: drag.origY + dy });
    } else if (drag.kind === 'node' && drag.nodeId) {
      const targetId = drag.nodeId;
      const nextX = drag.origX + dx / zoom;
      const nextY = drag.origY + dy / zoom;
      setPositions((prev) => {
        const updated = {
          ...prev,
          [targetId]: { x: nextX, y: nextY },
        };
        latestPositionsRef.current = updated;
        return updated;
      });
    }
  }

  async function handleSvgPointerUp() {
    const drag = dragStateRef.current;
    dragStateRef.current = null;
    if (!drag) return;

    if (drag.kind === 'node' && drag.nodeId) {
      if (!drag.moved) {
        setSelectedNodeId((cur) => (cur === drag.nodeId ? null : drag.nodeId!));
      } else if (activeStoryMap) {
        await persistPositionsForActiveMap(latestPositionsRef.current);
      }
    } else if (drag.kind === 'pan' && !drag.moved) {
      setSelectedNodeId(null);
    }
  }

  const nodeKindColor = (kind: NodeKind) => {
    if (kind === 'character') return '#C6A15B';
    if (kind === 'lore') return '#9B75D6';
    return '#4BA38B';
  };

  return (
    <div className="max-w-[1440px] mx-auto space-y-5">
      {/* Page Header & Story Map Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#1D1924] dark:text-[#F2ECE2]">
            Story Relationship &amp; Lore Maps
          </h1>
          <p className="text-sm text-[#544B61] dark:text-[#ABA1B8]">
            Keep separate visual webs for each story or genre—Victorian mystery, modern romcom, or
            high fantasy—with custom relationship links and drag-and-drop layouts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeMapId}
            onChange={(e) => setActiveMapId(e.target.value)}
            aria-label="Select active story map"
            className="px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-sm font-medium min-w-[210px]"
          >
            {storyMaps.map((m) => (
              <option key={m.id} value={m.id}>
                Story Map: {m.title}
              </option>
            ))}
            <option value="all_archive">All Archive Overview (Everything)</option>
          </select>

          <button
            type="button"
            onClick={openNewMapModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold hover:bg-[#D5B26E] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>New Story Map</span>
          </button>

          {activeStoryMap && (
            <>
              <button
                type="button"
                onClick={openEditMapModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-xs font-medium hover:border-[#C6A15B] cursor-pointer whitespace-nowrap"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#C6A15B]" />
                <span>Edit Cast &amp; Lore</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteMap((v) => !v)}
                aria-label="Delete active story map"
                className="p-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-[#7B7188] hover:text-red-500 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {confirmDeleteMap && activeStoryMap && (
        <div className="p-3.5 rounded-xl border border-red-500/40 bg-red-950/15 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-red-400">
            Delete story map &ldquo;{activeStoryMap.title}&rdquo;? Your characters, lore, and
            storylines remain untouched.
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmDeleteMap(false)}
              className="px-3 py-1 rounded border border-[#3E324D] text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingMapUpdate}
              onClick={handleDeleteCurrentMap}
              className="px-3 py-1 rounded bg-red-600 text-white text-xs font-semibold cursor-pointer"
            >
              Delete Map
            </button>
          </div>
        </div>
      )}

      {!activeStoryMap && storyMaps.length === 0 && (
        <div className="p-4 rounded-xl border border-[#C6A15B]/40 bg-[#FAF8F4] dark:bg-[#17121E] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Network className="w-5 h-5 text-[#C6A15B] shrink-0" />
            <p className="text-xs text-[#544B61] dark:text-[#ABA1B8]">
              Currently viewing <strong>All Archive Overview</strong>. Create dedicated Story Maps
              (for example, <em>Victorian RP</em> and <em>Modern Romcom</em>) so each story has its
              own separate characters, lore, and relationship web.
            </p>
          </div>
          <button
            type="button"
            onClick={openNewMapModal}
            className="px-3.5 py-1.5 rounded-lg bg-[#C6A15B] text-[#140F1A] text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Create First Story Map
          </button>
        </div>
      )}

      {/* Filter & Canvas Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EAE4D9] dark:bg-[#17121E] border border-[#DDD6C9] dark:border-[#32283E]">
            {(
              [
                ['all', 'All Nodes'],
                ['character', 'Characters'],
                ['lore', 'Lore'],
                ['storyline', 'Storylines'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setTypeFilter(val)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                  typeFilter === val
                    ? 'bg-white dark:bg-[#2A2036] text-[#1D1924] dark:text-[#E8D5B5]'
                    : 'text-[#544B61] dark:text-[#ABA1B8]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#7B7188] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter nodes…"
              className="pl-8 pr-3 py-1.5 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-xs w-44"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {statusNotice && (
            <span className="text-xs text-emerald-500 font-medium">{statusNotice}</span>
          )}
          {errorMsg && <span className="text-xs text-red-400">{errorMsg}</span>}

          <button
            type="button"
            onClick={handleAutoArrange}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] text-xs font-medium hover:border-[#C6A15B] cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#C6A15B]" />
            <span>Auto-Arrange</span>
          </button>

          <div className="flex items-center rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E]">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out"
              className="p-1.5 text-[#544B61] dark:text-[#ABA1B8] hover:text-[#C6A15B] cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 font-mono-tabular text-[11px] text-[#7B7188]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in"
              className="p-1.5 text-[#544B61] dark:text-[#ABA1B8] hover:text-[#C6A15B] cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPan({ x: 0, y: 0 });
                setZoom(0.95);
              }}
              aria-label="Reset camera view"
              title="Reset view"
              className="p-1.5 border-l border-[#DDD6C9] dark:border-[#32283E] text-[#544B61] dark:text-[#ABA1B8] hover:text-[#C6A15B] cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Map Stage + Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div
          className={`${
            selectedNode ? 'lg:col-span-8' : 'lg:col-span-12'
          } relative h-[620px] rounded-2xl border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#110D17] overflow-hidden select-none`}
        >
          {visibleNodes.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-3">
              <Network className="w-8 h-8 text-[#C6A15B]" />
              <p className="font-display text-2xl text-[#1D1924] dark:text-[#E8D5B5]">
                {activeStoryMap ? `${activeStoryMap.title} Has No Nodes Selected` : 'Empty Archive'}
              </p>
              <p className="text-sm text-[#7B7188] dark:text-[#8E849C] max-w-md">
                {activeStoryMap
                  ? 'Click "Edit Cast & Lore" above to choose which characters, lore, and storylines appear on this story map.'
                  : 'Create characters, lore entries, or storylines to see their connection web.'}
              </p>
              {activeStoryMap && (
                <button
                  type="button"
                  onClick={openEditMapModal}
                  className="px-4 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-xs font-semibold cursor-pointer"
                >
                  Choose Cast &amp; Lore
                </button>
              )}
            </div>
          ) : (
            <svg
              ref={svgRef}
              onPointerDown={handleSvgPointerDown}
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
            >
              <defs>
                <pattern id="archive-dot-grid" width="28" height="28" patternUnits="userSpaceOnUse">
                  <circle cx="2" cy="2" r="1" className="fill-[#D4CCC0] dark:fill-[#2B2237]" />
                </pattern>
              </defs>

              <rect width="100%" height="100%" fill="url(#archive-dot-grid)" />

              <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                {/* Edges Layer */}
                {visibleEdges.map((edge) => {
                  const p1 = positions[edge.fromId];
                  const p2 = positions[edge.toId];
                  if (!p1 || !p2) return null;

                  const isHighlighted =
                    !connectedToSelected ||
                    edge.fromId === selectedNodeId ||
                    edge.toId === selectedNodeId;

                  const mx = (p1.x + p2.x) / 2;
                  const my = (p1.y + p2.y) / 2;
                  const dx = p2.x - p1.x;
                  const dy = p2.y - p1.y;
                  const curveOffset = Math.min(48, Math.hypot(dx, dy) * 0.14);
                  const nx = -dy / (Math.hypot(dx, dy) || 1);
                  const ny = dx / (Math.hypot(dx, dy) || 1);
                  const cx = mx + nx * curveOffset;
                  const cy = my + ny * curveOffset;
                  const labelX = (p1.x + 2 * cx + p2.x) / 4;
                  const labelY = (p1.y + 2 * cy + p2.y) / 4;

                  return (
                    <g key={edge.id} opacity={isHighlighted ? 1 : 0.16}>
                      <path
                        d={`M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`}
                        fill="none"
                        stroke={edge.isCustom ? '#C6A15B' : '#7B6D94'}
                        strokeWidth={edge.isCustom ? 2.2 : 1.5}
                        strokeDasharray={edge.isCustom ? undefined : '5 4'}
                      />
                      {(edge.isCustom ||
                        (selectedNodeId &&
                          (edge.fromId === selectedNodeId || edge.toId === selectedNodeId))) && (
                        <g transform={`translate(${labelX}, ${labelY})`}>
                          <rect
                            x={-54}
                            y={-10}
                            width={108}
                            height={20}
                            rx={5}
                            className="fill-white dark:fill-[#1A1424] stroke-[#DDD6C9] dark:stroke-[#382D47]"
                          />
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            fontSize={10}
                            className="fill-[#544B61] dark:fill-[#E8D5B5] font-medium"
                          >
                            {truncateLabel(edge.label, 18)}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

                {/* Nodes Layer */}
                {visibleNodes.map((node) => {
                  const pt = positions[node.nodeId];
                  if (!pt) return null;
                  const isSelected = selectedNodeId === node.nodeId;
                  const isConnected = !connectedToSelected || connectedToSelected.has(node.nodeId);
                  const accent = nodeKindColor(node.kind);

                  return (
                    <g
                      key={node.nodeId}
                      transform={`translate(${pt.x - NODE_W / 2}, ${pt.y - NODE_H / 2})`}
                      onPointerDown={(e) => handleNodePointerDown(e, node.nodeId)}
                      opacity={isConnected ? 1 : 0.25}
                      className="cursor-pointer"
                    >
                      <rect
                        width={NODE_W}
                        height={NODE_H}
                        rx={12}
                        className={
                          isSelected
                            ? 'fill-white dark:fill-[#21192D] stroke-[#C6A15B]'
                            : 'fill-white dark:fill-[#17121E] stroke-[#DDD6C9] dark:stroke-[#352B44]'
                        }
                        strokeWidth={isSelected ? 2.4 : 1.3}
                      />

                      {/* Subtle top kind bar */}
                      <rect x={14} y={0} width={56} height={3} rx={1.5} fill={accent} />

                      {/* Node avatar / monogram */}
                      <defs>
                        <clipPath id={`clip-${node.nodeId.replace(/[^a-zA-Z0-9_-]/g, '_')}`}>
                          <rect x={12} y={14} width={44} height={44} rx={8} />
                        </clipPath>
                      </defs>

                      <rect
                        x={12}
                        y={14}
                        width={44}
                        height={44}
                        rx={8}
                        className="fill-[#EDE7DC] dark:fill-[#241C30]"
                      />
                      {node.imageUrl ? (
                        <image
                          href={node.imageUrl}
                          x={12}
                          y={14}
                          width={44}
                          height={44}
                          preserveAspectRatio="xMidYMid slice"
                          clipPath={`url(#clip-${node.nodeId.replace(/[^a-zA-Z0-9_-]/g, '_')})`}
                        />
                      ) : (
                        <text
                          x={34}
                          y={36}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={17}
                          fontWeight={600}
                          fill={accent}
                        >
                          {node.title.charAt(0).toUpperCase()}
                        </text>
                      )}

                      <text
                        x={66}
                        y={28}
                        fontSize={12.5}
                        fontWeight={600}
                        className="fill-[#1D1924] dark:fill-[#F2ECE2]"
                      >
                        {truncateLabel(node.title.split(',')[0], 18)}
                      </text>
                      <text
                        x={66}
                        y={45}
                        fontSize={10.5}
                        className="fill-[#7B7188] dark:fill-[#ABA1B8]"
                      >
                        {truncateLabel(node.subtitle, 20)}
                      </text>
                      <text x={66} y={60} fontSize={9.5} fill={accent} fontWeight={600}>
                        {node.kind === 'character'
                          ? 'Character'
                          : node.kind === 'lore'
                            ? `Lore · ${node.continuityLabel}`
                            : `Story · ${node.continuityLabel}`}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
          )}

          {/* Bottom Legend Bar */}
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7B7188] dark:text-[#ABA1B8]">
            <div className="px-3 py-1.5 rounded-lg bg-white/90 dark:bg-[#17121E]/90 border border-[#DDD6C9] dark:border-[#32283E] flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#C6A15B] inline-block" />
                Character
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#9B75D6] inline-block" />
                Lore
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#4BA38B] inline-block" />
                Storyline
              </span>
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-white/90 dark:bg-[#17121E]/90 border border-[#DDD6C9] dark:border-[#32283E]">
              Drag nodes to arrange · Drag background to pan · Scroll to zoom
            </div>
          </div>
        </div>

        {/* Selected Node Inspector */}
        {selectedNode && (
          <div className="lg:col-span-4 rounded-2xl border border-[#DDD6C9] dark:border-[#32283E] bg-white dark:bg-[#17121E] p-5 space-y-4 max-h-[620px] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#EAE4D9] dark:border-[#2C2338]">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8F6A28] dark:text-[#C6A15B]">
                  {selectedNode.kind} · {selectedNode.subtitle}
                </p>
                <h2 className="font-display text-2xl font-semibold text-[#1D1924] dark:text-[#F2ECE2] truncate">
                  {selectedNode.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                className="p-1 text-[#7B7188] hover:text-[#EDE8F0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedNode.description && (
              <p className="text-xs text-[#544B61] dark:text-[#D0C7DC] leading-relaxed line-clamp-5">
                {selectedNode.description}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  onNavigate(
                    selectedNode.kind === 'character'
                      ? 'characters'
                      : selectedNode.kind === 'lore'
                        ? 'lore'
                        : 'storyline',
                    selectedNode.rawId,
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-xs font-medium hover:border-[#C6A15B] cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#C6A15B]" />
                <span>Open in Archive</span>
              </button>

              {(selectedNode.kind === 'character' || selectedNode.kind === 'storyline') && (
                <button
                  type="button"
                  onClick={() =>
                    onStartRoleplayFromNode(
                      selectedNode.kind === 'character' ? 'character' : 'storyline',
                      selectedNode.rawId,
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C6A15B] text-[#140F1A] text-xs font-semibold hover:bg-[#D5B26E] cursor-pointer"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  <span>Start Roleplay</span>
                </button>
              )}
            </div>

            {/* Connections List */}
            <div className="pt-3 border-t border-[#EAE4D9] dark:border-[#2C2338] space-y-2.5">
              <h3 className="text-xs font-semibold tracking-wider text-[#8F6A28] dark:text-[#C6A15B]">
                Connections in This Map ({selectedNodeEdges.length})
              </h3>
              {selectedNodeEdges.length === 0 ? (
                <p className="text-xs text-[#7B7188] dark:text-[#8E849C]">
                  No connections drawn to other nodes in this story yet.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {selectedNodeEdges.map((edge) => {
                    const otherId =
                      edge.fromId === selectedNode.nodeId ? edge.toId : edge.fromId;
                    const otherNode = scopedNodes.find((n) => n.nodeId === otherId);
                    if (!otherNode) return null;
                    return (
                      <div
                        key={edge.id}
                        className="p-2.5 rounded-lg bg-[#FAF8F4] dark:bg-[#120E18] border border-[#EAE4D9] dark:border-[#282033] flex items-center justify-between gap-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(otherNode.nodeId)}
                          className="text-left min-w-0 flex-1 cursor-pointer hover:text-[#C6A15B]"
                        >
                          <p className="font-medium truncate">{otherNode.title.split(',')[0]}</p>
                          <p className="text-[11px] text-[#7B7188] dark:text-[#8E849C] truncate">
                            {edge.label} {edge.isCustom ? '· Custom Link' : '· Archive Link'}
                          </p>
                        </button>
                        {edge.isCustom && activeStoryMap && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCustomLink(edge.id)}
                            aria-label="Remove custom link"
                            className="p-1 text-[#7B7188] hover:text-red-500 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Add Custom Relationship Link (Available inside Saved Story Maps) */}
            {activeStoryMap ? (
              <form
                onSubmit={handleAddCustomLink}
                className="pt-3 border-t border-[#EAE4D9] dark:border-[#2C2338] space-y-2.5"
              >
                <div className="flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#C6A15B]" />
                  <h3 className="text-xs font-semibold tracking-wider text-[#8F6A28] dark:text-[#C6A15B]">
                    Add Custom Relationship
                  </h3>
                </div>
                <select
                  value={linkTargetId}
                  onChange={(e) => setLinkTargetId(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-xs"
                >
                  <option value="">Connect to node in this story…</option>
                  {scopedNodes
                    .filter((n) => n.nodeId !== selectedNode.nodeId)
                    .map((n) => (
                      <option key={n.nodeId} value={n.nodeId}>
                        [{n.kind}] {n.title.split(',')[0]}
                      </option>
                    ))}
                </select>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={linkLabel}
                    onChange={(e) => setLinkLabel(e.target.value)}
                    placeholder="e.g., Secret Rivals, Fake Dating, Faction…"
                    className="flex-1 px-3 py-1.5 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-xs"
                  />
                  <button
                    type="submit"
                    disabled={savingMapUpdate || !linkTargetId || !linkLabel.trim()}
                    className="px-3 py-1.5 rounded-lg bg-[#C6A15B] text-[#140F1A] text-xs font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    Connect
                  </button>
                </div>
              </form>
            ) : (
              <p className="pt-3 border-t border-[#EAE4D9] dark:border-[#2C2338] text-[11px] text-[#7B7188] dark:text-[#8E849C]">
                Create or open a dedicated Story Map to add custom relationship labels and save node
                positions for that story.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Create / Edit Story Map Modal */}
      {mapModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="max-w-2xl w-full max-h-[90vh] overflow-y-auto rounded-2xl border border-[#32283E] bg-white dark:bg-[#17121E] p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[#EAE4D9] dark:border-[#2C2338] pb-3">
              <h2 className="font-display text-2xl font-semibold text-[#1D1924] dark:text-[#E8D5B5]">
                {mapModal.isNew ? 'Create Separate Story Map' : `Edit "${mapModal.title}"`}
              </h2>
              <button
                type="button"
                onClick={() => setMapModal(null)}
                className="p-1.5 rounded-lg text-[#7B7188] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMapModal} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">Story Map Name *</label>
                  <input
                    type="text"
                    required
                    value={mapModal.title}
                    onChange={(e) => setMapModal({ ...mapModal, title: e.target.value })}
                    placeholder="e.g., Victorian Gaslight RP or Modern Romcom"
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">
                    Auto-Select Cast &amp; Lore from an Existing Storyline (Optional)
                  </label>
                  <select
                    value={mapModal.storylineId}
                    onChange={(e) => handlePrefillFromStoryline(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  >
                    <option value="">Choose entries manually below…</option>
                    {storylines.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} ({s.continuity})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">Story Note (Optional)</label>
                  <input
                    type="text"
                    value={mapModal.description}
                    onChange={(e) => setMapModal({ ...mapModal, description: e.target.value })}
                    placeholder="Short reminder of this world or setting…"
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                  />
                </div>

                {storyWorlds.length > 0 && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium mb-1">
                      Story / Universe Workspace
                    </label>
                    <select
                      value={mapModal.storyId}
                      onChange={(e) => setMapModal({ ...mapModal, storyId: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] bg-[#FAF8F4] dark:bg-[#120E18] text-sm"
                    >
                      <option value="">Unassigned (All Stories)</option>
                      {storyWorlds.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Scoped Characters */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                  Characters in This Story ({mapModal.characterIds.length} selected)
                </label>
                <div className="max-h-32 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                  {characters.map((c) => {
                    const checked = mapModal.characterIds.includes(c.id);
                    return (
                      <label key={c.id} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setMapModal({
                              ...mapModal,
                              characterIds: checked
                                ? mapModal.characterIds.filter((x) => x !== c.id)
                                : [...mapModal.characterIds, c.id],
                            })
                          }
                          className="accent-[#C6A15B]"
                        />
                        <span className="truncate">{c.fullName}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Scoped Lore */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                  Lore &amp; Locations in This Story ({mapModal.loreIds.length} selected)
                </label>
                <div className="max-h-32 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                  {lore.map((l) => {
                    const checked = mapModal.loreIds.includes(l.id);
                    return (
                      <label key={l.id} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setMapModal({
                              ...mapModal,
                              loreIds: checked
                                ? mapModal.loreIds.filter((x) => x !== l.id)
                                : [...mapModal.loreIds, l.id],
                            })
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

              {/* Scoped Storylines */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#8F6A28] dark:text-[#C6A15B]">
                  Storylines &amp; Arcs in This Story ({mapModal.storylineIds.length} selected)
                </label>
                <div className="max-h-28 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                  {storylines.map((s) => {
                    const checked = mapModal.storylineIds.includes(s.id);
                    return (
                      <label key={s.id} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setMapModal({
                              ...mapModal,
                              storylineIds: checked
                                ? mapModal.storylineIds.filter((x) => x !== s.id)
                                : [...mapModal.storylineIds, s.id],
                            })
                          }
                          className="accent-[#C6A15B]"
                        />
                        <span className="truncate">{s.title}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-[#EAE4D9] dark:border-[#2C2338]">
                <button
                  type="button"
                  onClick={() => setMapModal(null)}
                  className="px-4 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingMapUpdate || !mapModal.title.trim()}
                  className="px-5 py-2 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold hover:bg-[#D5B26E] disabled:opacity-50 cursor-pointer"
                >
                  {savingMapUpdate ? 'Saving…' : mapModal.isNew ? 'Create Map' : 'Save Map'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
