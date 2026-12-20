import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Flame,
  Lock,
  MessageSquareHeart,
  MoveRight,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  UserPlus,
  Volume2,
  Wind,
  X,
} from 'lucide-react';
import { LAST_MINUTE_GUPTA_PRESET } from '@shared/seedData.ts';
import type {
  ConflictEdge,
  DiffReport,
  GuestGroup,
  SeatingPlan,
  ShiftEvaluation,
  VenueMap,
} from '@shared/schema.ts';
import { FloorPlanSvg } from './FloorPlanSvg.tsx';
import type { OverlayToggles } from './FloorPlanSvg.tsx';

export type ChaosMode = 'rsvp_diff' | 'drama_radar' | 'shift_advisor';
type InspectorTab = 'table' | 'why' | 'issues';

interface SeatingHallScreenProps {
  isChaosView: boolean;
  chaosMode: ChaosMode;
  onChangeChaosMode: (mode: ChaosMode) => void;
  venue: VenueMap;
  plan: SeatingPlan;
  groups: GuestGroup[];
  conflicts: ConflictEdge[];
  selectedTableId: string | null;
  selectedGroupId: string | null;
  diffReport: DiffReport | null;
  shiftEval: ShiftEvaluation | null;
  onSelectTable: (tableId: string) => void;
  onSelectGroup: (groupId: string) => void;
  onToggleLock: (tableId: string) => void;
  onToggleWheelchair: (tableId: string) => void;
  onMoveGroup: (groupId: string, targetTableId: string) => void;
  onReSolve: () => void;
  onPreviewRsvp: (newGroup: GuestGroup) => void;
  onApplyDiff: () => void;
  onCancelDiff: () => void;
  onEvaluateShift: (groupId: string, targetTableId: string) => void;
  onApplyShiftAlternative: () => void;
  onTriggerDemoConflict: () => void;
  onGoToChaos: () => void;
  onGoToVenue?: () => void;
  onGoToGuests?: () => void;
}

export function SeatingHallScreen({
  isChaosView,
  chaosMode,
  onChangeChaosMode,
  venue,
  plan,
  groups,
  conflicts,
  selectedTableId,
  selectedGroupId,
  diffReport,
  shiftEval,
  onSelectTable,
  onSelectGroup,
  onToggleLock,
  onToggleWheelchair,
  onMoveGroup,
  onReSolve,
  onPreviewRsvp,
  onApplyDiff,
  onCancelDiff,
  onEvaluateShift,
  onApplyShiftAlternative,
  onTriggerDemoConflict,
  onGoToChaos,
  onGoToVenue,
  onGoToGuests,
}: SeatingHallScreenProps) {
  const [overlays, setOverlays] = useState<OverlayToggles>({
    draft: true,
    warmth: true,
    noise: true,
    drama: true,
  });
  const [tab, setTab] = useState<InspectorTab>('table');
  const [movingGroupId, setMovingGroupId] = useState<string | null>(null);

  const [rsvpName, setRsvpName] = useState(LAST_MINUTE_GUPTA_PRESET.name);
  const [rsvpCount, setRsvpCount] = useState(LAST_MINUTE_GUPTA_PRESET.headcount);
  const [rsvpWheelchair, setRsvpWheelchair] = useState(true);
  const [rsvpElderly, setRsvpElderly] = useState(true);

  const resolvedGroups = plan.resolvedGroups ?? groups;
  const [shiftGroupId, setShiftGroupId] = useState<string>(
    resolvedGroups.find((g) => g.id === 'g-sharma-uncle')?.id ?? resolvedGroups[0]?.id ?? ''
  );
  const [shiftTargetTableId, setShiftTargetTableId] = useState<string>(() => {
    const verma = plan.assignments.find((a) => a.groupId === 'g-verma-uncle');
    return verma?.tableId ?? plan.tables[0]?.id ?? '';
  });
  const [copiedReply, setCopiedReply] = useState(false);

  const activePlan =
    isChaosView && chaosMode === 'rsvp_diff' && diffReport ? diffReport.proposedPlan : plan;

  const activeGroups = activePlan.resolvedGroups ?? resolvedGroups;
  const groupMap = useMemo(() => new Map(activeGroups.map((g) => [g.id, g])), [activeGroups]);
  const selectedTable =
    activePlan.tables.find((t) => t.id === selectedTableId) ?? activePlan.tables[0] ?? null;
  const selectedAssignment = activePlan.assignments.find((a) => a.groupId === selectedGroupId) ?? null;
  const selectedGroup = selectedGroupId ? groupMap.get(selectedGroupId) ?? null : null;

  const handleCopyReply = async () => {
    if (!shiftEval?.politeGuestReply) return;
    await navigator.clipboard?.writeText(shiftEval.politeGuestReply);
    setCopiedReply(true);
    setTimeout(() => setCopiedReply(false), 1800);
  };

  const handleRunDemoShift = () => {
    const sharma = activeGroups.find((g) => g.id === 'g-sharma-uncle');
    const vermaAssign = plan.assignments.find((a) => a.groupId === 'g-verma-uncle');
    if (sharma && vermaAssign) {
      setShiftGroupId(sharma.id);
      setShiftTargetTableId(vermaAssign.tableId);
      onEvaluateShift(sharma.id, vermaAssign.tableId);
    } else if (activeGroups[0] && plan.tables[0]) {
      onEvaluateShift(activeGroups[0].id, plan.tables[0].id);
    }
  };

  const scoreBars = [
    { label: 'Warmth', val: activePlan.scores.warmth, color: 'bg-[#E5A93C]' },
    { label: 'Accessibility', val: activePlan.scores.accessibility, color: 'bg-[#4BA3E3]' },
    { label: 'Quiet Comfort', val: activePlan.scores.quietComfort, color: 'bg-[#9D6CE8]' },
    {
      label: 'Zero-Drama',
      val: activePlan.scores.zeroDrama,
      color: activePlan.scores.zeroDrama < 100 ? 'bg-[#F05252]' : 'bg-[#34C78D]',
    },
  ];

  const addedRsvpAssign = diffReport
    ? diffReport.proposedPlan.assignments.find((a) => a.groupId === diffReport.addedGroupId)
    : undefined;
  const addedRsvpTable = addedRsvpAssign
    ? diffReport?.proposedPlan.tables.find((t) => t.id === addedRsvpAssign.tableId)
    : undefined;

  const selectedTableSeatsUsed = selectedTable
    ? selectedTable.assignedGroupIds.reduce((s, id) => s + (groupMap.get(id)?.headcount ?? 0), 0)
    : 0;
  const selectedTableOpen = selectedTable
    ? Math.max(0, selectedTable.capacity - selectedTableSeatsUsed)
    : 0;

  const handleInspectGrandfather = () => {
    const gp =
      activeGroups.find((g) => g.id === 'g-dadi-dada') ??
      activeGroups.find((g) => g.id === 'g-nana-nani') ??
      activeGroups.find((g) => /dadi|dada|nani|nana|grandparent/i.test(g.relation + ' ' + g.name));
    if (!gp) return;
    onSelectGroup(gp.id);
    const assign = activePlan.assignments.find((a) => a.groupId === gp.id);
    if (assign) onSelectTable(assign.tableId);
    setTab('why');
  };

  if (plan.tables.length === 0 || plan.assignments.length === 0) {
    return (
      <div className="flex h-full w-full items-center justify-center p-6">
        <div className="studio-panel max-w-md rounded-xl p-6 text-center">
          <h2 className="text-[16px] font-semibold text-slate-100">
            No Live Seating Plan Yet
          </h2>
          <p className="mt-1.5 text-[12px] text-slate-400">
            Scan a hall photo in <strong className="text-slate-200">1 Venue</strong> and add guests via diary scan or voice in{' '}
            <strong className="text-slate-200">2 Guests</strong>, then click Generate Seating Plan.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            {onGoToVenue && (
              <button
                onClick={onGoToVenue}
                className="rounded-lg bg-[#E5A93C] px-3.5 py-2 text-[12px] font-semibold text-[#0D1015] hover:brightness-110"
              >
                Go to Venue
              </button>
            )}
            {onGoToGuests && (
              <button
                onClick={onGoToGuests}
                className="rounded-lg border border-line bg-[#1A202B] px-3.5 py-2 text-[12px] font-medium text-slate-200 hover:bg-[#232B38]"
              >
                Go to Guests
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-2.5 overflow-hidden p-3">
      {/* Slim Single-Row Harmony Score Strip */}
      <div className="studio-panel flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-2">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2.5 border-r border-line pr-4">
            {/* Crisp mini radial gauge around Harmony Score */}
            <div className="relative flex h-10 w-10 items-center justify-center">
              <svg width="40" height="40" viewBox="0 0 40 40" className="-rotate-90">
                <circle cx="20" cy="20" r="16" fill="none" stroke="#232B38" strokeWidth="3.2" />
                <circle
                  cx="20"
                  cy="20"
                  r="16"
                  fill="none"
                  stroke={activePlan.scores.overall >= 85 ? '#34C78D' : '#E5A93C'}
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 16}
                  strokeDashoffset={2 * Math.PI * 16 * (1 - activePlan.scores.overall / 100)}
                />
              </svg>
              <span className="absolute text-[12px] font-bold tabular-nums text-slate-50">
                {activePlan.scores.overall}
              </span>
            </div>
            <div className="leading-tight">
              <div className="text-[11px] font-semibold text-slate-100">Harmony</div>
              <div className="text-[10px] tabular-nums text-slate-400">
                {activePlan.assignments.reduce((s, a) => s + a.seatsUsed, 0)} seated
              </div>
            </div>
          </div>

          <div className="hidden items-center gap-4 sm:flex">
            {scoreBars.map((b) => (
              <div key={b.label} className="w-20 lg:w-24">
                <div className="flex items-center justify-between text-[10px] font-medium">
                  <span className="text-slate-400">{b.label}</span>
                  <span className="tabular-nums text-slate-200">{b.val}%</span>
                </div>
                <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[#232B38]">
                  <div
                    className={`h-full rounded-full transition-all ${b.color}`}
                    style={{ width: `${b.val}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {(
            [
              ['draft', 'Draft', Wind, 'border-[#4BA3E3]/45 bg-[#4BA3E3]/15 text-[#7DD3FC]'],
              ['warmth', 'Warmth', Flame, 'border-[#E5A93C]/45 bg-[#E5A93C]/15 text-[#FDE68A]'],
              ['noise', 'DJ Noise', Volume2, 'border-[#9D6CE8]/45 bg-[#9D6CE8]/15 text-[#DDD6FE]'],
              [
                'drama',
                `Drama Radar${conflicts.length > 0 ? ` (${conflicts.length})` : ''}`,
                ShieldAlert,
                conflicts.length > 0
                  ? 'border-[#F05252]/55 bg-[#F05252]/15 text-red-200'
                  : 'border-[#34C78D]/40 bg-[#34C78D]/10 text-[#34C78D]',
              ],
            ] as const
          ).map(([key, label, Icon, activeCls]) => {
            const on = overlays[key];
            return (
              <button
                key={key}
                onClick={() => setOverlays((o) => ({ ...o, [key]: !o[key] }))}
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                  on ? activeCls : 'border-line bg-[#1A202B] text-slate-500'
                }`}
              >
                <Icon className="h-3 w-3" />
                {label}
              </button>
            );
          })}

          <button
            onClick={onReSolve}
            className="ml-1 flex items-center gap-1 rounded-md border border-line bg-[#1A202B] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-[#232B38]"
            title="Re-run solver keeping locked VIP tables frozen"
          >
            <RefreshCw className="h-3 w-3" /> Re-Solve
          </button>

          {!isChaosView && (
            <button
              onClick={onGoToChaos}
              className="flex items-center gap-1 rounded-md bg-[#E5A93C] px-2.5 py-1 text-[11px] font-semibold text-[#0D1015] hover:brightness-110"
            >
              Chaos <ArrowRight className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Screen 4 Chaos Trio Mode Bar */}
      {isChaosView && (
        <div className="studio-panel flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-1.5">
          <div className="flex items-center gap-1">
            {(
              [
                ['rsvp_diff', 'RSVP Diff', UserPlus],
                ['drama_radar', 'Drama Radar', ShieldAlert],
                ['shift_advisor', 'Can I Shift?', MessageSquareHeart],
              ] as const
            ).map(([id, label, Icon]) => {
              const active = chaosMode === id;
              return (
                <button
                  key={id}
                  onClick={() => onChangeChaosMode(id)}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition ${
                    active
                      ? 'bg-[#1A202B] text-[#E5A93C] ring-1 ring-[#E5A93C]/40'
                      : 'text-slate-400 hover:bg-[#1A202B]/60 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              );
            })}
          </div>
          <span className="hidden text-[11px] text-slate-400 sm:inline">
            Click a table&apos;s <span className="font-semibold text-[#E5A93C]">L</span> pin to lock VIP seats
          </span>
        </div>
      )}

      {/* Main Split: 1000×700 Floor Plan + Clean 320px Inspector Drawer */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden md:grid-cols-[1fr_320px]">
        <div className="relative flex min-h-0 min-w-0 flex-col overflow-hidden">
          <FloorPlanSvg
            venue={venue}
            tables={activePlan.tables}
            groups={activeGroups}
            overlays={overlays}
            selectedTableId={selectedTable?.id ?? null}
            onSelectTable={(tid) => {
              onSelectTable(tid);
              setTab('table');
            }}
            onToggleLock={onToggleLock}
            onMoveGroupDrop={(gid, tid) => onMoveGroup(gid, tid)}
            conflicts={conflicts}
            diffReport={isChaosView && chaosMode === 'rsvp_diff' ? diffReport : null}
            highlightTargetTableId={
              isChaosView && chaosMode === 'shift_advisor' && shiftEval ? shiftEval.targetTableId : null
            }
            highlightAlternativeTableId={
              isChaosView && chaosMode === 'shift_advisor' && shiftEval?.bestAlternativeTableId
                ? shiftEval.bestAlternativeTableId
                : null
            }
            highlightBlocked={Boolean(shiftEval && !shiftEval.allowed)}
            showOccupancy
          />

          {/* Compact Conflict Alert Bar */}
          {conflicts.length > 0 && (
            <div className="absolute left-3 right-3 top-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F05252]/55 bg-[#2A1215]/95 px-3 py-2 text-[11px] text-red-100 shadow-lg backdrop-blur-sm">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#F05252]" />
                <span className="font-medium">{conflicts[0].message}</span>
              </div>
              {conflicts[0].suggestedTableId && conflicts[0].suggestedTableNumber && (
                <button
                  onClick={() => onMoveGroup(conflicts[0].groupId, conflicts[0].suggestedTableId!)}
                  className="shrink-0 rounded-md bg-[#34C78D] px-2.5 py-1 text-[11px] font-semibold text-[#0D1015] hover:brightness-110"
                >
                  Move to Table #{conflicts[0].suggestedTableNumber}
                </button>
              )}
            </div>
          )}

          {/* Clean Bottom Impact Bar (sits cleanly above the 38px footer legend) */}
          {isChaosView && chaosMode === 'rsvp_diff' && diffReport && (
            <div className="shrink-0 border-x border-b border-line bg-[#13171F] px-3.5 py-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3.5 text-[11px]">
                  <span className="tabular-nums">
                    <strong className="text-[14px] text-[#34C78D]">
                      +{diffReport.impact.addedGuests}
                    </strong>{' '}
                    <span className="text-slate-400">Added</span>
                  </span>
                  <span className="tabular-nums">
                    <strong className="text-[14px] text-[#E5A93C]">
                      {diffReport.impact.existingGuestsMoved}
                    </strong>{' '}
                    <span className="text-slate-400">Moved</span>
                  </span>
                  <span className="tabular-nums">
                    <strong className="text-[14px] text-[#34C78D]">
                      {diffReport.impact.hardConstraintsPct}%
                    </strong>{' '}
                    <span className="text-slate-400">Hard Rules Kept</span>
                  </span>
                  <span className="rounded-md bg-[#34C78D]/15 px-2 py-0.5 text-[10px] font-semibold text-[#34C78D]">
                    {diffReport.impact.disruptionLabel} Disruption
                  </span>
                  {addedRsvpTable && (
                    <span className="hidden text-[11px] text-slate-300 xl:inline">
                      Seated at <strong className="text-slate-50">Table #{addedRsvpTable.number}</strong>
                      {addedRsvpTable.isReserve ? ' (Reserve)' : ''}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={onCancelDiff}
                    className="rounded-md border border-line bg-[#1A202B] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-[#232B38]"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={onApplyDiff}
                    className="rounded-md bg-[#34C78D] px-3 py-1 text-[11px] font-semibold text-[#0D1015] hover:brightness-110"
                  >
                    Apply Changes
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Side-by-Side Diplomatic Reply Cards below map (never blocking highlighted tables!) */}
          {isChaosView && chaosMode === 'shift_advisor' && shiftEval && (
            <div className="mt-2 grid shrink-0 grid-cols-1 gap-2 lg:grid-cols-2">
              <div
                className={`rounded-xl border p-2.5 text-[11px] leading-relaxed ${
                  shiftEval.allowed
                    ? 'border-[#34C78D]/40 bg-[#10221C] text-emerald-100'
                    : 'border-[#F05252]/40 bg-[#251316] text-red-100'
                }`}
              >
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide">
                  {shiftEval.allowed ? (
                    <ShieldCheck className="h-3.5 w-3.5 text-[#34C78D]" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 text-[#F05252]" />
                  )}
                  Private Host Note (Internal Truth)
                </div>
                {shiftEval.privateHostReason}
              </div>

              <div className="rounded-xl border border-[#E5A93C]/35 bg-[#201A10] p-2.5 text-[11px] leading-relaxed text-amber-50">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[#E5A93C]">
                    Polite Guest Reply (Copy-Ready)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={handleCopyReply}
                      className="flex items-center gap-1 rounded border border-[#E5A93C]/30 bg-[#E5A93C]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#E5A93C] hover:bg-[#E5A93C]/20"
                    >
                      {copiedReply ? <Check className="h-2.5 w-2.5" /> : <Copy className="h-2.5 w-2.5" />}
                      {copiedReply ? 'Copied' : 'Copy'}
                    </button>
                    {shiftEval.bestAlternativeTableNumber && (
                      <button
                        onClick={onApplyShiftAlternative}
                        className="rounded bg-[#34C78D] px-2 py-0.5 text-[10px] font-semibold text-[#0D1015] hover:brightness-110"
                      >
                        Apply Alternative Table #{shiftEval.bestAlternativeTableNumber}
                      </button>
                    )}
                  </div>
                </div>
                &ldquo;{shiftEval.politeGuestReply}&rdquo;
              </div>
            </div>
          )}
        </div>

        {/* Right 320px Inspector Drawer */}
        <aside className="studio-panel flex min-h-0 flex-col gap-3 overflow-hidden rounded-xl p-3">
          {/* Chaos Controls */}
          {isChaosView && chaosMode === 'rsvp_diff' && (
            <div className="studio-card shrink-0 space-y-2 rounded-lg p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[#E5A93C]">
                  <UserPlus className="h-3.5 w-3.5" /> Last-Minute RSVP
                </span>
              </div>
              <button
                onClick={() => {
                  setRsvpName(LAST_MINUTE_GUPTA_PRESET.name);
                  setRsvpCount(LAST_MINUTE_GUPTA_PRESET.headcount);
                  setRsvpWheelchair(true);
                  setRsvpElderly(true);
                }}
                className="w-full rounded-md border border-[#E5A93C]/30 bg-[#E5A93C]/10 px-2 py-1 text-left text-[10px] font-medium text-[#E5A93C] hover:bg-[#E5A93C]/20"
              >
                Load Last-Minute Gupta Family (6 · 1 Wheelchair)
              </button>
              <div className="grid grid-cols-[1fr_56px] gap-1.5">
                <input
                  value={rsvpName}
                  onChange={(e) => setRsvpName(e.target.value)}
                  className="rounded-md border border-line bg-[#0D1015] px-2 py-1 text-[12px] text-slate-100"
                  placeholder="Family name"
                />
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={rsvpCount}
                  onChange={(e) => setRsvpCount(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                  className="rounded-md border border-line bg-[#0D1015] px-1.5 py-1 text-[12px] font-semibold tabular-nums text-slate-100"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setRsvpWheelchair((v) => !v)}
                  className={`rounded-md px-2 py-1 text-[10px] font-medium ${
                    rsvpWheelchair
                      ? 'bg-[#4BA3E3]/20 text-[#7DD3FC] ring-1 ring-[#4BA3E3]/40'
                      : 'bg-[#13171F] text-slate-400'
                  }`}
                >
                  ♿ Wheelchair
                </button>
                <button
                  onClick={() => setRsvpElderly((v) => !v)}
                  className={`rounded-md px-2 py-1 text-[10px] font-medium ${
                    rsvpElderly
                      ? 'bg-[#E5A93C]/20 text-[#E5A93C] ring-1 ring-[#E5A93C]/40'
                      : 'bg-[#13171F] text-slate-400'
                  }`}
                >
                  Elderly
                </button>
              </div>
              <button
                onClick={() =>
                  onPreviewRsvp({
                    id: `rsvp-${Date.now().toString(36)}`,
                    name: rsvpName.trim() || 'Gupta Family',
                    headcount: rsvpCount,
                    relation: 'Family Friends (VIP)',
                    vipTier: 2,
                    side: 'bride',
                    hasElderly: rsvpElderly,
                    needsWheelchair: rsvpWheelchair,
                    prefersWarm: rsvpElderly,
                    prefersQuiet: rsvpElderly,
                    avoidGroupIds: [],
                    bondGroupIds: [],
                    isLastMinute: true,
                  })
                }
                className="w-full rounded-lg bg-[#E5A93C] py-1.5 text-[12px] font-semibold text-[#0D1015] hover:brightness-110"
              >
                Preview Reshuffle
              </button>
            </div>
          )}

          {isChaosView && chaosMode === 'drama_radar' && (
            <div className="studio-card shrink-0 space-y-2 rounded-lg p-3">
              <div className="flex items-center justify-between text-[12px] font-semibold text-[#F05252]">
                <span className="flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5" /> Drama Radar
                </span>
                <span className="text-[11px] tabular-nums text-slate-400">{conflicts.length} active</span>
              </div>
              <p className="text-[11px] text-slate-400">
                Drag a family onto a rival table or trigger the live test:
              </p>
              <button
                onClick={onTriggerDemoConflict}
                className="w-full rounded-lg border border-[#F05252]/40 bg-[#F05252]/15 py-1.5 text-[11px] font-semibold text-red-200 hover:bg-[#F05252]/25"
              >
                Simulate Sharma → Verma
              </button>
            </div>
          )}

          {isChaosView && chaosMode === 'shift_advisor' && (
            <div className="studio-card shrink-0 space-y-2 rounded-lg p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[#34C78D]">
                  <MessageSquareHeart className="h-3.5 w-3.5" /> Request Check
                </span>
                <button
                  onClick={handleRunDemoShift}
                  className="rounded bg-[#E5A93C]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#E5A93C] hover:bg-[#E5A93C]/25"
                >
                  Sharma → Verma
                </button>
              </div>
              <select
                value={shiftGroupId}
                onChange={(e) => setShiftGroupId(e.target.value)}
                className="w-full rounded-md border border-line bg-[#0D1015] px-2 py-1 text-[11px] text-slate-100"
              >
                {activeGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.headcount})
                  </option>
                ))}
              </select>
              <div className="flex gap-1.5">
                <select
                  value={shiftTargetTableId}
                  onChange={(e) => setShiftTargetTableId(e.target.value)}
                  className="flex-1 rounded-md border border-line bg-[#0D1015] px-2 py-1 text-[11px] text-slate-100"
                >
                  {plan.tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      Table {t.number} ({t.zone}{t.locked ? ' · L' : ''})
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => onEvaluateShift(shiftGroupId, shiftTargetTableId)}
                  className="shrink-0 rounded-md bg-[#34C78D] px-2.5 py-1 text-[11px] font-semibold text-[#0D1015] hover:brightness-110"
                >
                  Evaluate Shift
                </button>
              </div>
            </div>
          )}

          {/* 3-Tab Inspector Switcher */}
          <div className="grid shrink-0 grid-cols-3 gap-1 rounded-lg border border-line bg-[#0D1015] p-1">
            {(
              [
                ['table', 'Table'],
                ['why', 'Why This Seat?'],
                ['issues', `Compromises (${activePlan.compromises.length + activePlan.deadlocks.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`rounded-md py-1.5 text-[10px] font-semibold transition ${
                  tab === id ? 'bg-[#1A202B] text-slate-50' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Scrollable Tab Body */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
            {tab === 'table' && selectedTable && (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[14px] font-semibold text-slate-50">
                      {selectedTable.label}{' '}
                      <span className="text-[11px] font-normal tabular-nums text-slate-400">
                        · {selectedTableOpen}/{selectedTable.capacity} open
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1 text-[10px] font-medium">
                      <span className="rounded bg-[#1A202B] px-1.5 py-0.5 uppercase text-slate-300">
                        {selectedTable.zone}
                      </span>
                      {selectedTable.isWarm && (
                        <span className="rounded bg-[#E5A93C]/15 px-1.5 py-0.5 text-[#E5A93C]">Warm</span>
                      )}
                      {selectedTable.isDrafty && (
                        <span className="rounded bg-[#4BA3E3]/15 px-1.5 py-0.5 text-[#4BA3E3]">Draft</span>
                      )}
                      {selectedTable.isLoud && (
                        <span className="rounded bg-[#9D6CE8]/15 px-1.5 py-0.5 text-[#9D6CE8]">DJ Loud</span>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <button
                      onClick={() => onToggleWheelchair(selectedTable.id)}
                      className={`rounded-md border px-2 py-1 text-[11px] ${
                        selectedTable.wheelchairAccessible
                          ? 'border-[#4BA3E3]/50 bg-[#4BA3E3]/15 text-[#7DD3FC]'
                          : 'border-line bg-[#1A202B] text-slate-500'
                      }`}
                      title="Toggle wheelchair accessibility"
                    >
                      ♿
                    </button>
                    <button
                      onClick={() => onToggleLock(selectedTable.id)}
                      className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                        selectedTable.locked
                          ? 'border-[#E5A93C]/50 bg-[#E5A93C]/15 text-[#E5A93C]'
                          : 'border-line bg-[#1A202B] text-slate-400'
                      }`}
                    >
                      {selectedTable.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                    </button>
                  </div>
                </div>

                {/* Mini Top-Down Seat Map Preview for Selected Table */}
                {(() => {
                  const seatCols: string[] = [];
                  selectedTable.assignedGroupIds.forEach((gid) => {
                    const grp = groupMap.get(gid);
                    if (!grp) return;
                    const c = grp.vipTier === 1 ? '#E5A93C' : grp.vipTier === 2 ? '#4BA3E3' : '#34C78D';
                    for (let k = 0; k < grp.headcount; k++) seatCols.push(c);
                  });
                  return (
                    <div className="studio-card flex items-center gap-3 rounded-lg p-2.5">
                      <svg width="78" height="78" viewBox="-42 -42 84 84" className="shrink-0">
                        <circle r="22" fill="#141923" stroke="#364155" strokeWidth="1.4" />
                        <text y="4" textAnchor="middle" fill="#F8FAFC" fontSize="12" fontWeight="700">
                          T{selectedTable.number}
                        </text>
                        {Array.from({ length: selectedTable.capacity }, (_, i) => {
                          const deg = (i / selectedTable.capacity) * 360 - 90;
                          const col = seatCols[i];
                          return (
                            <g key={i} transform={`rotate(${deg}) translate(31, 0)`}>
                              <rect
                                x="-3"
                                y="-5.2"
                                width="6"
                                height="10.4"
                                rx="2.4"
                                fill={col || '#1B2230'}
                                stroke={col ? '#0B0E14' : '#3D485E'}
                                strokeWidth="0.9"
                              />
                            </g>
                          );
                        })}
                      </svg>
                      <div className="space-y-1 text-[10.5px] text-slate-300">
                        <div className="font-semibold text-slate-100">Seat Layout</div>
                        <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#E5A93C]" /> Tier 1 VIP</div>
                        <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#4BA3E3]" /> Tier 2 Family</div>
                        <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#34C78D]" /> Tier 3 Friends</div>
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-2">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                    Seated Families ({selectedTable.assignedGroupIds.length})
                  </div>
                  {selectedTable.assignedGroupIds.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-line p-4 text-center text-[11px] text-slate-500">
                      Open table ({selectedTable.capacity} seats)
                    </div>
                  ) : (
                    selectedTable.assignedGroupIds.map((gid) => {
                      const g = groupMap.get(gid);
                      if (!g) return null;
                      return (
                        <div
                          key={gid}
                          draggable
                          onDragStart={(e) => e.dataTransfer.setData('text/shaadi-group-id', gid)}
                          className="studio-card cursor-grab rounded-lg p-2.5 transition hover:border-[#E5A93C]/45 active:cursor-grabbing"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              onClick={() => {
                                onSelectGroup(gid);
                                setTab('why');
                              }}
                              className="text-left"
                            >
                              <div className="text-[12px] font-semibold text-slate-100 hover:text-[#E5A93C]">
                                {g.name}
                              </div>
                              <div className="text-[10px] tabular-nums text-slate-400">
                                {g.headcount} seats · Tier {g.vipTier}
                                {g.needsWheelchair ? ' · ♿' : ''}
                                {g.hasElderly ? ' · Elderly' : ''}
                              </div>
                            </button>
                            <button
                              onClick={() => setMovingGroupId(movingGroupId === gid ? null : gid)}
                              className="flex shrink-0 items-center gap-1 rounded border border-line bg-[#13171F] px-1.5 py-1 text-[10px] text-slate-300 hover:bg-[#232B38]"
                            >
                              {movingGroupId === gid ? <X className="h-3 w-3" /> : <MoveRight className="h-3 w-3" />}
                              Move
                            </button>
                          </div>
                          {movingGroupId === gid && (
                            <select
                              value=""
                              onChange={(e) => {
                                if (e.target.value) {
                                  onMoveGroup(gid, e.target.value);
                                  setMovingGroupId(null);
                                }
                              }}
                              className="mt-2 w-full rounded-md border border-line bg-[#0D1015] px-2 py-1 text-[11px] text-slate-100"
                            >
                              <option value="">Choose target table...</option>
                              {activePlan.tables
                                .filter((t) => t.id !== selectedTable.id)
                                .map((t) => (
                                  <option key={t.id} value={t.id}>
                                    Table {t.number} ({t.zone}{t.wheelchairAccessible ? ' · ♿' : ''})
                                  </option>
                                ))}
                            </select>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {tab === 'why' && (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleInspectGrandfather}
                  className="w-full rounded-lg border border-[#E5A93C]/35 bg-[#E5A93C]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#E5A93C] hover:bg-[#E5A93C]/20"
                >
                  Inspect Grandfather (Dadi &amp; Dada)
                </button>
                {selectedGroup && selectedAssignment ? (
                  <>
                    <div className="studio-card rounded-lg p-2.5">
                      <div className="text-[13px] font-semibold text-[#E5A93C]">
                        {selectedGroup.name}
                      </div>
                      <div className="text-[11px] tabular-nums text-slate-400">
                        {selectedAssignment.seatsUsed} seats · Table{' '}
                        {activePlan.tables.find((t) => t.id === selectedAssignment.tableId)?.number}
                      </div>
                    </div>
                    {selectedAssignment.reasons.map((r, i) => (
                      <div
                        key={i}
                        className="flex items-start gap-2 rounded-lg border border-[#34C78D]/20 bg-[#34C78D]/5 px-2.5 py-2 text-[11px] text-slate-200"
                      >
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#34C78D]" />
                        <span>{r}</span>
                      </div>
                    ))}
                    {selectedAssignment.compromise && (
                      <div className="rounded-lg border border-[#E5A93C]/30 bg-[#E5A93C]/10 px-2.5 py-2 text-[11px] text-amber-100">
                        <strong>Trade-off:</strong> {selectedAssignment.compromise}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="rounded-lg border border-dashed border-line p-5 text-center text-[11px] text-slate-400">
                    Click any family in <strong>Table</strong> to see why it was placed there.
                  </div>
                )}
              </div>
            )}

            {tab === 'issues' && (
              <div className="space-y-2">
                {activePlan.deadlocks.length === 0 && activePlan.compromises.length === 0 && (
                  <div className="rounded-lg border border-[#34C78D]/30 bg-[#34C78D]/10 p-4 text-center text-[11px] text-[#34C78D]">
                    Zero deadlocks or compromises.
                  </div>
                )}
                {activePlan.deadlocks.map((d, i) => (
                  <div
                    key={`${d.groupId}-${i}`}
                    className="rounded-lg border border-[#F05252]/40 bg-[#F05252]/10 p-2.5 text-[11px]"
                  >
                    <div className="font-semibold text-red-200">Deadlock: {d.groupName}</div>
                    <div className="mt-0.5 text-red-100/90">{d.message}</div>
                    <div className="mt-1 text-[#E5A93C]">Fix: {d.suggestedFix}</div>
                  </div>
                ))}
                {activePlan.compromises.map((c, i) => (
                  <div
                    key={`${c.groupId}-${i}`}
                    className="rounded-lg border border-[#E5A93C]/30 bg-[#E5A93C]/10 p-2.5 text-[11px]"
                  >
                    <div className="font-semibold text-[#E5A93C]">{c.groupName}</div>
                    <div className="mt-0.5 text-slate-200">{c.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
