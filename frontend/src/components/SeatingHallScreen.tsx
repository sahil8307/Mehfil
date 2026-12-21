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
  const selectedAssignment =
    activePlan.assignments.find((a) => a.groupId === selectedGroupId) ?? null;
  const selectedGroup = selectedGroupId ? groupMap.get(selectedGroupId) ?? null : null;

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

  const scoreBars = [
    { label: 'Warmth', val: activePlan.scores.warmth, color: 'bg-[#F5CD6B]' },
    { label: 'Accessibility', val: activePlan.scores.accessibility, color: 'bg-[#BDD8EC]' },
    { label: 'Quiet Comfort', val: activePlan.scores.quietComfort, color: 'bg-[#CEB5DF]' },
    {
      label: 'Zero-Drama',
      val: activePlan.scores.zeroDrama,
      color: activePlan.scores.zeroDrama < 100 ? 'bg-[#FCA5A5]' : 'bg-[#C4DFB2]',
    },
  ];

  if (plan.tables.length === 0 || plan.assignments.length === 0) {
    return (
      <div className="flex h-full w-full items-center justify-center p-6">
        <div className="studio-panel max-w-md rounded-2xl p-6 text-center">
          <h2 className="text-[16px] font-bold text-[#1C1917]">No Live Seating Plan Yet</h2>
          <p className="mt-1.5 text-[12px] text-[#57534E]">
            Scan a hall photo in <strong className="text-[#1C1917]">1 Venue</strong> and add guests
            in <strong className="text-[#1C1917]">2 Guests</strong>, then click Generate Seating Plan.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            {onGoToVenue && (
              <button
                onClick={onGoToVenue}
                className="neo-btn rounded-lg bg-[#F5CD6B] px-3.5 py-2 text-[12px] font-bold text-[#1C1917]"
              >
                Go to Venue
              </button>
            )}
            {onGoToGuests && (
              <button
                onClick={onGoToGuests}
                className="neo-btn rounded-lg bg-[#C4DFB2] px-3.5 py-2 text-[12px] font-bold text-[#1C1917]"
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
    <div className="flex h-full min-h-0 w-full flex-col gap-3 overflow-hidden p-3.5">
      {/* Slim Harmony Score Bar */}
      <div className="studio-panel flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-2">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2.5 border-r border-[#E5DDD2] pr-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border-[1.5px] border-[#1C1917] bg-[#C4DFB2] text-[13px] font-extrabold tabular-nums text-[#1C1917] shadow-[2px_2px_0px_#1C1917]">
              {activePlan.scores.overall}
            </div>
            <div className="leading-tight">
              <div className="text-[11px] font-bold text-[#1C1917]">Harmony</div>
              <div className="text-[10px] font-medium tabular-nums text-[#78716C]">
                {activePlan.assignments.reduce((s, a) => s + a.seatsUsed, 0)} seated
              </div>
            </div>
          </div>

          <div className="hidden items-center gap-3.5 sm:flex">
            {scoreBars.map((b) => (
              <div key={b.label} className="w-24">
                <div className="flex items-center justify-between text-[10px] font-semibold">
                  <span className="text-[#57534E]">{b.label}</span>
                  <span className="tabular-nums text-[#1C1917]">{b.val}%</span>
                </div>
                <div className="mt-1 h-2 w-full overflow-hidden rounded-full border border-[#1C1917] bg-[#FAF5EE]">
                  <div className={`h-full transition-all ${b.color}`} style={{ width: `${b.val}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['draft', 'Draft', Wind, 'bg-[#BDD8EC]'],
              ['warmth', 'Warmth', Flame, 'bg-[#F5CD6B]'],
              ['noise', 'DJ Noise', Volume2, 'bg-[#CEB5DF]'],
              [
                'drama',
                `Drama Radar${conflicts.length > 0 ? ` (${conflicts.length})` : ''}`,
                ShieldAlert,
                conflicts.length > 0 ? 'bg-[#FCA5A5]' : 'bg-[#C4DFB2]',
              ],
            ] as const
          ).map(([key, label, Icon, activeBg]) => (
            <button
              key={key}
              onClick={() => setOverlays((o) => ({ ...o, [key]: !o[key] }))}
              className={`flex items-center gap-1 rounded-md border-[1.2px] border-[#1C1917] px-2 py-1 text-[11px] font-semibold text-[#1C1917] transition ${
                overlays[key] ? `${activeBg} shadow-[1.5px_1.5px_0px_#1C1917]` : 'bg-[#FAF5EE] opacity-55'
              }`}
            >
              <Icon className="h-3 w-3" />
              {label}
            </button>
          ))}

          <button
            onClick={onReSolve}
            className="neo-btn ml-1 flex items-center gap-1 rounded-md bg-[#FFFDF9] px-2.5 py-1 text-[11px] font-semibold text-[#1C1917]"
          >
            <RefreshCw className="h-3 w-3" /> Re-Solve
          </button>

          {!isChaosView && (
            <button
              onClick={onGoToChaos}
              className="neo-btn flex items-center gap-1 rounded-md bg-[#F9B08E] px-2.5 py-1 text-[11px] font-bold text-[#1C1917]"
            >
              Chaos <ArrowRight className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Screen 4 Chaos Switcher */}
      {isChaosView && (
        <div className="studio-panel flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-1.5">
          <div className="flex items-center gap-1.5">
            {(
              [
                ['rsvp_diff', 'RSVP Diff', UserPlus, 'bg-[#F5CD6B]'],
                ['drama_radar', 'Drama Radar', ShieldAlert, 'bg-[#FCA5A5]'],
                ['shift_advisor', 'Can I Shift?', MessageSquareHeart, 'bg-[#C4DFB2]'],
              ] as const
            ).map(([id, label, Icon, activeBg]) => (
              <button
                key={id}
                onClick={() => onChangeChaosMode(id)}
                className={`flex items-center gap-1.5 rounded-lg border-[1.2px] px-2.5 py-1 text-[12px] font-bold transition ${
                  chaosMode === id
                    ? `border-[#1C1917] ${activeBg} text-[#1C1917] shadow-[2px_2px_0px_#1C1917]`
                    : 'border-transparent text-[#57534E] hover:bg-[#F3ECE2] hover:text-[#1C1917]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
          <span className="hidden text-[11px] font-medium text-[#78716C] sm:inline">
            Click a table&apos;s <strong className="text-[#1C1917]">L</strong> pin to lock VIP seats
          </span>
        </div>
      )}

      {/* Main Split: Planner Canvas + 320px Inspector */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 overflow-hidden md:grid-cols-[1fr_320px]">
        <div className="relative flex min-h-0 min-w-0 flex-col gap-2 overflow-hidden">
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

          {conflicts.length > 0 && (
            <div className="absolute left-3 right-14 top-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border-[1.5px] border-[#1C1917] bg-[#FEE2E2] px-3 py-2 text-[11px] font-semibold text-[#7F1D1D] shadow-[3px_3px_0px_#1C1917]">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC2626]" />
                <span>{conflicts[0].message}</span>
              </div>
              {conflicts[0].suggestedTableId && conflicts[0].suggestedTableNumber && (
                <button
                  onClick={() => onMoveGroup(conflicts[0].groupId, conflicts[0].suggestedTableId!)}
                  className="neo-btn shrink-0 rounded-md bg-[#C4DFB2] px-2.5 py-1 text-[11px] font-bold text-[#1C1917]"
                >
                  Move to Table #{conflicts[0].suggestedTableNumber}
                </button>
              )}
            </div>
          )}

          {/* Impact Bar for RSVP Diff */}
          {isChaosView && chaosMode === 'rsvp_diff' && diffReport && (
            <div className="studio-panel flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-2">
              <div className="flex flex-wrap items-center gap-3.5 text-[11px] font-medium text-[#44403C]">
                <span className="tabular-nums">
                  <strong className="text-[14px] text-[#15803D]">
                    +{diffReport.impact.addedGuests}
                  </strong>{' '}
                  Added
                </span>
                <span className="tabular-nums">
                  <strong className="text-[14px] text-[#B45309]">
                    {diffReport.impact.existingGuestsMoved}
                  </strong>{' '}
                  Moved
                </span>
                <span className="tabular-nums">
                  <strong className="text-[14px] text-[#15803D]">
                    {diffReport.impact.hardConstraintsPct}%
                  </strong>{' '}
                  Hard Rules Kept
                </span>
                <span className="rounded border border-[#1C1917] bg-[#C4DFB2] px-2 py-0.5 text-[10px] font-bold text-[#1C1917]">
                  {diffReport.impact.disruptionLabel} Disruption
                </span>
                {addedRsvpTable && (
                  <span className="hidden text-[11px] xl:inline">
                    Seated at <strong className="text-[#1C1917]">Table #{addedRsvpTable.number}</strong>
                    {addedRsvpTable.isReserve ? ' (Reserve)' : ''}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={onCancelDiff}
                  className="neo-btn rounded-md bg-[#FFFDF9] px-2.5 py-1 text-[11px] font-semibold text-[#1C1917]"
                >
                  Cancel
                </button>
                <button
                  onClick={onApplyDiff}
                  className="neo-btn rounded-md bg-[#C4DFB2] px-3 py-1 text-[11px] font-bold text-[#1C1917]"
                >
                  Apply Changes
                </button>
              </div>
            </div>
          )}

          {/* Side-by-Side Diplomatic Cards */}
          {isChaosView && chaosMode === 'shift_advisor' && shiftEval && (
            <div className="grid shrink-0 grid-cols-1 gap-2.5 lg:grid-cols-2">
              <div
                className={`rounded-xl border-[1.5px] border-[#1C1917] p-3 text-[11px] leading-relaxed shadow-[3px_3px_0px_#1C1917] ${
                  shiftEval.allowed ? 'bg-[#D4ECD0] text-[#14532D]' : 'bg-[#FEE2E2] text-[#7F1D1D]'
                }`}
              >
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide">
                  {shiftEval.allowed ? (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  )}
                  Private Host Note (Internal Truth)
                </div>
                {shiftEval.privateHostReason}
              </div>

              <div className="rounded-xl border-[1.5px] border-[#1C1917] bg-[#FCEBC0] p-3 text-[11px] leading-relaxed text-[#1C1917] shadow-[3px_3px_0px_#1C1917]">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-[#78350F]">
                    Polite Guest Reply (Copy-Ready)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={handleCopyReply}
                      className="flex items-center gap-1 rounded border border-[#1C1917] bg-[#FFFDF9] px-1.5 py-0.5 text-[10px] font-bold"
                    >
                      {copiedReply ? <Check className="h-2.5 w-2.5" /> : <Copy className="h-2.5 w-2.5" />}
                      {copiedReply ? 'Copied' : 'Copy'}
                    </button>
                    {shiftEval.bestAlternativeTableNumber && (
                      <button
                        onClick={onApplyShiftAlternative}
                        className="rounded border border-[#1C1917] bg-[#C4DFB2] px-2 py-0.5 text-[10px] font-bold"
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

        {/* Right 320px Stationery Inspector Drawer */}
        <aside className="studio-panel flex min-h-0 flex-col gap-3 overflow-hidden rounded-xl p-3">
          {isChaosView && chaosMode === 'rsvp_diff' && (
            <div className="studio-card shrink-0 space-y-2 rounded-lg p-3">
              <span className="flex items-center gap-1.5 text-[12px] font-bold text-[#1C1917]">
                <UserPlus className="h-3.5 w-3.5" /> Last-Minute RSVP
              </span>
              <button
                onClick={() => {
                  setRsvpName(LAST_MINUTE_GUPTA_PRESET.name);
                  setRsvpCount(LAST_MINUTE_GUPTA_PRESET.headcount);
                  setRsvpWheelchair(true);
                  setRsvpElderly(true);
                }}
                className="w-full rounded-md border border-dashed border-[#1C1917] bg-[#FCE6DC] px-2 py-1 text-left text-[10px] font-bold text-[#9A3412]"
              >
                Load Last-Minute Gupta Family (6 · 1 Wheelchair)
              </button>
              <div className="grid grid-cols-[1fr_56px] gap-1.5">
                <input
                  value={rsvpName}
                  onChange={(e) => setRsvpName(e.target.value)}
                  className="rounded-md border-[1.5px] border-[#1C1917] bg-[#FFFDF9] px-2 py-1 text-[12px] text-[#1C1917]"
                  placeholder="Family name"
                />
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={rsvpCount}
                  onChange={(e) => setRsvpCount(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                  className="rounded-md border-[1.5px] border-[#1C1917] bg-[#FFFDF9] px-1.5 py-1 text-[12px] font-bold tabular-nums text-[#1C1917]"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setRsvpWheelchair((v) => !v)}
                  className={`rounded-md border border-[#1C1917] px-2 py-1 text-[10px] font-bold ${
                    rsvpWheelchair ? 'bg-[#BDD8EC]' : 'bg-[#FFFDF9] text-[#57534E]'
                  }`}
                >
                  ♿ Wheelchair
                </button>
                <button
                  onClick={() => setRsvpElderly((v) => !v)}
                  className={`rounded-md border border-[#1C1917] px-2 py-1 text-[10px] font-bold ${
                    rsvpElderly ? 'bg-[#F5CD6B]' : 'bg-[#FFFDF9] text-[#57534E]'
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
                className="neo-btn w-full rounded-lg bg-[#F5CD6B] py-1.5 text-[12px] font-bold text-[#1C1917]"
              >
                Preview Reshuffle
              </button>
            </div>
          )}

          {isChaosView && chaosMode === 'drama_radar' && (
            <div className="studio-card shrink-0 space-y-2 rounded-lg p-3">
              <div className="flex items-center justify-between text-[12px] font-bold text-[#991B1B]">
                <span className="flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5" /> Drama Radar
                </span>
                <span className="text-[11px] tabular-nums text-[#57534E]">{conflicts.length} active</span>
              </div>
              <p className="text-[11px] text-[#57534E]">
                Drag a family onto a rival table or simulate the conflict:
              </p>
              <button
                onClick={onTriggerDemoConflict}
                className="neo-btn w-full rounded-lg bg-[#FCA5A5] py-1.5 text-[11px] font-bold text-[#1C1917]"
              >
                Simulate Sharma → Verma
              </button>
            </div>
          )}

          {isChaosView && chaosMode === 'shift_advisor' && (
            <div className="studio-card shrink-0 space-y-2 rounded-lg p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[12px] font-bold text-[#1C1917]">
                  <MessageSquareHeart className="h-3.5 w-3.5" /> Request Check
                </span>
                <button
                  onClick={handleRunDemoShift}
                  className="rounded border border-[#1C1917] bg-[#FCEBC0] px-1.5 py-0.5 text-[10px] font-bold text-[#1C1917]"
                >
                  Sharma → Verma
                </button>
              </div>
              <select
                value={shiftGroupId}
                onChange={(e) => setShiftGroupId(e.target.value)}
                className="w-full rounded-md border-[1.5px] border-[#1C1917] bg-[#FFFDF9] px-2 py-1 text-[11px] text-[#1C1917]"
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
                  className="flex-1 rounded-md border-[1.5px] border-[#1C1917] bg-[#FFFDF9] px-2 py-1 text-[11px] text-[#1C1917]"
                >
                  {plan.tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      Table {t.number} ({t.zone}{t.locked ? ' · L' : ''})
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => onEvaluateShift(shiftGroupId, shiftTargetTableId)}
                  className="neo-btn shrink-0 rounded-md bg-[#C4DFB2] px-2.5 py-1 text-[11px] font-bold text-[#1C1917]"
                >
                  Evaluate Shift
                </button>
              </div>
            </div>
          )}

          {/* 3-Tab Switcher */}
          <div className="grid shrink-0 grid-cols-3 gap-1 rounded-lg border-[1.5px] border-[#1C1917] bg-[#FAF5EE] p-1">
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
                className={`rounded-md py-1.5 text-[10px] font-bold transition ${
                  tab === id
                    ? 'border border-[#1C1917] bg-[#F5CD6B] text-[#1C1917]'
                    : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
            {tab === 'table' && selectedTable && (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[14px] font-bold text-[#1C1917]">
                      {selectedTable.label}{' '}
                      <span className="text-[11px] font-medium tabular-nums text-[#78716C]">
                        · {selectedTableOpen}/{selectedTable.capacity} open
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1 text-[10px] font-bold">
                      <span className="rounded border border-[#1C1917] bg-[#ECEAE2] px-1.5 py-0.5 uppercase">
                        {selectedTable.zone}
                      </span>
                      {selectedTable.isWarm && (
                        <span className="rounded border border-[#1C1917] bg-[#FCEBC0] px-1.5 py-0.5">Warm</span>
                      )}
                      {selectedTable.isDrafty && (
                        <span className="rounded border border-[#1C1917] bg-[#D9EBFA] px-1.5 py-0.5">Draft</span>
                      )}
                      {selectedTable.isLoud && (
                        <span className="rounded border border-[#1C1917] bg-[#E7D6F2] px-1.5 py-0.5">DJ Loud</span>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <button
                      onClick={() => onToggleWheelchair(selectedTable.id)}
                      className={`rounded-md border-[1.2px] border-[#1C1917] px-2 py-1 text-[11px] font-bold ${
                        selectedTable.wheelchairAccessible ? 'bg-[#BDD8EC]' : 'bg-[#FAF5EE] opacity-60'
                      }`}
                    >
                      ♿
                    </button>
                    <button
                      onClick={() => onToggleLock(selectedTable.id)}
                      className={`rounded-md border-[1.2px] border-[#1C1917] px-2 py-1 text-[11px] ${
                        selectedTable.locked ? 'bg-[#F5CD6B]' : 'bg-[#FAF5EE] opacity-60'
                      }`}
                    >
                      {selectedTable.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                    </button>
                  </div>
                </div>

                {/* Tactile Neo-Brutalist Seat Preview Diagram */}
                {(() => {
                  const seatInfos: Array<{ init: string; bg: string }> = [];
                  selectedTable.assignedGroupIds.forEach((gid, gi) => {
                    const grp = groupMap.get(gid);
                    if (!grp) return;
                    const bg =
                      grp.vipTier === 1
                        ? '#FCE8A6'
                        : grp.vipTier === 2
                          ? '#FAD6C3'
                          : gi % 2 === 0
                            ? '#D4ECD0'
                            : '#D9EBFA';
                    const init = (grp.name.replace(/^(Groom's|Bride's)\s+/i, '')[0] || 'G').toUpperCase();
                    for (let k = 0; k < grp.headcount; k++) seatInfos.push({ init, bg });
                  });
                  return (
                    <div className="studio-card flex items-center gap-3 rounded-lg p-2.5">
                      <svg width="78" height="78" viewBox="-44 -44 88 88" className="shrink-0">
                        <circle cx="2" cy="2" r="21" fill="#1C1917" />
                        <circle r="21" fill="#C4DFB2" stroke="#1C1917" strokeWidth="1.5" />
                        <text y="3.5" textAnchor="middle" fill="#1C1917" fontSize="9.5" fontWeight="700">
                          Table {selectedTable.number}
                        </text>
                        {Array.from({ length: selectedTable.capacity }, (_, i) => {
                          const a = (i / selectedTable.capacity) * Math.PI * 2 - Math.PI / 2;
                          const sx = Math.cos(a) * 32;
                          const sy = Math.sin(a) * 32;
                          const seat = seatInfos[i];
                          return seat ? (
                            <g key={i} transform={`translate(${sx}, ${sy})`}>
                              <circle r="6" fill={seat.bg} stroke="#1C1917" strokeWidth="1.2" />
                              <text y="2.5" textAnchor="middle" fill="#1C1917" fontSize="6.5" fontWeight="700">
                                {seat.init}
                              </text>
                            </g>
                          ) : (
                            <circle
                              key={i}
                              cx={sx}
                              cy={sy}
                              r="6"
                              fill="#FBF7F1"
                              stroke="#1C1917"
                              strokeWidth="1.1"
                              strokeDasharray="2.5 2"
                            />
                          );
                        })}
                      </svg>
                      <div className="space-y-1 text-[10.5px] font-medium text-[#44403C]">
                        <div className="font-bold text-[#1C1917]">Seat Layout</div>
                        <div className="flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-full border border-[#1C1917] bg-[#FCE8A6]" /> Tier 1 VIP
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-full border border-[#1C1917] bg-[#FAD6C3]" /> Tier 2 Family
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-full border border-dashed border-[#1C1917] bg-[#FBF7F1]" /> Open Seat
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#57534E]">
                    Seated Families ({selectedTable.assignedGroupIds.length})
                  </div>
                  {selectedTable.assignedGroupIds.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[#A8A29E] p-4 text-center text-[11px] text-[#78716C]">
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
                          className="studio-card cursor-grab rounded-lg p-2.5 active:cursor-grabbing"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              onClick={() => {
                                onSelectGroup(gid);
                                setTab('why');
                              }}
                              className="text-left"
                            >
                              <div className="text-[12px] font-bold text-[#1C1917] underline-offset-2 hover:underline">
                                {g.name}
                              </div>
                              <div className="text-[10px] font-medium tabular-nums text-[#57534E]">
                                {g.headcount} seats · Tier {g.vipTier}
                                {g.needsWheelchair ? ' · ♿' : ''}
                                {g.hasElderly ? ' · Elderly' : ''}
                              </div>
                            </button>
                            <button
                              onClick={() => setMovingGroupId(movingGroupId === gid ? null : gid)}
                              className="flex shrink-0 items-center gap-1 rounded border border-[#1C1917] bg-[#FFFDF9] px-1.5 py-1 text-[10px] font-bold text-[#1C1917]"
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
                              className="mt-2 w-full rounded-md border-[1.5px] border-[#1C1917] bg-[#FFFDF9] px-2 py-1 text-[11px] text-[#1C1917]"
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
                  className="neo-btn w-full rounded-lg bg-[#FCEBC0] px-2.5 py-1.5 text-[11px] font-bold text-[#1C1917]"
                >
                  Inspect Grandfather (Dadi &amp; Dada)
                </button>
                {selectedGroup && selectedAssignment ? (
                  <>
                    <div className="studio-card rounded-lg bg-[#FCEBC0] p-2.5">
                      <div className="text-[13px] font-bold text-[#1C1917]">{selectedGroup.name}</div>
                      <div className="text-[11px] font-medium tabular-nums text-[#57534E]">
                        {selectedAssignment.seatsUsed} seats · Table{' '}
                        {activePlan.tables.find((t) => t.id === selectedAssignment.tableId)?.number}
                      </div>
                    </div>
                    {selectedAssignment.reasons.map((r, i) => (
                      <div
                        key={i}
                        className="flex items-start gap-2 rounded-lg border-[1.2px] border-[#1C1917] bg-[#D4ECD0] px-2.5 py-2 text-[11px] font-medium text-[#14532D]"
                      >
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{r}</span>
                      </div>
                    ))}
                    {selectedAssignment.compromise && (
                      <div className="rounded-lg border-[1.2px] border-[#1C1917] bg-[#FCEBC0] px-2.5 py-2 text-[11px] font-medium text-[#78350F]">
                        <strong>Trade-off:</strong> {selectedAssignment.compromise}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="rounded-lg border border-dashed border-[#A8A29E] p-5 text-center text-[11px] text-[#78716C]">
                    Click any family in <strong>Table</strong> to see why it was placed there.
                  </div>
                )}
              </div>
            )}

            {tab === 'issues' && (
              <div className="space-y-2">
                {activePlan.deadlocks.length === 0 && activePlan.compromises.length === 0 && (
                  <div className="rounded-lg border-[1.2px] border-[#1C1917] bg-[#D4ECD0] p-4 text-center text-[11px] font-bold text-[#14532D]">
                    Zero deadlocks or compromises.
                  </div>
                )}
                {activePlan.deadlocks.map((d, i) => (
                  <div
                    key={`${d.groupId}-${i}`}
                    className="rounded-lg border-[1.5px] border-[#1C1917] bg-[#FEE2E2] p-2.5 text-[11px] text-[#7F1D1D]"
                  >
                    <div className="font-bold">Deadlock: {d.groupName}</div>
                    <div className="mt-0.5">{d.message}</div>
                    <div className="mt-1 font-bold text-[#1C1917]">Fix: {d.suggestedFix}</div>
                  </div>
                ))}
                {activePlan.compromises.map((c, i) => (
                  <div
                    key={`${c.groupId}-${i}`}
                    className="rounded-lg border-[1.2px] border-[#1C1917] bg-[#FCEBC0] p-2.5 text-[11px] text-[#1C1917]"
                  >
                    <div className="font-bold">{c.groupName}</div>
                    <div className="mt-0.5 text-[#57534E]">{c.message}</div>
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
