import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Send,
  Trash2,
  Undo2,
  Users,
  X,
} from 'lucide-react';
import { ApiError, apiParseGuests, fileToJpegBase64 } from '../api.ts';
import type { GuestGroup, GuestSide, VipTier } from '@shared/schema.ts';

interface SpeechRecognitionResultLike {
  results: ArrayLike<{ 0: { transcript: string } }>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionResultLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface GuestGraphScreenProps {
  groups: GuestGroup[];
  hallCapacity: number;
  onAppendGroups: (incoming: GuestGroup[]) => GuestGroup[];
  onUpdateGroup: (group: GuestGroup) => void;
  onDeleteGroup: (groupId: string) => void;
  onLoad400Wedding: () => void;
  onGeneratePlan: () => void;
}

const EXAMPLE_VOICE = 'Add Kapoor Dadi, family of 4, wheelchair needed, keep away from Sharma Uncle';

const GW = 1000;
const GH = 700;
const CX = 500;
const CY = 350;

export function GuestGraphScreen({
  groups,
  hallCapacity,
  onAppendGroups,
  onUpdateGroup,
  onDeleteGroup,
  onLoad400Wedding,
  onGeneratePlan,
}: GuestGraphScreenProps) {
  const diaryInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const [scanning, setScanning] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceText, setVoiceText] = useState('');
  const [diaryFile, setDiaryFile] = useState<File | null>(null);
  const [diaryPreview, setDiaryPreview] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState(
    'Scan a diary page, speak families aloud, or load the 400-guest wedding.'
  );
  const [diaryError, setDiaryError] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);
  const [highlightedIds, setHighlightedIds] = useState<string[]>([]);
  const [lastAddedToast, setLastAddedToast] = useState<{
    message: string;
    ids: string[];
  } | null>(null);

  const totalHeadcount = useMemo(
    () => groups.reduce((s, g) => s + g.headcount, 0),
    [groups]
  );
  const overCapacity = totalHeadcount > hallCapacity;

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) ?? null,
    [groups, selectedGroupId]
  );

  // Clean non-overlapping concentric ring layout on 1000×700
  const nodes = useMemo(() => {
    const byTier: Record<VipTier, GuestGroup[]> = { 1: [], 2: [], 3: [] };
    groups.forEach((g) => byTier[g.vipTier].push(g));

    const rxMap: Record<VipTier, number> = { 1: 125, 2: 245, 3: 390 };
    const ryMap: Record<VipTier, number> = { 1: 108, 2: 205, 3: 295 };
    const result: Array<{ group: GuestGroup; x: number; y: number; r: number }> = [];

    ([1, 2, 3] as VipTier[]).forEach((tier) => {
      const list = byTier[tier];
      list.forEach((group, idx) => {
        const angle = (idx / Math.max(1, list.length)) * Math.PI * 2 - Math.PI / 2;
        const x = CX + Math.cos(angle) * rxMap[tier];
        const y = CY + Math.sin(angle) * ryMap[tier];
        const r = Math.max(12, Math.min(24, 9 + Math.sqrt(group.headcount) * 3.6));
        result.push({ group, x, y, r });
      });
    });
    return result;
  }, [groups]);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.group.id, n])), [nodes]);

  const edges = useMemo(() => {
    const bonds: Array<{ key: string; a: { x: number; y: number }; b: { x: number; y: number } }> = [];
    const rivals: Array<{ key: string; a: { x: number; y: number }; b: { x: number; y: number } }> = [];
    const seen = new Set<string>();

    for (const n of nodes) {
      for (const bid of n.group.bondGroupIds) {
        const target = nodeMap.get(bid);
        if (!target) continue;
        const key = `b-${[n.group.id, bid].sort().join('::')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        bonds.push({ key, a: n, b: target });
      }
      for (const rid of n.group.avoidGroupIds) {
        const target = nodeMap.get(rid);
        if (!target) continue;
        const key = `r-${[n.group.id, rid].sort().join('::')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rivals.push({ key, a: n, b: target });
      }
    }
    return { bonds, rivals };
  }, [nodes, nodeMap]);

  const flashNewNodes = (ids: string[], message: string) => {
    if (ids.length === 0) return;
    setHighlightedIds(ids);
    setSelectedGroupId(ids[0]);
    setLastAddedToast({ message, ids });
    setTimeout(() => {
      setHighlightedIds((cur) => cur.filter((id) => !ids.includes(id)));
    }, 6000);
  };

  const handleUndoLastAdded = () => {
    if (!lastAddedToast) return;
    lastAddedToast.ids.forEach((id) => onDeleteGroup(id));
    if (selectedGroupId && lastAddedToast.ids.includes(selectedGroupId)) {
      setSelectedGroupId(null);
    }
    setHighlightedIds([]);
    setLastAddedToast(null);
    setStatusNote('Undid last guest addition.');
  };

  const formatAddedSummary = (g: GuestGroup) => {
    const parts = [`Added ${g.name} (${g.headcount})`, `Tier ${g.vipTier}`];
    if (g.needsWheelchair) parts.push('Wheelchair');
    else if (g.hasElderly) parts.push('Elderly');
    if (g.avoidGroupIds.length > 0) {
      const rn = groups.find((x) => x.id === g.avoidGroupIds[0])?.name ?? g.avoidGroupIds[0];
      parts.push(`Conflict: ${rn}`);
    }
    return parts.join(' · ');
  };

  const handleDiaryFilePicked = (file?: File) => {
    if (!file) return;
    setDiaryFile(file);
    setDiaryPreview(URL.createObjectURL(file));
    setDiaryError(null);
    setStatusNote(`Ready to scan "${file.name}".`);
  };

  const handleDiaryScan = async (useSample = false) => {
    setScanning(true);
    setDiaryError(null);
    try {
      let imageBase64: string | undefined;
      let mimeType: 'image/jpeg' | undefined;
      if (!useSample) {
        if (!diaryFile) {
          setDiaryError('Upload a diary page photo first, or click Load Sample Diary Page.');
          return;
        }
        const converted = await fileToJpegBase64(diaryFile);
        imageBase64 = converted.base64;
        mimeType = converted.mimeType;
      }

      const res = await apiParseGuests({
        imageBase64,
        mimeType,
        useSample,
        existingGroups: groups.map((g) => ({ id: g.id, name: g.name })),
      });

      const addedIds = res.groups
        .filter((g) => !groups.some((eg) => eg.name.trim().toLowerCase() === g.name.trim().toLowerCase()))
        .map((g) => g.id);

      onAppendGroups(res.groups);

      const skipped = res.groups.length - addedIds.length;
      if (addedIds.length > 0) {
        flashNewNodes(
          addedIds,
          `Added ${addedIds.length} group${addedIds.length > 1 ? 's' : ''}${
            skipped > 0 ? ` (${skipped} duplicate${skipped > 1 ? 's' : ''} skipped)` : ''
          }`
        );
        setStatusNote(res.summary);
      } else {
        setStatusNote('All scanned families already exist in the guest list (0 duplicates added).');
      }
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : (err as Error).message || 'Live diary scan failed.';
      setDiaryError(message);
    } finally {
      setScanning(false);
    }
  };

  const handleVoiceParse = async (textToParse: string) => {
    if (!textToParse.trim()) return;
    setScanning(true);
    setDiaryError(null);
    try {
      const res = await apiParseGuests({
        voiceText: textToParse.trim(),
        existingGroups: groups.map((g) => ({ id: g.id, name: g.name })),
      });
      const candidate = res.groups[0];
      if (!candidate) return;

      const isDup = groups.some(
        (eg) => eg.name.trim().toLowerCase() === candidate.name.trim().toLowerCase()
      );
      if (isDup) {
        setStatusNote(`"${candidate.name}" is already on the graph — edit it by clicking its node.`);
        return;
      }

      onAppendGroups([candidate]);
      const msg = formatAddedSummary(candidate);
      flashNewNodes([candidate.id], msg);
      setStatusNote(msg);
      setVoiceText('');
    } finally {
      setScanning(false);
    }
  };

  const toggleMic = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setStatusNote('SpeechRecognition unavailable in this browser — type or edit the rule below.');
      return;
    }

    const rec = new SR();
    rec.lang = 'en-IN';
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (e) => {
      const parts: string[] = [];
      for (let i = 0; i < e.results.length; i++) {
        parts.push(e.results[i][0].transcript);
      }
      setVoiceText(parts.join(' '));
    };
    rec.onerror = () => {
      setListening(false);
      setStatusNote('Mic permission denied or ended — edit/submit text manually below.');
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const toggleRival = (g: GuestGroup, targetId: string) => {
    const exists = g.avoidGroupIds.includes(targetId);
    const updatedAvoid = exists
      ? g.avoidGroupIds.filter((id) => id !== targetId)
      : [...g.avoidGroupIds, targetId];
    onUpdateGroup({ ...g, avoidGroupIds: updatedAvoid });
  };

  return (
    <div className="grid h-full min-h-0 w-full grid-cols-1 gap-3 overflow-hidden p-3 md:grid-cols-[340px_1fr]">
      {/* Left Input Panel — fixed 340px + sticky bottom CTA */}
      <aside className="studio-panel flex min-h-0 flex-col overflow-hidden rounded-xl">
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-[15px] font-semibold tracking-tight text-slate-50">
                Guests &amp; Graph
              </h1>
              <p className="mt-0.5 text-[12px] text-slate-400">
                Scan, speak, or load 400 guests.
              </p>
            </div>
            <span
              className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                overCapacity
                  ? 'border-[#E5A93C]/50 bg-[#E5A93C]/15 text-[#E5A93C]'
                  : totalHeadcount === hallCapacity
                    ? 'border-[#34C78D]/35 bg-[#34C78D]/10 text-[#34C78D]'
                    : 'border-line bg-[#1A202B] text-slate-200'
              }`}
              title={
                overCapacity
                  ? `Exceeds hall capacity by ${totalHeadcount - hallCapacity} seats`
                  : 'Total guests vs. hall capacity'
              }
            >
              {totalHeadcount} / {hallCapacity} seats
            </span>
          </div>

          {overCapacity && (
            <div className="rounded-lg border border-[#E5A93C]/40 bg-[#E5A93C]/10 px-2.5 py-1.5 text-[11px] text-[#FDE68A]">
              {totalHeadcount - hallCapacity} guests over hall capacity — solver will flag or reserve overflow seats.
            </div>
          )}

          {/* 1. Diary Page Scan */}
          <div className="studio-card space-y-2 rounded-lg p-3">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-slate-100">
              <BookOpen className="h-3.5 w-3.5 text-[#E5A93C]" />
              Scan Diary Page
            </div>
            {diaryPreview && (
              <div className="group relative aspect-video w-full overflow-hidden rounded-md border border-line bg-[#0D1015]">
                <img src={diaryPreview} alt="Diary preview" className="h-full w-full object-cover" />
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-[#0D1015]/95 to-transparent px-2 pb-1.5 pt-4">
                  <span className="truncate text-[10px] text-slate-200">{diaryFile?.name}</span>
                  <button
                    type="button"
                    onClick={() => diaryInputRef.current?.click()}
                    className="shrink-0 rounded border border-slate-600/80 bg-[#1A202B]/90 px-1.5 py-0.5 text-[10px] text-slate-100"
                  >
                    Replace
                  </button>
                </div>
              </div>
            )}
            <input
              ref={diaryInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleDiaryFilePicked(e.target.files?.[0])}
            />
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => (diaryFile ? handleDiaryScan(false) : diaryInputRef.current?.click())}
                disabled={scanning}
                className="rounded-lg bg-[#E5A93C] px-2 py-1.5 text-[11px] font-semibold text-[#0D1015] hover:brightness-110 disabled:opacity-60"
              >
                {diaryFile ? 'Scan Diary Page' : 'Upload Photo'}
              </button>
              <button
                type="button"
                onClick={() => handleDiaryScan(true)}
                disabled={scanning}
                className="rounded-lg border border-[#E5A93C]/35 bg-[#E5A93C]/10 px-2 py-1.5 text-[11px] font-medium text-[#E5A93C] hover:bg-[#E5A93C]/20"
              >
                Load Sample Diary
              </button>
            </div>
            {diaryError && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-[#F05252]/40 bg-[#F05252]/10 p-2 text-[11px] text-red-200">
                <span>{diaryError}</span>
                <button
                  type="button"
                  onClick={() => handleDiaryScan(true)}
                  className="self-start rounded border border-[#E5A93C]/40 bg-[#E5A93C]/15 px-2 py-0.5 text-[10px] font-medium text-[#E5A93C] hover:bg-[#E5A93C]/25"
                >
                  Try Sample Diary Instead
                </button>
              </div>
            )}
          </div>

          {/* 2. Speak to Add (Live Mic + Editable Transcript) */}
          <div className="studio-card space-y-2 rounded-lg p-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[12px] font-semibold text-slate-100">
                <Mic className="h-3.5 w-3.5 text-[#34C78D]" />
                Speak to Add
              </span>
              <button
                type="button"
                onClick={toggleMic}
                className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
                  listening
                    ? 'animate-pulse bg-[#F05252] text-white ring-2 ring-[#F05252]/50'
                    : 'border border-[#34C78D]/35 bg-[#34C78D]/10 text-[#34C78D] hover:bg-[#34C78D]/20'
                }`}
              >
                {listening ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                {listening ? 'Listening...' : 'Mic (en-IN)'}
              </button>
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                value={voiceText}
                onChange={(e) => setVoiceText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleVoiceParse(voiceText)}
                placeholder="Speak or type family rule..."
                className="w-full rounded-lg border border-line bg-[#0D1015] px-2.5 py-1.5 text-[12px] text-slate-100 placeholder:text-slate-500 focus:border-[#34C78D]/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleVoiceParse(voiceText)}
                disabled={scanning || !voiceText.trim()}
                className="flex shrink-0 items-center justify-center rounded-lg bg-[#34C78D] px-2.5 text-[#0D1015] hover:brightness-110 disabled:opacity-40"
                title="Parse and add guest group"
              >
                {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setVoiceText(EXAMPLE_VOICE)}
              className="w-full rounded-md border border-line bg-[#13171F] px-2 py-1 text-left text-[10px] text-slate-400 hover:border-[#34C78D]/40 hover:text-slate-200"
            >
              Try: &ldquo;{EXAMPLE_VOICE}&rdquo;
            </button>
          </div>

          {/* 3. Load 400-Guest Wedding */}
          <button
            type="button"
            onClick={() => {
              onLoad400Wedding();
              setHighlightedIds([]);
              setLastAddedToast(null);
              setStatusNote('Loaded 400-guest Indian winter wedding (72 groups).');
            }}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#E5A93C]/40 bg-[#E5A93C]/10 px-3 py-2 text-[12px] font-semibold text-[#E5A93C] transition hover:bg-[#E5A93C]/20"
          >
            <Users className="h-4 w-4" />
            Load 400-Guest Wedding
          </button>

          <p className="rounded-lg border border-line bg-[#0D1015] px-2.5 py-2 text-[11px] leading-relaxed text-slate-400">
            {statusNote}
          </p>

          {/* Ring Counts */}
          <div className="grid grid-cols-3 gap-2">
            {([1, 2, 3] as VipTier[]).map((t) => {
              const list = groups.filter((g) => g.vipTier === t);
              const pax = list.reduce((s, g) => s + g.headcount, 0);
              const accent =
                t === 1 ? 'text-[#E5A93C]' : t === 2 ? 'text-[#4BA3E3]' : 'text-slate-300';
              return (
                <div key={t} className="studio-card rounded-lg px-2 py-2 text-center">
                  <div className={`text-[10px] font-semibold uppercase ${accent}`}>Tier {t}</div>
                  <div className="mt-0.5 text-[15px] font-semibold tabular-nums text-slate-50">{pax}</div>
                  <div className="text-[10px] tabular-nums text-slate-500">{list.length} grps</div>
                </div>
              );
            })}
          </div>

          {/* Active Rivalries */}
          <div className="space-y-1.5 border-t border-line pt-3">
            <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-400">
              <span>Rivalries ({edges.rivals.length})</span>
              <span className="text-[#34C78D]">Bonds ({edges.bonds.length})</span>
            </div>
            <div className="space-y-1">
              {groups
                .filter((g) => g.avoidGroupIds.length > 0)
                .flatMap((g) =>
                  g.avoidGroupIds
                    .filter((rid) => g.id.localeCompare(rid) < 0 || !groups.some((x) => x.id === rid && x.avoidGroupIds.includes(g.id)))
                    .map((rid) => ({ a: g, bId: rid }))
                )
                .map(({ a, bId }) => {
                  const other = groups.find((x) => x.id === bId);
                  return (
                    <button
                      key={`${a.id}-${bId}`}
                      onClick={() => setSelectedGroupId(a.id)}
                      className="flex w-full items-center gap-2 rounded-lg border border-[#F05252]/30 bg-[#F05252]/10 px-2.5 py-1.5 text-left text-[11px] text-red-200 hover:bg-[#F05252]/15"
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#F05252]" />
                      <span className="truncate">
                        {a.name} ↔ {other?.name ?? bId}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>

        {/* Sticky Bottom CTA */}
        <div className="shrink-0 border-t border-line bg-[#13171F] p-3">
          <button
            onClick={onGeneratePlan}
            disabled={groups.length === 0}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#E5A93C] px-4 py-2.5 text-[13px] font-semibold text-[#0D1015] transition hover:brightness-110 disabled:opacity-40"
          >
            Generate Seating Plan
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Right Full-Height 1000×700 Concentric VIP Relationship Graph */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-[#0D1015]">
        <div className="relative min-h-0 flex-1 blueprint-grid">
          {/* Crisp Toast Confirmation with 1-Click Undo */}
          {lastAddedToast && (
            <div className="absolute left-3 top-3 z-20 flex items-center gap-2.5 rounded-lg border border-[#34C78D]/45 bg-[#11221C]/95 px-3 py-1.5 text-[11px] text-emerald-100 shadow-lg backdrop-blur-sm">
              <span>{lastAddedToast.message}</span>
              <button
                type="button"
                onClick={handleUndoLastAdded}
                className="flex items-center gap-1 rounded border border-[#34C78D]/45 bg-[#34C78D]/15 px-2 py-0.5 text-[10px] font-semibold text-[#34C78D] hover:bg-[#34C78D]/25"
              >
                <Undo2 className="h-3 w-3" /> Undo
              </button>
              <button
                type="button"
                onClick={() => setLastAddedToast(null)}
                className="text-slate-400 hover:text-slate-100"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          <svg
            viewBox={`0 0 ${GW} ${GH}`}
            preserveAspectRatio="xMidYMid meet"
            className="h-full w-full select-none"
          >
            {/* 3 Concentric Rings */}
            {[
              { rx: 390, ry: 295, label: 'TIER 3 · FRIENDS & COLLEAGUES', color: '#2B3442' },
              { rx: 245, ry: 205, label: 'TIER 2 · MAMA · CHACHA · BUA · MAUSI', color: '#2D4158' },
              { rx: 125, ry: 108, label: 'TIER 1 · PARENTS & GRANDPARENTS', color: '#5A4520' },
            ].map((ring) => (
              <g key={ring.rx}>
                <ellipse
                  cx={CX}
                  cy={CY}
                  rx={ring.rx}
                  ry={ring.ry}
                  fill="none"
                  stroke={ring.color}
                  strokeWidth="1.2"
                  strokeDasharray="6 6"
                />
                <text
                  x={CX}
                  y={CY - ring.ry - 9}
                  textAnchor="middle"
                  fill="#64748B"
                  fontSize="10"
                  fontWeight="600"
                  letterSpacing="0.14em"
                >
                  {ring.label}
                </text>
              </g>
            ))}

            {/* Smooth curved quadratic Bezier arcs for family bonds */}
            {edges.bonds.map((e) => {
              const mx = (e.a.x + e.b.x) / 2;
              const my = (e.a.y + e.b.y) / 2;
              const cx = mx + (CX - mx) * 0.28;
              const cy = my + (CY - my) * 0.28;
              return (
                <path
                  key={e.key}
                  d={`M ${e.a.x} ${e.a.y} Q ${cx} ${cy} ${e.b.x} ${e.b.y}`}
                  fill="none"
                  stroke="#34C78D"
                  strokeWidth="1.5"
                  strokeOpacity="0.65"
                />
              );
            })}

            {/* Curved dashed crimson arcs for rivalries (bows cleanly around center) */}
            {edges.rivals.map((e) => {
              const mx = (e.a.x + e.b.x) / 2;
              const my = (e.a.y + e.b.y) / 2;
              const dx = e.b.x - e.a.x;
              const dy = e.b.y - e.a.y;
              const len = Math.hypot(dx, dy) || 1;
              // Gently curve away from the Bride & Groom center so lines stay legible
              const nx = -dy / len;
              const ny = dx / len;
              const distFromCenter = Math.hypot(mx - CX, my - CY);
              const bow = distFromCenter < 110 ? 52 : 22;
              const cx = mx + nx * bow;
              const cy = my + ny * bow;
              return (
                <path
                  key={e.key}
                  d={`M ${e.a.x} ${e.a.y} Q ${cx} ${cy} ${e.b.x} ${e.b.y}`}
                  fill="none"
                  stroke="#F05252"
                  strokeWidth="1.8"
                  strokeDasharray="6 5"
                  strokeOpacity="0.88"
                />
              );
            })}

            {/* Center Bride & Groom Mandala Medallion */}
            <circle cx={CX} cy={CY} r="58" fill="#E5A93C" fillOpacity="0.06" />
            <circle cx={CX} cy={CY} r="52" fill="none" stroke="#E5A93C" strokeOpacity="0.26" strokeWidth="1" strokeDasharray="3 4" />
            {Array.from({ length: 12 }, (_, i) => {
              const a = (i / 12) * Math.PI * 2;
              return (
                <circle
                  key={i}
                  cx={CX + Math.cos(a) * 52}
                  cy={CY + Math.sin(a) * 52}
                  r="1.9"
                  fill="#E5A93C"
                  fillOpacity="0.55"
                />
              );
            })}
            <circle cx={CX} cy={CY} r="43" fill="#1F180D" stroke="#E5A93C" strokeWidth="1.8" />
            <circle cx={CX} cy={CY} r="37" fill="none" stroke="#E5A93C" strokeOpacity="0.25" strokeWidth="0.9" />
            <text x={CX} y={CY - 4} textAnchor="middle" fill="#FDE68A" fontSize="13" fontWeight="600">
              Bride &amp;
            </text>
            <text x={CX} y={CY + 13} textAnchor="middle" fill="#FDE68A" fontSize="13" fontWeight="600">
              Groom
            </text>
            {groups.length === 0 && (
              <text
                x={CX}
                y={CY + 78}
                textAnchor="middle"
                fill="#94A3B8"
                fontSize="12"
                fontWeight="500"
              >
                Scan a diary page or click Mic (en-IN) to add guests live
              </text>
            )}

            {/* Guest Group Nodes — labels ONLY on hover, selected, newly added, or rivalry */}
            {nodes.map(({ group, x, y, r }) => {
              const isSel = selectedGroupId === group.id;
              const isHover = hoveredGroupId === group.id;
              const isNew = highlightedIds.includes(group.id);
              const isRival = group.avoidGroupIds.length > 0;
              const showLabel = isSel || isHover || isNew || isRival;

              const fill =
                group.vipTier === 1
                  ? '#261E11'
                  : group.vipTier === 2
                    ? '#142233'
                    : '#1A202B';
              const stroke = isRival
                ? '#F05252'
                : isNew
                  ? '#34C78D'
                  : group.vipTier === 1
                    ? '#E5A93C'
                    : group.vipTier === 2
                      ? '#4BA3E3'
                      : '#94A3B8';

              return (
                <g
                  key={group.id}
                  transform={`translate(${x}, ${y})`}
                  className="cursor-pointer"
                  onClick={() => setSelectedGroupId(group.id)}
                  onMouseEnter={() => setHoveredGroupId(group.id)}
                  onMouseLeave={() => setHoveredGroupId((cur) => (cur === group.id ? null : cur))}
                >
                  {/* Newly added pulse ring */}
                  {isNew && (
                    <circle
                      r={r + 10}
                      fill="none"
                      stroke="#34C78D"
                      strokeWidth="2.4"
                      className="animate-pulse"
                    />
                  )}
                  {(isSel || isHover) && (
                    <circle r={r + 5.5} fill="none" stroke="#F8FAFC" strokeWidth="1.6" />
                  )}
                  <circle r={r} fill={fill} stroke={stroke} strokeWidth={isRival || isNew ? 1.85 : 1.25} />
                  <text
                    y={4}
                    textAnchor="middle"
                    fill="#F1F5F9"
                    fontSize="11"
                    fontWeight="600"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {group.headcount}
                  </text>

                  {/* Mini wheelchair badge */}
                  {group.needsWheelchair && (
                    <g transform={`translate(${r * 0.72}, ${-r * 0.72})`}>
                      <circle r="7" fill="#0D1015" stroke="#4BA3E3" strokeWidth="1" />
                      <text y="2.8" textAnchor="middle" fill="#7DD3FC" fontSize="8.5" fontWeight="700">
                        ♿
                      </text>
                    </g>
                  )}

                  {/* Mini elderly indicator when not wheelchair */}
                  {!group.needsWheelchair && group.hasElderly && (
                    <g transform={`translate(${r * 0.72}, ${-r * 0.72})`}>
                      <circle r="6" fill="#0D1015" stroke="#E5A93C" strokeWidth="1" />
                      <text y="2.5" textAnchor="middle" fill="#FDE68A" fontSize="7.5" fontWeight="700">
                        E
                      </text>
                    </g>
                  )}

                  {showLabel && (
                    <g transform={`translate(0, ${r + 12})`} className="pointer-events-none">
                      <rect
                        x={-56}
                        y={-9}
                        width={112}
                        height={17}
                        rx={8.5}
                        fill="#131820"
                        fillOpacity="0.94"
                        stroke={isNew ? '#34C78D' : isRival ? '#F05252' : '#252C38'}
                        strokeOpacity={isNew || isRival ? 0.6 : 1}
                        strokeWidth="1"
                      />
                      <text
                        y="2.8"
                        textAnchor="middle"
                        fill={isNew ? '#A7F3D0' : isRival ? '#FECACA' : '#E2E8F0'}
                        fontSize="9.5"
                        fontWeight="500"
                      >
                        {group.name.length > 17 ? group.name.slice(0, 16) + '…' : group.name}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Compact Click-to-Edit Node Inspector */}
          {selectedGroup && (
            <div className="absolute bottom-3 right-3 z-20 w-[292px] rounded-xl border border-line bg-[#13171F]/96 p-3.5 shadow-2xl backdrop-blur-sm">
              <div className="flex items-start justify-between gap-2">
                <input
                  value={selectedGroup.name}
                  onChange={(e) => onUpdateGroup({ ...selectedGroup, name: e.target.value })}
                  className="w-full rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[13px] font-semibold text-slate-50 focus:border-line focus:bg-[#0D1015] focus:outline-none"
                />
                <button
                  onClick={() => setSelectedGroupId(null)}
                  className="rounded p-1 text-slate-400 hover:bg-[#232B38] hover:text-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="px-1 text-[11px] text-slate-400">{selectedGroup.relation}</div>

              <div className="mt-2.5 grid grid-cols-3 gap-2">
                <label className="text-[10px] font-medium uppercase text-slate-400">
                  Seats
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={selectedGroup.headcount}
                    onChange={(e) =>
                      onUpdateGroup({
                        ...selectedGroup,
                        headcount: Math.max(1, Math.min(24, Number(e.target.value) || 1)),
                      })
                    }
                    className="mt-1 w-full rounded-md border border-line bg-[#0D1015] px-2 py-1 text-[12px] font-semibold tabular-nums text-slate-100"
                  />
                </label>
                <label className="text-[10px] font-medium uppercase text-slate-400">
                  Tier
                  <select
                    value={selectedGroup.vipTier}
                    onChange={(e) =>
                      onUpdateGroup({
                        ...selectedGroup,
                        vipTier: Number(e.target.value) as VipTier,
                      })
                    }
                    className="mt-1 w-full rounded-md border border-line bg-[#0D1015] px-1.5 py-1 text-[12px] text-slate-100"
                  >
                    <option value={1}>Tier 1</option>
                    <option value={2}>Tier 2</option>
                    <option value={3}>Tier 3</option>
                  </select>
                </label>
                <label className="text-[10px] font-medium uppercase text-slate-400">
                  Side
                  <select
                    value={selectedGroup.side}
                    onChange={(e) =>
                      onUpdateGroup({
                        ...selectedGroup,
                        side: e.target.value as GuestSide,
                      })
                    }
                    className="mt-1 w-full rounded-md border border-line bg-[#0D1015] px-1.5 py-1 text-[12px] text-slate-100"
                  >
                    <option value="bride">Bride</option>
                    <option value="groom">Groom</option>
                    <option value="both">Both</option>
                  </select>
                </label>
              </div>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {(
                  [
                    ['needsWheelchair', '♿ Wheelchair'],
                    ['hasElderly', 'Elderly'],
                    ['prefersWarm', 'Prefers Warm'],
                    ['prefersQuiet', 'Prefers Quiet'],
                  ] as const
                ).map(([field, label]) => {
                  const active = selectedGroup[field];
                  return (
                    <button
                      key={field}
                      onClick={() => onUpdateGroup({ ...selectedGroup, [field]: !active })}
                      className={`rounded-md px-2 py-1 text-[10px] font-medium transition ${
                        active
                          ? 'bg-[#E5A93C]/20 text-[#E5A93C] ring-1 ring-[#E5A93C]/45'
                          : 'bg-[#1A202B] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 border-t border-line pt-2">
                <div className="flex items-center justify-between text-[10px] font-medium uppercase text-slate-400">
                  <span>Add / Remove Rivalry</span>
                  <Plus className="h-3 w-3" />
                </div>
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) toggleRival(selectedGroup, e.target.value);
                  }}
                  className="mt-1 w-full rounded-md border border-line bg-[#0D1015] px-2 py-1 text-[11px] text-slate-200"
                >
                  <option value="">+ Toggle rival family...</option>
                  {groups
                    .filter((g) => g.id !== selectedGroup.id)
                    .map((g) => (
                      <option key={g.id} value={g.id}>
                        {selectedGroup.avoidGroupIds.includes(g.id) ? '✓ ' : ''}
                        {g.name}
                      </option>
                    ))}
                </select>
                {selectedGroup.avoidGroupIds.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {selectedGroup.avoidGroupIds.map((rid) => {
                      const rn = groups.find((x) => x.id === rid)?.name ?? rid;
                      return (
                        <button
                          key={rid}
                          onClick={() => toggleRival(selectedGroup, rid)}
                          className="rounded-md bg-[#F05252]/15 px-2 py-0.5 text-[10px] font-medium text-red-200 hover:bg-[#F05252]/25"
                        >
                          {rn} ×
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="mt-3 flex justify-end border-t border-line pt-2">
                <button
                  onClick={() => {
                    onDeleteGroup(selectedGroup.id);
                    setSelectedGroupId(null);
                  }}
                  className="flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#F05252] hover:bg-[#F05252]/10"
                >
                  <Trash2 className="h-3 w-3" /> Delete Group
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Slim 38px Footer Legend BELOW Canvas */}
        <div className="flex h-[38px] shrink-0 items-center justify-between gap-3 border-t border-line bg-[#13171F] px-3.5 text-[11px] text-slate-400">
          <div className="flex items-center gap-3.5 overflow-x-auto whitespace-nowrap">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#E5A93C]" /> Tier 1
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#4BA3E3]" /> Tier 2
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> Tier 3
            </span>
            <span className="h-3 w-px bg-[#252C38]" />
            <span className="text-[#34C78D]">― Bond</span>
            <span className="text-[#F05252]">--- Rivalry</span>
            <span className="text-[#7DD3FC]">♿</span>
            <span className="text-[#FDE68A]">E Elderly</span>
          </div>
          <span className="hidden shrink-0 text-[11px] lg:inline">
            Labels show on hover, selection, new adds, &amp; rivalries
          </span>
        </div>
      </section>
    </div>
  );
}
