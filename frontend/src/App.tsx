import { useEffect, useMemo, useState } from 'react';
import {
  createSample400Wedding,
  createSampleWinterHall,
} from '@shared/seedData.ts';
import {
  findConflicts,
  moveGroupToTable,
  recomputeTableZones,
} from '@shared/solver.ts';
import type {
  DiffReport,
  GuestGroup,
  SeatingPlan,
  ShiftEvaluation,
  VenueMap,
} from '@shared/schema.ts';
import {
  apiComputeRsvpDiff,
  apiEvaluateShift,
  apiSolveSeating,
  isAwsConfigured,
  probeConnectionMode,
} from './api.ts';
import type { ConnectionMode } from './api.ts';
import { GuestGraphScreen } from './components/GuestGraphScreen.tsx';
import { SeatingHallScreen } from './components/SeatingHallScreen.tsx';
import type { ChaosMode } from './components/SeatingHallScreen.tsx';
import { TopNav } from './components/TopNav.tsx';
import type { StepId } from './components/TopNav.tsx';
import { CourtyardBackdrop } from './components/CourtyardBackdrop.tsx';
import { VenueStudio } from './components/VenueStudio.tsx';

const HEATER_CORRIDOR_SLOTS: Array<{ x: number; y: number; label: string }> = [
  { x: 29, y: 44, label: 'Heater A' },
  { x: 71, y: 44, label: 'Heater B' },
  { x: 50, y: 44, label: 'Heater C' },
  { x: 29, y: 72, label: 'Heater D' },
  { x: 71, y: 72, label: 'Heater E' },
];

const MAX_HEATERS = 4;

function createEmptyVenue(): VenueMap {
  return {
    name: 'No venue scanned yet',
    width: 100,
    height: 100,
    landmarks: [],
    tables: [],
    sourceMode: 'sample',
  };
}

function createEmptyPlan(): SeatingPlan {
  return {
    assignments: [],
    tables: [],
    scores: {
      overall: 0,
      warmth: 0,
      accessibility: 0,
      quietComfort: 0,
      zeroDrama: 100,
    },
    compromises: [],
    deadlocks: [],
  };
}

function createInitialState() {
  return {
    venue: createEmptyVenue(),
    groups: [] as GuestGroup[],
    plan: createEmptyPlan(),
  };
}

export function App() {
  const initial = useMemo(() => createInitialState(), []);

  const [activeStep, setActiveStep] = useState<StepId>(1);
  const [chaosMode, setChaosMode] = useState<ChaosMode>('rsvp_diff');
  const [venue, setVenue] = useState<VenueMap>(initial.venue);
  const [groups, setGroups] = useState<GuestGroup[]>(initial.groups);
  const [plan, setPlan] = useState<SeatingPlan>(initial.plan);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [diffReport, setDiffReport] = useState<DiffReport | null>(null);
  const [shiftEval, setShiftEval] = useState<ShiftEvaluation | null>(null);

  const [connectionMode, setConnectionMode] = useState<ConnectionMode>(
    isAwsConfigured() ? 'aws' : 'local'
  );

  useEffect(() => {
    probeConnectionMode().then(setConnectionMode);
  }, []);

  const conflicts = useMemo(
    () => findConflicts(venue, plan, groups),
    [venue, plan, groups]
  );

  const syncVenueToPlan = (nextVenue: VenueMap, replaceTables = false) => {
    const zoned = recomputeTableZones(nextVenue);
    setVenue(zoned);
    setPlan((prev) => {
      if (replaceTables || prev.tables.length !== zoned.tables.length) {
        return {
          ...createEmptyPlan(),
          tables: zoned.tables.map((t) => ({ ...t, assignedGroupIds: [] })),
        };
      }
      return {
        ...prev,
        tables: prev.tables.map((pt) => {
          const zt = zoned.tables.find((x) => x.id === pt.id);
          if (!zt) return pt;
          return {
            ...pt,
            isDrafty: zt.isDrafty,
            isWarm: zt.isWarm,
            isLoud: zt.isLoud,
            nearWashroom: zt.nearWashroom,
            nearFood: zt.nearFood,
            zone: zt.zone,
            wheelchairAccessible: zt.wheelchairAccessible,
          };
        }),
      };
    });
  };

  const handleMoveLandmark = (landmarkId: string, x: number, y: number) => {
    const next: VenueMap = {
      ...venue,
      landmarks: venue.landmarks.map((l) => (l.id === landmarkId ? { ...l, x, y } : l)),
    };
    syncVenueToPlan(next);
  };

  const handleAddHeater = (): boolean => {
    const existingHeaters = venue.landmarks.filter((l) => l.type === 'heater');
    if (existingHeaters.length >= MAX_HEATERS) {
      return false;
    }

    const slot =
      HEATER_CORRIDOR_SLOTS.find((cand) =>
        existingHeaters.every((h) => Math.hypot(h.x - cand.x, h.y - cand.y) >= 12)
      ) ?? HEATER_CORRIDOR_SLOTS[existingHeaters.length % HEATER_CORRIDOR_SLOTS.length];

    const letter = String.fromCharCode(65 + existingHeaters.length);
    const next: VenueMap = {
      ...venue,
      landmarks: [
        ...venue.landmarks,
        {
          id: `lm-heater-${Date.now().toString(36)}`,
          type: 'heater',
          label: `Heater ${letter} (Warm Zone)`,
          x: slot.x,
          y: slot.y,
          radius: 21,
        },
      ],
    };
    syncVenueToPlan(next);
    return true;
  };

  const handleDeleteLandmark = (landmarkId: string) => {
    const next: VenueMap = {
      ...venue,
      landmarks: venue.landmarks.filter((l) => l.id !== landmarkId),
    };
    syncVenueToPlan(next);
  };

  const handleResetHall = () => {
    syncVenueToPlan(createSampleWinterHall(), true);
    setDiffReport(null);
  };

  const handleToggleTableWheelchair = (tableId: string) => {
    const next: VenueMap = {
      ...venue,
      tables: venue.tables.map((t) =>
        t.id === tableId ? { ...t, wheelchairAccessible: !t.wheelchairAccessible } : t
      ),
    };
    syncVenueToPlan(next);
  };

  const handleToggleLock = (tableId: string) => {
    setPlan((prev) => ({
      ...prev,
      tables: prev.tables.map((t) => (t.id === tableId ? { ...t, locked: !t.locked } : t)),
    }));
    setDiffReport(null);
  };

  const handleReSolve = async (nextGroups: GuestGroup[] = groups, keepLocks = true) => {
    const solved = await apiSolveSeating(venue, nextGroups, keepLocks ? plan : undefined);
    setPlan(solved);
    setDiffReport(null);
    setShiftEval(null);
  };

  const handleGeneratePlan = async () => {
    const solved = await apiSolveSeating(venue, groups);
    const withVipLocks: SeatingPlan = {
      ...solved,
      tables: solved.tables.map((t) =>
        t.assignedGroupIds.some((id) => id === 'g-bride-parents' || id === 'g-groom-parents')
          ? { ...t, locked: true }
          : t
      ),
    };
    setPlan(withVipLocks);
    setDiffReport(null);
    setShiftEval(null);
    setActiveStep(3);
  };

  const handleMoveGroup = (groupId: string, targetTableId: string) => {
    setPlan((prev) => moveGroupToTable(venue, prev, groups, groupId, targetTableId));
    setSelectedTableId(targetTableId);
    setSelectedGroupId(groupId);
    setDiffReport(null);
  };

  const handlePreviewRsvp = async (newGroup: GuestGroup) => {
    const report = await apiComputeRsvpDiff(venue, plan, groups, newGroup);
    setDiffReport(report);
    if (report.moved[0]) {
      setSelectedTableId(report.moved[0].fromTableId);
    }
  };

  const handleApplyDiff = () => {
    if (!diffReport) return;
    const added = diffReport.proposedPlan.resolvedGroups?.find(
      (g) => g.id === diffReport.addedGroupId
    );
    if (added && !groups.some((g) => g.id === added.id)) {
      setGroups((prev) => [...prev, added]);
    }
    setPlan(diffReport.proposedPlan);
    setDiffReport(null);
  };

  const handleEvaluateShift = async (groupId: string, targetTableId: string) => {
    const result = await apiEvaluateShift(venue, plan, groups, groupId, targetTableId);
    setShiftEval(result);
    setSelectedGroupId(groupId);
    setSelectedTableId(targetTableId);
  };

  const handleApplyShiftAlternative = () => {
    if (!shiftEval || !selectedGroupId || !shiftEval.bestAlternativeTableId) return;
    const altId = shiftEval.bestAlternativeTableId;
    if (shiftEval.requiresSwap && shiftEval.swapGroupId && shiftEval.swapToTableId) {
      let next = moveGroupToTable(venue, plan, groups, shiftEval.swapGroupId, shiftEval.swapToTableId);
      next = moveGroupToTable(venue, next, groups, selectedGroupId, altId);
      setPlan(next);
    } else {
      handleMoveGroup(selectedGroupId, altId);
    }
    setSelectedTableId(altId);
    setShiftEval(null);
  };

  const handleTriggerDemoConflict = () => {
    const vermaAssign = plan.assignments.find((a) => a.groupId === 'g-verma-uncle');
    if (vermaAssign) {
      handleMoveGroup('g-sharma-uncle', vermaAssign.tableId);
    }
  };

  const handleAppendGroups = (incoming: GuestGroup[]): GuestGroup[] => {
    const added: GuestGroup[] = [];
    setGroups((prev) => {
      const existingNames = new Set(prev.map((g) => g.name.trim().toLowerCase()));
      const next = prev.map((g) => ({
        ...g,
        avoidGroupIds: [...g.avoidGroupIds],
        bondGroupIds: [...g.bondGroupIds],
      }));

      for (const raw of incoming) {
        const key = raw.name.trim().toLowerCase();
        if (existingNames.has(key)) continue;
        existingNames.add(key);
        const clone: GuestGroup = {
          ...raw,
          avoidGroupIds: [...raw.avoidGroupIds],
          bondGroupIds: [...raw.bondGroupIds],
        };
        added.push(clone);
        next.push(clone);
      }

      // Mirror rivalries bidirectionally so red dashed lines appear immediately on both sides
      for (const g of added) {
        for (const rivalId of g.avoidGroupIds) {
          const target = next.find((x) => x.id === rivalId);
          if (target && !target.avoidGroupIds.includes(g.id)) {
            target.avoidGroupIds.push(g.id);
          }
        }
      }
      return next;
    });
    return added;
  };

  const handleDeleteGroup = (groupId: string) => {
    setGroups((prev) =>
      prev
        .filter((g) => g.id !== groupId)
        .map((g) => ({
          ...g,
          avoidGroupIds: g.avoidGroupIds.filter((id) => id !== groupId),
          bondGroupIds: g.bondGroupIds.filter((id) => id !== groupId),
        }))
    );
  };

  const handleUpdateGroup = (updated: GuestGroup) => {
    setGroups((prev) =>
      prev.map((g) => {
        if (g.id === updated.id) return updated;
        const shouldAvoid = updated.avoidGroupIds.includes(g.id);
        const alreadyAvoids = g.avoidGroupIds.includes(updated.id);
        if (shouldAvoid && !alreadyAvoids) {
          return { ...g, avoidGroupIds: [...g.avoidGroupIds, updated.id] };
        }
        if (!shouldAvoid && alreadyAvoids) {
          return { ...g, avoidGroupIds: g.avoidGroupIds.filter((id) => id !== updated.id) };
        }
        return g;
      })
    );
  };

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#FAF5EE] text-[#1C1917]">
      <CourtyardBackdrop />
      <div className="relative z-10 flex h-full w-full flex-col overflow-hidden">
      <TopNav
        activeStep={activeStep}
        onSelectStep={setActiveStep}
        connectionMode={connectionMode}
        conflictCount={conflicts.length}
        harmonyScore={plan.scores.overall}
      />

      <main className="min-h-0 flex-1 overflow-hidden">
        {activeStep === 1 && (
          <VenueStudio
            venue={venue}
            onUpdateVenue={(next) => {
              syncVenueToPlan(next, true);
              setDiffReport(null);
              setShiftEval(null);
            }}
            onMoveLandmark={handleMoveLandmark}
            onAddHeater={handleAddHeater}
            onDeleteLandmark={handleDeleteLandmark}
            onResetHall={handleResetHall}
            onToggleTableWheelchair={handleToggleTableWheelchair}
            onNext={() => setActiveStep(2)}
          />
        )}

        {activeStep === 2 && (
          <GuestGraphScreen
            groups={groups}
            hallCapacity={venue.tables.reduce((s, t) => s + t.capacity, 0)}
            onAppendGroups={handleAppendGroups}
            onUpdateGroup={handleUpdateGroup}
            onDeleteGroup={handleDeleteGroup}
            onLoad400Wedding={() => setGroups(createSample400Wedding())}
            onGeneratePlan={handleGeneratePlan}
          />
        )}

        {(activeStep === 3 || activeStep === 4) && (
          <SeatingHallScreen
            isChaosView={activeStep === 4}
            chaosMode={chaosMode}
            onChangeChaosMode={setChaosMode}
            venue={venue}
            plan={plan}
            groups={groups}
            conflicts={conflicts}
            selectedTableId={selectedTableId}
            selectedGroupId={selectedGroupId}
            diffReport={diffReport}
            shiftEval={shiftEval}
            onSelectTable={setSelectedTableId}
            onSelectGroup={setSelectedGroupId}
            onToggleLock={handleToggleLock}
            onToggleWheelchair={handleToggleTableWheelchair}
            onMoveGroup={handleMoveGroup}
            onReSolve={() => handleReSolve(groups, true)}
            onPreviewRsvp={handlePreviewRsvp}
            onApplyDiff={handleApplyDiff}
            onCancelDiff={() => setDiffReport(null)}
            onEvaluateShift={handleEvaluateShift}
            onApplyShiftAlternative={handleApplyShiftAlternative}
            onTriggerDemoConflict={handleTriggerDemoConflict}
            onGoToChaos={() => setActiveStep(4)}
            onGoToVenue={() => setActiveStep(1)}
            onGoToGuests={() => setActiveStep(2)}
          />
        )}
      </main>
      </div>
    </div>
  );
}

export default App;
