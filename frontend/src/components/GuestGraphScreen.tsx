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
const INK = '#1C1917';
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
  const [lastAddedToast, setLastAddedToast] = useState<{ message: string; ids: string[] } | null>(
    null
  );

  const totalHeadcount = useMemo(() => groups.reduce((s, g) => s + g.headcount, 0), [groups]);
  const overCapacity = totalHeadcount > hallCapacity;
  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) ?? null,
    [groups, selectedGroupId]
  );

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
        result.push({
          group,
          x: CX + Math.cos(angle) * rxMap[tier],
          y: CY + Math.sin(angle) * ryMap[tier],
          r: Math.max(12.5, Math.min(24, 9.5 + Math.sqrt(group.headcount) * 3.5)),
        });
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
    setTimeout(() => setHighlightedIds((cur) => cur.filter((id) => !ids.includes(id))), 6000);
  };

  const handleUndoLastAdded = () => {
    if (!lastAddedToast) return;
    lastAddedToast.ids.forEach((id) => onDeleteGroup(id));
    if (selectedGroupId && lastAddedToast.ids.includes(selectedGroupId)) setSelectedGroupId(null);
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
          setDiaryError('Upload a diary page photo first, or click Load Sample Diary.');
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
      if (addedIds.length > 0) {
        flashNewNodes(addedIds, `Added ${addedIds.length} group${addedIds.length > 1 ? 's' : ''}`);
        setStatusNote(res.summary);
      } else {
        setStatusNote('All scanned families already exist (0 duplicates added).');
      }
    } catch (err) {
      setDiaryError(
        err instanceof ApiError ? err.message : (err as Error).message || 'Live diary scan failed.'
      );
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
      if (groups.some((eg) => eg.name.trim().toLowerCase() === candidate.name.trim().toLowerCase())) {
        setStatusNote(`"${candidate.name}" is already on the graph.`);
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
      setStatusNote('SpeechRecognition unavailable — edit/type the rule below.');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-IN';
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (e) => {
      const parts: string[] = [];
      for (let i = 0; i < e.results.length; i++) parts.push(e.results[i][0].transcript);
      setVoiceText(parts.join(' '));
    };
    rec.onerror = () => {
      setListening(false);
      setStatusNote('Mic unavailable — edit/submit text manually.');
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const toggleRival = (g: GuestGroup, targetId: string) => {
    const exists = g.avoidGroupIds.includes(targetId);
    onUpdateGroup({
      ...g,
      avoidGroupIds: exists ? g.avoidGroupIds.filter((id) => id !== targetId) : [...g.avoidGroupIds, targetId],
    });
  };

  return (
    <div className="grid h-full min-h-0 w-full grid-cols-1 gap-3.5 overflow-hidden p-3.5 md:grid-cols-[340px_1fr]">
      {/* Left Stationery Input Panel */}
      <aside className="studio-panel flex min-h-0 flex-col overflow-hidden rounded-xl">
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-[15px] font-bold tracking-tight text-[#1C1917]">
                Guests &amp; Graph
              </h1>
              <p className="mt-0.5 text-[12px] text-[#57534E]">Scan, speak, or load 400 guests.</p>
            </div>
            <span
              className={`shrink-0 rounded-md border border-[#1C1917] px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                overCapacity
                  ? 'bg-[#FCE8A6] text-[#9A3412]'
                  : totalHeadcount === hallCapacity && hallCapacity > 0
                    ? 'bg-[#C4DFB2] text-[#1C1917]'
                    : 'bg-[#F5EFE6] text-[#44403C]'
              }`}
            >
              {totalHeadcount} / {hallCapacity}
            </span>
          </div>

          {overCapacity && (
            <div className="rounded-lg border-[1.5px] border-[#1C1917] bg-[#FCE8A6] px-2.5 py-1.5 text-[11px] font-semibold text-[#78350F]">
              {totalHeadcount - hallCapacity} over capacity — solver adds a Reserve Table cleanly.
            </div>
          )}

          {/* 1. Diary Scan */}
          <div className="studio-card space-y-2 rounded-lg p-3">
            <div className="flex items-center gap-2 text-[12px] font-bold text-[#1C1917]">
              <BookOpen className="h-3.5 w-3.5" /> Scan Diary Page
            </div>
            {diaryPreview && (
              <div className="relative aspect-video w-full overflow-hidden rounded-md border-[1.5px] border-[#1C1917] bg-[#F5EFE6]">
                <img src={diaryPreview} alt="Diary preview" className="h-full w-full object-cover" />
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
                className="neo-btn rounded-lg bg-[#F5CD6B] px-2 py-1.5 text-[11px] font-bold text-[#1C1917] disabled:opacity-60"
              >
                {diaryFile ? 'Scan Diary' : 'Upload Photo'}
              </button>
              <button
                type="button"
                onClick={() => handleDiaryScan(true)}
                disabled={scanning}
                className="neo-btn rounded-lg bg-[#FFFDF9] px-2 py-1.5 text-[11px] font-semibold text-[#1C1917]"
              >
                Sample Diary
              </button>
            </div>
            {diaryError && (
              <div className="flex flex-col gap-1.5 rounded-lg border-[1.5px] border-[#DC2626] bg-[#FEE2E2] p-2 text-[11px] font-medium text-[#7F1D1D]">
                <span>{diaryError}</span>
                <button
                  type="button"
                  onClick={() => handleDiaryScan(true)}
                  className="self-start rounded border border-[#1C1917] bg-[#F5CD6B] px-2 py-0.5 text-[10px] font-bold text-[#1C1917]"
                >
                  Try Sample Diary Instead
                </button>
              </div>
            )}
          </div>

          {/* 2. Live Mic */}
          <div className="studio-card space-y-2 rounded-lg p-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[12px] font-bold text-[#1C1917]">
                <Mic className="h-3.5 w-3.5" /> Speak to Add
              </span>
              <button
                type="button"
                onClick={toggleMic}
                className={`neo-btn flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold text-[#1C1917] ${
                  listening ? 'animate-pulse bg-[#FCA5A5]' : 'bg-[#C4DFB2]'
                }`}
              >
                {listening ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                {listening ? 'Stop' : 'Mic (en-IN)'}
              </button>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={voiceText}
                onChange={(e) => setVoiceText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleVoiceParse(voiceText)}
                placeholder="Speak or type family rule..."
                className="w-full rounded-lg border-[1.5px] border-[#1C1917] bg-[#FFFDF9] px-2.5 py-1.5 text-[12px] text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleVoiceParse(voiceText)}
                disabled={scanning || !voiceText.trim()}
                className="neo-btn flex shrink-0 items-center justify-center rounded-lg bg-[#C4DFB2] px-2.5 text-[#1C1917] disabled:opacity-40"
              >
                {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setVoiceText(EXAMPLE_VOICE)}
              className="w-full rounded-md border border-dashed border-[#A8A29E] bg-[#FFFDF9] px-2 py-1 text-left text-[10px] text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917]"
            >
              Try: &ldquo;{EXAMPLE_VOICE}&rdquo;
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onLoad400Wedding();
              setHighlightedIds([]);
              setLastAddedToast(null);
              setStatusNote('Loaded 400-guest Indian winter wedding (72 groups).');
            }}
            className="neo-btn flex w-full items-center justify-center gap-2 rounded-lg bg-[#F9B08E] px-3 py-2 text-[12px] font-bold text-[#1C1917]"
          >
            <Users className="h-4 w-4" />
            Load 400-Guest Wedding
          </button>

          <p className="rounded-lg border border-[#D6CBC0] bg-[#FAF5EE] px-2.5 py-2 text-[11px] leading-relaxed text-[#44403C]">
            {statusNote}
          </p>

          {/* Ring Counts */}
          <div className="grid grid-cols-3 gap-2">
            {([1, 2, 3] as VipTier[]).map((t) => {
              const list = groups.filter((g) => g.vipTier === t);
              const pax = list.reduce((s, g) => s + g.headcount, 0);
              const bg = t === 1 ? 'bg-[#FCEBC0]' : t === 2 ? 'bg-[#D9EBFA]' : 'bg-[#ECEAE2]';
              return (
                <div
                  key={t}
                  className={`rounded-lg border-[1.5px] border-[#1C1917] px-2 py-1.5 text-center shadow-[2px_2px_0px_#1C1917] ${bg}`}
                >
                  <div className="text-[10px] font-bold uppercase text-[#1C1917]">Tier {t}</div>
                  <div className="text-[15px] font-extrabold tabular-nums text-[#1C1917]">{pax}</div>
                  <div className="text-[9.5px] font-medium tabular-nums text-[#57534E]">
                    {list.length} grps
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Rivalries */}
          <div className="space-y-1.5 border-t border-[#E5DDD2] pt-3">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#57534E]">
              <span>Rivalries ({edges.rivals.length})</span>
              <span className="text-[#166534]">Bonds ({edges.bonds.length})</span>
            </div>
            <div className="space-y-1">
              {groups
                .filter((g) => g.avoidGroupIds.length > 0)
                .flatMap((g) =>
                  g.avoidGroupIds
                    .filter(
                      (rid) =>
                        g.id.localeCompare(rid) < 0 ||
                        !groups.some((x) => x.id === rid && x.avoidGroupIds.includes(g.id))
                    )
                    .map((rid) => ({ a: g, bId: rid }))
                )
                .map(({ a, bId }) => {
                  const other = groups.find((x) => x.id === bId);
                  return (
                    <button
                      key={`${a.id}-${bId}`}
                      onClick={() => setSelectedGroupId(a.id)}
                      className="flex w-full items-center gap-2 rounded-lg border-[1.2px] border-[#1C1917] bg-[#FEE2E2] px-2.5 py-1.5 text-left text-[11px] font-semibold text-[#7F1D1D]"
                    >
                      <span className="h-2 w-2 shrink-0 rounded-full bg-[#DC2626]" />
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
        <div className="shrink-0 border-t-[1.5px] border-[#1C1917] bg-[#FAF5EE] p-3">
          <button
            onClick={onGeneratePlan}
            disabled={groups.length === 0}
            className="neo-btn flex w-full items-center justify-center gap-2 rounded-lg bg-[#F5CD6B] px-4 py-2.5 text-[13px] font-bold text-[#1C1917] disabled:opacity-40"
          >
            Generate Seating Plan
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Right Concentric VIP Graph */}
      <section className="studio-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl">
        <div className="relative min-h-0 flex-1 blueprint-grid">
          {lastAddedToast && (
            <div className="absolute left-3 top-3 z-20 flex items-center gap-2 rounded-xl border-[1.5px] border-dashed border-[#1C1917] bg-[#D4ECD0] px-3 py-1.5 text-[11px] font-semibold text-[#1C1917] shadow-[3px_3px_0px_#1C1917]">
              <span>{lastAddedToast.message}</span>
              <button
                type="button"
                onClick={handleUndoLastAdded}
                className="flex items-center gap-1 rounded border border-[#1C1917] bg-[#FFFDF9] px-2 py-0.5 text-[10px] font-bold"
              >
                <Undo2 className="h-3 w-3" /> Undo
              </button>
              <button type="button" onClick={() => setLastAddedToast(null)}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <svg viewBox={`0 0 ${GW} ${GH}`} preserveAspectRatio="xMidYMid meet" className="h-full w-full select-none">
            {[
              { rx: 390, ry: 295, label: 'TIER 3 · FRIENDS & COLLEAGUES' },
              { rx: 245, ry: 205, label: 'TIER 2 · MAMA · CHACHA · BUA · MAUSI' },
              { rx: 125, ry: 108, label: 'TIER 1 · PARENTS & GRANDPARENTS' },
            ].map((ring) => (
              <g key={ring.rx}>
                <ellipse
                  cx={CX}
                  cy={CY}
                  rx={ring.rx}
                  ry={ring.ry}
                  fill="none"
                  stroke="#78716C"
                  strokeOpacity="0.45"
                  strokeWidth="1.3"
                  strokeDasharray="6 5"
                />
                <text
                  x={CX}
                  y={CY - ring.ry - 9}
                  textAnchor="middle"
                  fill="#57534E"
                  fontSize="10"
                  fontWeight="700"
                  letterSpacing="0.12em"
                >
                  {ring.label}
                </text>
              </g>
            ))}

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
                  stroke="#15803D"
                  strokeWidth="2"
                  strokeOpacity="0.7"
                />
              );
            })}

            {edges.rivals.map((e) => {
              const mx = (e.a.x + e.b.x) / 2;
              const my = (e.a.y + e.b.y) / 2;
              const dx = e.b.x - e.a.x;
              const dy = e.b.y - e.a.y;
              const len = Math.hypot(dx, dy) || 1;
              const bow = Math.hypot(mx - CX, my - CY) < 110 ? 52 : 22;
              const cx = mx + (-dy / len) * bow;
              const cy = my + (dx / len) * bow;
              return (
                <path
                  key={e.key}
                  d={`M ${e.a.x} ${e.a.y} Q ${cx} ${cy} ${e.b.x} ${e.b.y}`}
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth="2"
                  strokeDasharray="6 4"
                />
              );
            })}

            {/* Center Bride & Groom Peach Paper Medallion */}
            <circle cx={CX + 3} cy={CY + 3} r="44" fill={INK} />
            <circle cx={CX} cy={CY} r="44" fill="#F9B08E" stroke={INK} strokeWidth="2" />
            <text x={CX} y={CY - 4} textAnchor="middle" fill={INK} fontSize="13" fontWeight="700">
              Bride &amp;
            </text>
            <text x={CX} y={CY + 13} textAnchor="middle" fill={INK} fontSize="13" fontWeight="700">
              Groom
            </text>
            {groups.length === 0 && (
              <text x={CX} y={CY + 78} textAnchor="middle" fill="#57534E" fontSize="12" fontWeight="600">
                Scan a diary page or click Mic (en-IN) to add guests live
              </text>
            )}

            {nodes.map(({ group, x, y, r }) => {
              const isSel = selectedGroupId === group.id;
              const isHover = hoveredGroupId === group.id;
              const isNew = highlightedIds.includes(group.id);
              const isRival = group.avoidGroupIds.length > 0;
              const showLabel = isSel || isHover || isNew || isRival;
              const fill = isRival
                ? '#FCA5A5'
                : isNew
                  ? '#C4DFB2'
                  : group.vipTier === 1
                    ? '#F5CD6B'
                    : group.vipTier === 2
                      ? '#BDD8EC'
                      : '#ECEAE2';

              return (
                <g
                  key={group.id}
                  transform={`translate(${x}, ${y})`}
                  className="cursor-pointer"
                  onClick={() => setSelectedGroupId(group.id)}
                  onMouseEnter={() => setHoveredGroupId(group.id)}
                  onMouseLeave={() => setHoveredGroupId((cur) => (cur === group.id ? null : cur))}
                >
                  {isNew && (
                    <circle r={r + 10} fill="none" stroke="#15803D" strokeWidth="2.5" className="animate-pulse" />
                  )}
                  {(isSel || isHover) && (
                    <circle r={r + 6} fill="none" stroke={INK} strokeWidth="2" />
                  )}
                  <circle cx={2} cy={2} r={r} fill={INK} />
                  <circle r={r} fill={fill} stroke={INK} strokeWidth="1.5" />
                  <text y={4} textAnchor="middle" fill={INK} fontSize="11" fontWeight="700">
                    {group.headcount}
                  </text>
                  {group.needsWheelchair && (
                    <g transform={`translate(${r * 0.72}, ${-r * 0.72})`}>
                      <circle r="7.5" fill="#D9EBFA" stroke={INK} strokeWidth="1.1" />
                      <text y="3" textAnchor="middle" fill={INK} fontSize="8.5" fontWeight="700">♿</text>
                    </g>
                  )}
                  {!group.needsWheelchair && group.hasElderly && (
                    <g transform={`translate(${r * 0.72}, ${-r * 0.72})`}>
                      <circle r="6.5" fill="#FCE8A6" stroke={INK} strokeWidth="1.1" />
                      <text y="2.5" textAnchor="middle" fill={INK} fontSize="7.5" fontWeight="800">E</text>
                    </g>
                  )}
                  {showLabel && (
                    <g transform={`translate(0, ${r + 12})`} className="pointer-events-none">
                      <rect x={-56} y={-9} width={112} height={17} rx={4} fill="#FFFFFF" stroke={INK} strokeWidth="1.1" />
                      <text y="2.8" textAnchor="middle" fill={INK} fontSize="9.5" fontWeight="700">
                        {group.name.length > 17 ? group.name.slice(0, 16) + '…' : group.name}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Click-to-edit Node Inspector */}
          {selectedGroup && (
            <div className="absolute bottom-3 right-3 z-20 w-[292px] rounded-xl border-[1.5px] border-[#1C1917] bg-[#FFFDF9] p-3.5 shadow-[4px_4px_0px_#1C1917]">
              <div className="flex items-start justify-between gap-2">
                <input
                  value={selectedGroup.name}
                  onChange={(e) => onUpdateGroup({ ...selectedGroup, name: e.target.value })}
                  className="w-full rounded border border-transparent px-1 py-0.5 text-[13px] font-bold text-[#1C1917] focus:border-[#1C1917] focus:bg-[#FAF5EE] focus:outline-none"
                />
                <button onClick={() => setSelectedGroupId(null)} className="rounded p-1 hover:bg-[#F3ECE2]">
                  <X className="h-3.5 w-3.5 text-[#1C1917]" />
                </button>
              </div>
              <div className="px-1 text-[11px] text-[#78716C]">{selectedGroup.relation}</div>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                <label className="text-[10px] font-bold uppercase text-[#57534E]">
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
                    className="mt-1 w-full rounded-md border-[1.5px] border-[#1C1917] bg-[#FAF5EE] px-2 py-1 text-[12px] font-bold tabular-nums text-[#1C1917]"
                  />
                </label>
                <label className="text-[10px] font-bold uppercase text-[#57534E]">
                  Tier
                  <select
                    value={selectedGroup.vipTier}
                    onChange={(e) =>
                      onUpdateGroup({ ...selectedGroup, vipTier: Number(e.target.value) as VipTier })
                    }
                    className="mt-1 w-full rounded-md border-[1.5px] border-[#1C1917] bg-[#FAF5EE] px-1.5 py-1 text-[12px] font-semibold text-[#1C1917]"
                  >
                    <option value={1}>Tier 1</option>
                    <option value={2}>Tier 2</option>
                    <option value={3}>Tier 3</option>
                  </select>
                </label>
                <label className="text-[10px] font-bold uppercase text-[#57534E]">
                  Side
                  <select
                    value={selectedGroup.side}
                    onChange={(e) =>
                      onUpdateGroup({ ...selectedGroup, side: e.target.value as GuestSide })
                    }
                    className="mt-1 w-full rounded-md border-[1.5px] border-[#1C1917] bg-[#FAF5EE] px-1.5 py-1 text-[12px] font-semibold text-[#1C1917]"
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
                    ['prefersWarm', 'Warm'],
                    ['prefersQuiet', 'Quiet'],
                  ] as const
                ).map(([field, label]) => (
                  <button
                    key={field}
                    onClick={() => onUpdateGroup({ ...selectedGroup, [field]: !selectedGroup[field] })}
                    className={`rounded-md border border-[#1C1917] px-2 py-1 text-[10px] font-bold ${
                      selectedGroup[field] ? 'bg-[#F5CD6B] text-[#1C1917]' : 'bg-[#FAF5EE] text-[#57534E]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="mt-3 border-t border-[#E5DDD2] pt-2">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase text-[#57534E]">
                  <span>Add / Remove Rivalry</span>
                  <Plus className="h-3 w-3" />
                </div>
                <select
                  value=""
                  onChange={(e) => e.target.value && toggleRival(selectedGroup, e.target.value)}
                  className="mt-1 w-full rounded-md border-[1.5px] border-[#1C1917] bg-[#FAF5EE] px-2 py-1 text-[11px] text-[#1C1917]"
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
                    {selectedGroup.avoidGroupIds.map((rid) => (
                      <button
                        key={rid}
                        onClick={() => toggleRival(selectedGroup, rid)}
                        className="rounded border border-[#1C1917] bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-bold text-[#991B1B]"
                      >
                        {groups.find((x) => x.id === rid)?.name ?? rid} ×
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="mt-3 flex justify-end border-t border-[#E5DDD2] pt-2">
                <button
                  onClick={() => {
                    onDeleteGroup(selectedGroup.id);
                    setSelectedGroupId(null);
                  }}
                  className="flex items-center gap-1 rounded px-2 py-1 text-[11px] font-bold text-[#B91C1C] hover:bg-[#FEE2E2]"
                >
                  <Trash2 className="h-3 w-3" /> Delete Group
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex h-[38px] shrink-0 items-center justify-between gap-3 border-t-[1.5px] border-[#1C1917] bg-[#FFFDF9] px-3.5 text-[11px] font-medium text-[#44403C]">
          <div className="flex items-center gap-3.5 overflow-x-auto whitespace-nowrap">
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-full border border-[#1C1917] bg-[#F5CD6B]" /> Tier 1
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-full border border-[#1C1917] bg-[#BDD8EC]" /> Tier 2
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-full border border-[#1C1917] bg-[#ECEAE2]" /> Tier 3
            </span>
            <span className="h-3 w-px bg-[#D6CBC0]" />
            <span className="font-semibold text-[#15803D]">― Bond</span>
            <span className="font-semibold text-[#DC2626]">--- Rivalry</span>
          </div>
          <span className="hidden shrink-0 text-[10.5px] text-[#78716C] lg:inline">
            Labels show on hover, selection, new adds, &amp; rivalries
          </span>
        </div>
      </section>
    </div>
  );
}
