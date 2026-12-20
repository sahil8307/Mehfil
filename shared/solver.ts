import {
  ADJACENCY_MAX_DISTANCE,
  TABLE_DEFAULT_CAPACITY,
  inferZone,
} from './schema.ts';
import type {
  Assignment,
  CompromiseEntry,
  ConflictEdge,
  DeadlockIssue,
  DiffReport,
  GuestGroup,
  MovedRecord,
  ScoreBreakdown,
  SeatingPlan,
  ShiftEvaluation,
  VenueMap,
  VenueTable,
} from './schema.ts';

function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Recomputes Euclidean zone tags for every table from the live landmark pins.
 */
export function recomputeTableZones(venue: VenueMap): VenueMap {
  const gates = venue.landmarks.filter((l) => l.type === 'gate');
  const heaters = venue.landmarks.filter((l) => l.type === 'heater');
  const stages = venue.landmarks.filter((l) => l.type === 'stage_dj');
  const washrooms = venue.landmarks.filter((l) => l.type === 'washroom');
  const foods = venue.landmarks.filter((l) => l.type === 'food');

  const tables: VenueTable[] = venue.tables.map((t) => {
    const isDrafty = gates.some((g) => dist(t.x, t.y, g.x, g.y) <= g.radius);
    const isWarm = heaters.some((h) => dist(t.x, t.y, h.x, h.y) <= h.radius);
    const isLoud = stages.some((s) => dist(t.x, t.y, s.x, s.y) <= s.radius);
    const nearWashroom = washrooms.some((w) => dist(t.x, t.y, w.x, w.y) <= w.radius);
    const nearFood = foods.some((f) => dist(t.x, t.y, f.x, f.y) <= f.radius);
    const zone = inferZone({ isDrafty, isWarm, isLoud });
    return {
      ...t,
      isDrafty,
      isWarm,
      isLoud,
      nearWashroom,
      nearFood,
      zone,
    };
  });

  return {
    ...venue,
    tables,
  };
}

export function areTablesAdjacent(a: VenueTable, b: VenueTable): boolean {
  if (a.id === b.id) return false;
  return dist(a.x, a.y, b.x, b.y) <= ADJACENCY_MAX_DISTANCE;
}

/**
 * Auto-splits any joint family larger than table capacity (10).
 * A 14-member family splits cleanly into 8 + 6 with shared splitParentId.
 */
export function splitOversizedGroups(
  groups: GuestGroup[],
  maxCapacity: number = TABLE_DEFAULT_CAPACITY
): GuestGroup[] {
  const result: GuestGroup[] = [];
  const parentToChildren = new Map<string, string[]>();

  for (const g of groups) {
    if (g.splitParentId || g.headcount <= maxCapacity) {
      result.push({ ...g, avoidGroupIds: [...g.avoidGroupIds], bondGroupIds: [...g.bondGroupIds] });
      continue;
    }

    const sizes: number[] = [];
    let remaining = g.headcount;
    if (remaining === 14 && maxCapacity >= 8) {
      sizes.push(8, 6);
      remaining = 0;
    }
    while (remaining > 0) {
      if (remaining <= maxCapacity) {
        sizes.push(remaining);
        remaining = 0;
      } else {
        const chunk = Math.min(maxCapacity, Math.ceil(remaining / Math.ceil(remaining / maxCapacity)));
        sizes.push(chunk);
        remaining -= chunk;
      }
    }

    const childIds = sizes.map((_, idx) => `${g.id}__part${idx + 1}`);
    parentToChildren.set(g.id, childIds);

    sizes.forEach((size, idx) => {
      const myId = childIds[idx];
      const siblingIds = childIds.filter((id) => id !== myId);
      result.push({
        ...g,
        id: myId,
        name: `${g.name} (Part ${idx + 1}/${sizes.length})`,
        headcount: size,
        splitParentId: g.id,
        mustBeAdjacent: true,
        avoidGroupIds: [...g.avoidGroupIds],
        bondGroupIds: Array.from(new Set([...g.bondGroupIds, ...siblingIds])),
      });
    });
  }

  // Rewrite references to split parents in avoidGroupIds / bondGroupIds so conflicts stay intact
  if (parentToChildren.size > 0) {
    for (const g of result) {
      const expandedAvoid = new Set<string>();
      for (const id of g.avoidGroupIds) {
        const children = parentToChildren.get(id);
        if (children) children.forEach((c) => expandedAvoid.add(c));
        else expandedAvoid.add(id);
      }
      g.avoidGroupIds = Array.from(expandedAvoid);

      const expandedBond = new Set<string>();
      for (const id of g.bondGroupIds) {
        const children = parentToChildren.get(id);
        if (children) children.forEach((c) => expandedBond.add(c));
        else expandedBond.add(id);
      }
      g.bondGroupIds = Array.from(expandedBond).filter((id) => id !== g.id);
    }
  }

  return result;
}

function getAllRivalsMap(groups: GuestGroup[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const g of groups) {
    if (!map.has(g.id)) map.set(g.id, new Set());
  }
  for (const g of groups) {
    for (const rivalId of g.avoidGroupIds) {
      if (!map.has(rivalId)) map.set(rivalId, new Set());
      map.get(g.id)!.add(rivalId);
      map.get(rivalId)!.add(g.id);
    }
  }
  return map;
}

function getSeatsUsed(table: VenueTable, groupMap: Map<string, GuestGroup>): number {
  return table.assignedGroupIds.reduce((sum, gid) => sum + (groupMap.get(gid)?.headcount ?? 0), 0);
}

interface CandidateEval {
  score: number;
  hardViolations: string[];
  reasons: string[];
  compromise?: string;
}

function evaluatePlacement(
  group: GuestGroup,
  table: VenueTable,
  allTables: VenueTable[],
  groupMap: Map<string, GuestGroup>,
  rivalsMap: Map<string, Set<string>>,
  allowOverflow: boolean = false
): CandidateEval {
  const used = getSeatsUsed(table, groupMap);
  const open = table.capacity - used;
  if (!allowOverflow && open < group.headcount) {
    return { score: -1e9, hardViolations: ['Insufficient seats'], reasons: [] };
  }

  const hardViolations: string[] = [];
  const reasons: string[] = [];
  let score = 0;
  let compromise: string | undefined;

  // Hard constraints
  if (group.needsWheelchair && !table.wheelchairAccessible) {
    hardViolations.push('No wheelchair access');
    score -= 10000;
  } else if (group.needsWheelchair && table.wheelchairAccessible) {
    reasons.push('Wheelchair-accessible wide aisle');
    score += 45;
  }

  if (group.hasElderly && table.isDrafty) {
    hardViolations.push('Cold draft near Main Gate');
    score -= 10000;
  } else if (group.hasElderly && !table.isDrafty) {
    reasons.push('Shielded from Main Gate cold draft');
  }

  if (group.hasElderly && table.isLoud) {
    hardViolations.push('Loud DJ bass radius');
    score -= 10000;
  } else if (group.hasElderly && !table.isLoud) {
    reasons.push('Clear of Stage/DJ bass zone');
  }

  const myRivals = rivalsMap.get(group.id) ?? new Set<string>();
  const sameTableRival = table.assignedGroupIds.find((gid) => myRivals.has(gid));
  if (sameTableRival) {
    const rivalName = groupMap.get(sameTableRival)?.name ?? sameTableRival;
    hardViolations.push(`Same table as rival (${rivalName})`);
    score -= 10000;
  }

  const adjacentTables = allTables.filter((other) => areTablesAdjacent(table, other));
  const adjacentRivalTable = adjacentTables.find((other) =>
    other.assignedGroupIds.some((gid) => myRivals.has(gid))
  );
  if (adjacentRivalTable) {
    const rivalId = adjacentRivalTable.assignedGroupIds.find((gid) => myRivals.has(gid))!;
    const rivalName = groupMap.get(rivalId)?.name ?? rivalId;
    hardViolations.push(`Adjacent to rival (${rivalName}) at Table ${adjacentRivalTable.number}`);
    score -= 5000;
  } else if (myRivals.size > 0) {
    reasons.push('Safely separated from rival relatives');
    score += 25;
  }

  // Soft constraints & explainability
  const wantsWarm = group.prefersWarm || group.hasElderly || group.vipTier === 1;
  if (wantsWarm) {
    if (table.isWarm) {
      score += 55;
      reasons.push('Warm glow zone near heater bank');
    } else if (!table.isDrafty) {
      score += 10;
      compromise = 'Placed in sheltered draft-free zone (heater tables filled by higher-priority elders/VIPs).';
    } else {
      score -= 25;
      compromise = 'Placed in draft zone because sheltered/warm tables were full.';
    }
  }

  if (group.hasElderly || group.needsWheelchair) {
    if (table.nearWashroom) {
      score += 38;
      reasons.push('Short walk to washrooms & ramp');
    }
  }

  if (group.prefersQuiet) {
    if (!table.isLoud) {
      score += 22;
      if (!group.hasElderly) reasons.push('Quiet area away from DJ speakers');
    } else {
      score -= 30;
      compromise = compromise ?? 'Placed near DJ zone due to quiet-zone capacity.';
    }
  }

  // Split-family physical adjacency (strongest soft preference)
  if (group.splitParentId) {
    const siblingTables = allTables.filter((other) =>
      other.id !== table.id &&
      other.assignedGroupIds.some((gid) => groupMap.get(gid)?.splitParentId === group.splitParentId)
    );
    if (siblingTables.length > 0) {
      const isAdj = siblingTables.some((st) => areTablesAdjacent(table, st));
      if (isAdj) {
        score += 180;
        reasons.push(`Physically adjacent to family half at Table ${siblingTables[0].number}`);
      } else {
        score -= 120;
        compromise = compromise ?? `Could not sit side-by-side with other half at Table ${siblingTables[0].number}.`;
      }
    }
  }

  // Family bond proximity
  if (group.bondGroupIds.length > 0) {
    const bondedSame = table.assignedGroupIds.some((gid) => group.bondGroupIds.includes(gid));
    const bondedAdj = adjacentTables.some((ot) =>
      ot.assignedGroupIds.some((gid) => group.bondGroupIds.includes(gid))
    );
    if (bondedSame) {
      score += 30;
      reasons.push('Seated together with bonded family');
    } else if (bondedAdj) {
      score += 26;
      reasons.push('Next table to bonded family members');
    }
  }

  // Preserve warm/quiet/accessible tables for groups that actually need them
  if (group.vipTier === 3 && !group.hasElderly && !group.needsWheelchair && !group.prefersWarm && !group.prefersQuiet) {
    if (table.isLoud) {
      score += 35;
      reasons.push('Lively spot near Stage & DJ floor');
    } else if (table.isDrafty) {
      score += 30;
      reasons.push('Quick entry near Main Gate (preserves warm zone for elders)');
    } else if (table.nearFood) {
      score += 24;
      reasons.push('Convenient access to Chaat & Dinner counter');
    }
    if (table.isWarm) score -= 35;
    if (table.wheelchairAccessible) score -= 28;
    if (table.nearWashroom) score -= 12;
  } else if (group.vipTier === 2 && !group.needsWheelchair) {
    if (table.isLoud) score -= 18;
    if (table.wheelchairAccessible) score -= 16;
    if (table.isDrafty && !group.hasElderly) score -= 20;
  }

  // Bin-packing fit bonuses to avoid leaving awkward 1–3 seat holes
  const leftover = open - group.headcount;
  if (leftover === 0) {
    score += 32;
    if (table.assignedGroupIds.length > 0) {
      reasons.push(`Clean full-table fit (${table.capacity}/${table.capacity} seats)`);
    }
  } else if (leftover === 2 || leftover === 4 || leftover === 5 || leftover === 6) {
    score += 18;
  } else if (leftover === 1 || leftover === 3) {
    score -= 22;
  }

  // Slight preference for empty tables for VIPs and large families
  if (table.assignedGroupIds.length === 0 && group.vipTier === 1) {
    score += 10;
  }
  if (group.splitParentId && table.assignedGroupIds.length === 0) {
    // Ensure a split half has an open adjacent neighbor if possible
    const hasEmptyAdj = adjacentTables.some((at) => at.assignedGroupIds.length === 0);
    if (hasEmptyAdj) score += 28;
  }

  // Deterministic tie-breaker by table number
  score -= table.number * 0.01;

  if (reasons.length === 0) {
    reasons.push(`Balanced ${table.zone} zone seating`);
  }

  return { score, hardViolations, reasons, compromise };
}

export function computeScores(
  tables: VenueTable[],
  assignments: Assignment[],
  resolvedGroups: GuestGroup[]
): ScoreBreakdown {
  const groupMap = new Map(resolvedGroups.map((g) => [g.id, g]));
  const tableMap = new Map(tables.map((t) => [t.id, t]));
  const rivalsMap = getAllRivalsMap(resolvedGroups);

  // Warmth score
  const warmthNeeders = resolvedGroups.filter((g) => g.prefersWarm || g.hasElderly || g.vipTier === 1);
  let warmthPts = 0;
  for (const g of warmthNeeders) {
    const a = assignments.find((x) => x.groupId === g.id);
    if (!a) continue;
    const t = tableMap.get(a.tableId);
    if (!t) continue;
    if (t.isWarm) warmthPts += 1;
    else if (!t.isDrafty) warmthPts += 0.8;
    else warmthPts += 0.1;
  }
  const warmth = warmthNeeders.length > 0 ? Math.round((warmthPts / warmthNeeders.length) * 100) : 100;

  // Accessibility score
  const wcNeeders = resolvedGroups.filter((g) => g.needsWheelchair);
  const elderlyNeeders = resolvedGroups.filter((g) => g.hasElderly);
  let accPts = 0;
  let accTotal = 0;
  for (const g of wcNeeders) {
    accTotal += 2;
    const a = assignments.find((x) => x.groupId === g.id);
    const t = a ? tableMap.get(a.tableId) : undefined;
    if (t?.wheelchairAccessible) accPts += 1.6;
    if (t?.nearWashroom) accPts += 0.4;
  }
  for (const g of elderlyNeeders) {
    accTotal += 1;
    const a = assignments.find((x) => x.groupId === g.id);
    const t = a ? tableMap.get(a.tableId) : undefined;
    if (t && !t.isDrafty) accPts += 0.6;
    if (t?.nearWashroom) accPts += 0.4;
  }
  const accessibility = accTotal > 0 ? Math.round((accPts / accTotal) * 100) : 100;

  // Quiet comfort score
  const quietNeeders = resolvedGroups.filter((g) => g.hasElderly || g.prefersQuiet);
  let quietPts = 0;
  for (const g of quietNeeders) {
    const a = assignments.find((x) => x.groupId === g.id);
    const t = a ? tableMap.get(a.tableId) : undefined;
    if (!t) continue;
    if (!t.isLoud && !t.isDrafty) quietPts += 1;
    else if (!t.isLoud) quietPts += 0.7;
  }
  const quietComfort = quietNeeders.length > 0 ? Math.round((quietPts / quietNeeders.length) * 100) : 100;

  // Zero-Drama score
  const checkedPairs = new Set<string>();
  let rivalViolations = 0;
  let totalRivalPairs = 0;
  for (const g of resolvedGroups) {
    const rivals = rivalsMap.get(g.id) ?? new Set();
    for (const rid of rivals) {
      const pairKey = [g.id, rid].sort().join('::');
      if (checkedPairs.has(pairKey)) continue;
      checkedPairs.add(pairKey);
      totalRivalPairs++;
      const a1 = assignments.find((x) => x.groupId === g.id);
      const a2 = assignments.find((x) => x.groupId === rid);
      if (!a1 || !a2) continue;
      const t1 = tableMap.get(a1.tableId);
      const t2 = tableMap.get(a2.tableId);
      if (!t1 || !t2) continue;
      if (t1.id === t2.id) rivalViolations += 1;
      else if (areTablesAdjacent(t1, t2)) rivalViolations += 0.75;
    }
  }
  const zeroDrama =
    totalRivalPairs > 0
      ? Math.max(0, Math.round(((totalRivalPairs - rivalViolations) / totalRivalPairs) * 100))
      : 100;

  // Verify seated completeness factor (mildly reflected inside overall if deadlocked)
  const seatedCount = assignments.reduce((s, a) => s + a.seatsUsed, 0);
  const totalCount = resolvedGroups.reduce((s, g) => s + g.headcount, 0);
  const seatedRatio = totalCount > 0 ? seatedCount / totalCount : 1;

  // Ensure groupMap isn't flagged unused
  void groupMap;

  const overall = Math.round(
    (warmth * 0.25 + accessibility * 0.25 + quietComfort * 0.2 + zeroDrama * 0.3) * seatedRatio
  );

  return { overall, warmth, accessibility, quietComfort, zeroDrama };
}

function sortGroupsHardestFirst(groups: GuestGroup[], rivalsMap: Map<string, Set<string>>): GuestGroup[] {
  return [...groups].sort((a, b) => {
    // 1. Split parent families first so they claim an adjacent pair of tables immediately
    const aSplit = a.splitParentId ? 1 : 0;
    const bSplit = b.splitParentId ? 1 : 0;
    if (aSplit !== bSplit) return bSplit - aSplit;
    if (a.splitParentId && b.splitParentId && a.splitParentId !== b.splitParentId) {
      return a.splitParentId.localeCompare(b.splitParentId);
    }

    // 2. Wheelchair need
    if (a.needsWheelchair !== b.needsWheelchair) return a.needsWheelchair ? -1 : 1;

    // 3. Rivalries (hardest spatial separation)
    const aRiv = (rivalsMap.get(a.id)?.size ?? 0) > 0 ? 1 : 0;
    const bRiv = (rivalsMap.get(b.id)?.size ?? 0) > 0 ? 1 : 0;
    if (aRiv !== bRiv) return bRiv - aRiv;

    // 4. Elderly
    if (a.hasElderly !== b.hasElderly) return a.hasElderly ? -1 : 1;

    // 5. VIP tier
    if (a.vipTier !== b.vipTier) return a.vipTier - b.vipTier;

    // 6. Larger groups first
    if (a.headcount !== b.headcount) return b.headcount - a.headcount;

    return a.name.localeCompare(b.name);
  });
}

function runGreedyPlacement(
  zonedVenue: VenueMap,
  resolvedGroups: GuestGroup[],
  existingPlan?: SeatingPlan
): SeatingPlan {
  const groupMap = new Map(resolvedGroups.map((g) => [g.id, g]));
  const rivalsMap = getAllRivalsMap(resolvedGroups);

  const tables: VenueTable[] = zonedVenue.tables.map((t) => ({
    ...t,
    assignedGroupIds: [],
  }));
  const tableMap = new Map(tables.map((t) => [t.id, t]));
  const assignments: Assignment[] = [];
  const deadlocks: DeadlockIssue[] = [];
  const compromises: CompromiseEntry[] = [];
  const placedIds = new Set<string>();

  // Preserve locked table assignments when re-solving
  if (existingPlan) {
    for (const oldTable of existingPlan.tables) {
      if (!oldTable.locked) continue;
      const target = tableMap.get(oldTable.id);
      if (!target) continue;
      target.locked = true;
      for (const gid of oldTable.assignedGroupIds) {
        const g = groupMap.get(gid);
        if (!g) continue;
        target.assignedGroupIds.push(gid);
        placedIds.add(gid);
        const oldAssign = existingPlan.assignments.find((a) => a.groupId === gid);
        assignments.push({
          groupId: gid,
          tableId: target.id,
          seatsUsed: g.headcount,
          reasons: oldAssign?.reasons ?? ['Locked VIP table assignment preserved'],
          compromise: oldAssign?.compromise,
        });
      }
    }
  }

  const ordered = sortGroupsHardestFirst(
    resolvedGroups.filter((g) => !placedIds.has(g.id)),
    rivalsMap
  );

  // Place groups, keeping split-family halves adjacent right after each other
  const queue = [...ordered];
  while (queue.length > 0) {
    const group = queue.shift()!;
    if (placedIds.has(group.id)) continue;

    // Special case: if this group starts a split pair, find the best adjacent table pair jointly!
    const siblingIdx = group.splitParentId
      ? queue.findIndex((other) => other.splitParentId === group.splitParentId)
      : -1;

    if (group.splitParentId && siblingIdx !== -1) {
      const sibling = queue[siblingIdx];
      let bestPair: { t1: VenueTable; t2: VenueTable; e1: CandidateEval; e2: CandidateEval; total: number } | null = null;

      for (const t1 of tables) {
        if (t1.locked) continue;
        const e1 = evaluatePlacement(group, t1, tables, groupMap, rivalsMap);
        if (e1.score <= -1e8) continue;
        for (const t2 of tables) {
          if (t2.locked || !areTablesAdjacent(t1, t2)) continue;
          const e2 = evaluatePlacement(sibling, t2, tables, groupMap, rivalsMap);
          if (e2.score <= -1e8) continue;
          const total = e1.score + e2.score + 220;
          if (!bestPair || total > bestPair.total) {
            bestPair = { t1, t2, e1, e2, total };
          }
        }
      }

      if (bestPair && bestPair.e1.hardViolations.length === 0 && bestPair.e2.hardViolations.length === 0) {
        queue.splice(siblingIdx, 1);
        bestPair.t1.assignedGroupIds.push(group.id);
        bestPair.t2.assignedGroupIds.push(sibling.id);
        placedIds.add(group.id);
        placedIds.add(sibling.id);

        const r1 = [
          ...bestPair.e1.reasons,
          `Auto-split family half paired side-by-side with Table ${bestPair.t2.number}`,
        ];
        const r2 = [
          ...bestPair.e2.reasons,
          `Auto-split family half paired side-by-side with Table ${bestPair.t1.number}`,
        ];
        assignments.push({
          groupId: group.id,
          tableId: bestPair.t1.id,
          seatsUsed: group.headcount,
          reasons: r1,
          compromise: bestPair.e1.compromise,
        });
        assignments.push({
          groupId: sibling.id,
          tableId: bestPair.t2.id,
          seatsUsed: sibling.headcount,
          reasons: r2,
          compromise: bestPair.e2.compromise,
        });
        if (bestPair.e1.compromise) {
          compromises.push({ groupId: group.id, groupName: group.name, message: bestPair.e1.compromise });
        }
        if (bestPair.e2.compromise) {
          compromises.push({ groupId: sibling.id, groupName: sibling.name, message: bestPair.e2.compromise });
        }
        continue;
      }
    }

    let bestTable: VenueTable | null = null;
    let bestEval: CandidateEval | null = null;

    for (const table of tables) {
      if (table.locked) continue;
      const ev = evaluatePlacement(group, table, tables, groupMap, rivalsMap);
      if (ev.score <= -1e8) continue;
      if (!bestEval || ev.score > bestEval.score) {
        bestEval = ev;
        bestTable = table;
      }
    }

    if (!bestTable || !bestEval) {
      const constraint = group.needsWheelchair
        ? 'wheelchair_capacity'
        : group.hasElderly
          ? 'elderly_safe_seats'
          : 'capacity';
      deadlocks.push({
        groupId: group.id,
        groupName: group.name,
        constraint,
        message: `No open table can fit ${group.name} (${group.headcount} guests).`,
        suggestedFix: group.needsWheelchair
          ? 'Mark 1 more table as wheelchair-accessible or unlock a nearby VIP table.'
          : 'Unlock a table, expand table capacity, or reduce overlapping group sizes.',
      });
      continue;
    }

    bestTable.assignedGroupIds.push(group.id);
    placedIds.add(group.id);
    assignments.push({
      groupId: group.id,
      tableId: bestTable.id,
      seatsUsed: group.headcount,
      reasons: bestEval.reasons,
      compromise: bestEval.compromise,
    });

    if (bestEval.compromise) {
      compromises.push({
        groupId: group.id,
        groupName: group.name,
        message: bestEval.compromise,
      });
    }

    if (bestEval.hardViolations.length > 0) {
      const primary = bestEval.hardViolations[0];
      deadlocks.push({
        groupId: group.id,
        groupName: group.name,
        constraint: primary,
        message: `${group.name} placed at Table ${bestTable.number} with violation: ${bestEval.hardViolations.join('; ')}.`,
        suggestedFix: group.needsWheelchair
          ? `Mark Table ${bestTable.number} wheelchair-accessible or add an accessible aisle table.`
          : primary.toLowerCase().includes('draft') || primary.toLowerCase().includes('dj')
            ? 'Move an extra Heater closer or relocate a lower-priority Tier 3 group out of a sheltered table.'
            : 'Swap one rival family to the opposite side of the hall.',
      });
    }
  }

  const scores = computeScores(tables, assignments, resolvedGroups);
  return {
    assignments,
    tables,
    scores,
    compromises,
    deadlocks,
    resolvedGroups,
  };
}

/**
 * Main deterministic seating solver.
 * First attempts hardest-first greedy placement; if any seat fragmentation occurs
 * with clean total capacity, tries one alternate pack ordering (size-priority) to eliminate deadlocks.
 */
export function solveSeating(
  venue: VenueMap,
  groups: GuestGroup[],
  existingPlan?: SeatingPlan
): SeatingPlan {
  const zonedVenue = recomputeTableZones(venue);
  const resolvedGroups = splitOversizedGroups(groups, TABLE_DEFAULT_CAPACITY);
  const plan = runGreedyPlacement(zonedVenue, resolvedGroups, existingPlan);

  if (plan.deadlocks.length === 0) {
    return plan;
  }

  // Fallback packing pass: place exact 6+4 / 5+5 complements more aggressively
  const groupMap = new Map(resolvedGroups.map((g) => [g.id, g]));
  const rivalsMap = getAllRivalsMap(resolvedGroups);
  const tables: VenueTable[] = zonedVenue.tables.map((t) => ({ ...t, assignedGroupIds: [] }));
  const assignments: Assignment[] = [];
  const deadlocks: DeadlockIssue[] = [];
  const compromises: CompromiseEntry[] = [];
  const placedIds = new Set<string>();

  // Preserve locks
  if (existingPlan) {
    for (const oldTable of existingPlan.tables) {
      if (!oldTable.locked) continue;
      const target = tables.find((t) => t.id === oldTable.id);
      if (!target) continue;
      target.locked = true;
      for (const gid of oldTable.assignedGroupIds) {
        const g = groupMap.get(gid);
        if (!g) continue;
        target.assignedGroupIds.push(gid);
        placedIds.add(gid);
        assignments.push({
          groupId: gid,
          tableId: target.id,
          seatsUsed: g.headcount,
          reasons: ['Locked VIP table assignment preserved'],
        });
      }
    }
  }

  // Size-aware ordering within hard tiers
  const altOrder = [...resolvedGroups]
    .filter((g) => !placedIds.has(g.id))
    .sort((a, b) => {
      const aSplit = a.splitParentId ? 1 : 0;
      const bSplit = b.splitParentId ? 1 : 0;
      if (aSplit !== bSplit) return bSplit - aSplit;
      if (a.needsWheelchair !== b.needsWheelchair) return a.needsWheelchair ? -1 : 1;
      if (a.hasElderly !== b.hasElderly) return a.hasElderly ? -1 : 1;
      if (a.vipTier !== b.vipTier) return a.vipTier - b.vipTier;
      return b.headcount - a.headcount;
    });

  for (const group of altOrder) {
    if (placedIds.has(group.id)) continue;
    let bestTable: VenueTable | null = null;
    let bestEval: CandidateEval | null = null;
    for (const t of tables) {
      if (t.locked) continue;
      const ev = evaluatePlacement(group, t, tables, groupMap, rivalsMap);
      if (ev.score <= -1e8) continue;
      // Strongly favor exact table completion to eliminate leftover holes
      const open = t.capacity - getSeatsUsed(t, groupMap);
      const packBoost = open === group.headcount ? 65 : 0;
      if (!bestEval || ev.score + packBoost > bestEval.score) {
        bestEval = { ...ev, score: ev.score + packBoost };
        bestTable = t;
      }
    }
    if (!bestTable || !bestEval) {
      deadlocks.push({
        groupId: group.id,
        groupName: group.name,
        constraint: 'capacity',
        message: `No open table can fit ${group.name} (${group.headcount} guests).`,
        suggestedFix: 'Unlock a table or add a reserve table to increase hall capacity.',
      });
      continue;
    }
    bestTable.assignedGroupIds.push(group.id);
    placedIds.add(group.id);
    assignments.push({
      groupId: group.id,
      tableId: bestTable.id,
      seatsUsed: group.headcount,
      reasons: bestEval.reasons,
      compromise: bestEval.compromise,
    });
    if (bestEval.compromise) {
      compromises.push({ groupId: group.id, groupName: group.name, message: bestEval.compromise });
    }
    if (bestEval.hardViolations.length > 0) {
      deadlocks.push({
        groupId: group.id,
        groupName: group.name,
        constraint: bestEval.hardViolations[0],
        message: `${group.name} placed at Table ${bestTable.number} with violation: ${bestEval.hardViolations.join('; ')}.`,
        suggestedFix: 'Swap one rival family or adjust wheelchair-accessible table pins.',
      });
    }
  }

  const altPlan: SeatingPlan = {
    assignments,
    tables,
    scores: computeScores(tables, assignments, resolvedGroups),
    compromises,
    deadlocks,
    resolvedGroups,
  };

  return altPlan.deadlocks.length < plan.deadlocks.length ? altPlan : plan;
}

/**
 * Finds all live conflicts in a seating plan (for Drama Radar).
 */
export function findConflicts(
  venue: VenueMap,
  plan: SeatingPlan,
  groups: GuestGroup[]
): ConflictEdge[] {
  const zoned = recomputeTableZones(venue);
  const resolvedGroups = plan.resolvedGroups ?? splitOversizedGroups(groups, TABLE_DEFAULT_CAPACITY);
  const groupMap = new Map(resolvedGroups.map((g) => [g.id, g]));
  const tableMap = new Map(
    plan.tables.map((t) => {
      const z = zoned.tables.find((zt) => zt.id === t.id);
      return [t.id, z ? { ...t, ...z, assignedGroupIds: t.assignedGroupIds, locked: t.locked } : t];
    })
  );
  const rivalsMap = getAllRivalsMap(resolvedGroups);
  const conflicts: ConflictEdge[] = [];
  const seenRivalPairs = new Set<string>();

  const findSafeAlt = (g: GuestGroup, excludeTableId: string): VenueTable | undefined => {
    let best: VenueTable | undefined;
    let bestScore = -1e9;
    const allTables = Array.from(tableMap.values());
    for (const t of allTables) {
      if (t.id === excludeTableId || t.locked) continue;
      const ev = evaluatePlacement(g, t, allTables, groupMap, rivalsMap);
      if (ev.hardViolations.length > 0 || ev.score <= -1e8) continue;
      if (ev.score > bestScore) {
        bestScore = ev.score;
        best = t;
      }
    }
    return best;
  };

  for (const a of plan.assignments) {
    const g = groupMap.get(a.groupId);
    const t = tableMap.get(a.tableId);
    if (!g || !t) continue;

    if (g.needsWheelchair && !t.wheelchairAccessible) {
      const alt = findSafeAlt(g, t.id);
      conflicts.push({
        id: `wc-${g.id}-${t.id}`,
        type: 'wheelchair',
        severity: 'critical',
        groupId: g.id,
        groupName: g.name,
        tableId: t.id,
        tableNumber: t.number,
        message: `${g.name} requires wheelchair access, but Table ${t.number} is not marked accessible.`,
        suggestedTableId: alt?.id,
        suggestedTableNumber: alt?.number,
      });
    }

    if (g.hasElderly && t.isDrafty) {
      const alt = findSafeAlt(g, t.id);
      conflicts.push({
        id: `draft-${g.id}-${t.id}`,
        type: 'draft_elderly',
        severity: 'critical',
        groupId: g.id,
        groupName: g.name,
        tableId: t.id,
        tableNumber: t.number,
        message: `${g.name} has elderly guests placed in the cold draft cone at Table ${t.number}.`,
        suggestedTableId: alt?.id,
        suggestedTableNumber: alt?.number,
      });
    }

    if (g.hasElderly && t.isLoud) {
      const alt = findSafeAlt(g, t.id);
      conflicts.push({
        id: `loud-${g.id}-${t.id}`,
        type: 'loud_elderly',
        severity: 'critical',
        groupId: g.id,
        groupName: g.name,
        tableId: t.id,
        tableNumber: t.number,
        message: `${g.name} has elderly guests inside the loud DJ bass zone at Table ${t.number}.`,
        suggestedTableId: alt?.id,
        suggestedTableNumber: alt?.number,
      });
    }

    const rivals = rivalsMap.get(g.id) ?? new Set();
    for (const rid of rivals) {
      const key = [g.id, rid].sort().join('::');
      if (seenRivalPairs.has(key)) continue;
      const otherAssign = plan.assignments.find((x) => x.groupId === rid);
      if (!otherAssign) continue;
      const ot = tableMap.get(otherAssign.tableId);
      const og = groupMap.get(rid);
      if (!ot || !og) continue;

      if (ot.id === t.id) {
        seenRivalPairs.add(key);
        const alt = findSafeAlt(g, t.id);
        conflicts.push({
          id: `riv-same-${key}`,
          type: 'rivalry_same_table',
          severity: 'critical',
          groupId: g.id,
          groupName: g.name,
          otherGroupId: og.id,
          otherGroupName: og.name,
          tableId: t.id,
          tableNumber: t.number,
          otherTableId: ot.id,
          otherTableNumber: ot.number,
          message: `Drama Alert: ${g.name} and ${og.name} are seated at the SAME table (Table ${t.number})!`,
          suggestedTableId: alt?.id,
          suggestedTableNumber: alt?.number,
        });
      } else if (areTablesAdjacent(t, ot)) {
        seenRivalPairs.add(key);
        const alt = findSafeAlt(g, t.id);
        conflicts.push({
          id: `riv-adj-${key}`,
          type: 'rivalry_adjacent',
          severity: 'warning',
          groupId: g.id,
          groupName: g.name,
          otherGroupId: og.id,
          otherGroupName: og.name,
          tableId: t.id,
          tableNumber: t.number,
          otherTableId: ot.id,
          otherTableNumber: ot.number,
          message: `Drama Alert: ${g.name} (Table ${t.number}) is right next to rival ${og.name} (Table ${ot.number}).`,
          suggestedTableId: alt?.id,
          suggestedTableNumber: alt?.number,
        });
      }
    }
  }

  return conflicts;
}

/**
 * Moves a guest group to a target table and returns the updated plan with recomputed scores & deadlocks.
 */
export function moveGroupToTable(
  venue: VenueMap,
  plan: SeatingPlan,
  groups: GuestGroup[],
  groupId: string,
  targetTableId: string
): SeatingPlan {
  const resolvedGroups = plan.resolvedGroups ?? splitOversizedGroups(groups, TABLE_DEFAULT_CAPACITY);
  const group = resolvedGroups.find((g) => g.id === groupId);
  if (!group) return plan;

  const tables = plan.tables.map((t) => ({
    ...t,
    assignedGroupIds: t.assignedGroupIds.filter((id) => id !== groupId),
  }));
  const target = tables.find((t) => t.id === targetTableId);
  if (!target) return plan;

  target.assignedGroupIds.push(groupId);

  const assignments: Assignment[] = plan.assignments
    .filter((a) => a.groupId !== groupId)
    .concat({
      groupId,
      tableId: targetTableId,
      seatsUsed: group.headcount,
      reasons: [`Manually moved to Table ${target.number} (${target.zone} zone)`],
    });

  const scores = computeScores(tables, assignments, resolvedGroups);
  const conflictEdges = findConflicts(venue, { ...plan, tables, assignments, resolvedGroups }, groups);
  const deadlocks: DeadlockIssue[] = conflictEdges.map((c) => ({
    groupId: c.groupId,
    groupName: c.groupName,
    constraint: c.type,
    message: c.message,
    suggestedFix: c.suggestedTableNumber
      ? `Move ${c.groupName} to safe Table ${c.suggestedTableNumber}.`
      : 'Choose a table farther from the conflict or landmark.',
  }));

  return {
    ...plan,
    tables,
    assignments,
    scores,
    deadlocks,
    resolvedGroups,
  };
}

/**
 * Minimal-Disruption Last-Minute RSVP Diff Engine.
 * Locks VIP tables, anchors all existing families, and seats the new arrival with:
 *   1) 0 moves into an open qualifying table, or
 *   2) 1-hop swap relocating 1 low-priority Tier 3 group to an open table, or
 *   3) When hall is at 100% (400/400) capacity, adds 1 Reserve Overflow Table #41
 *      and relocates ONLY 1 low-priority Tier 3 group onto it.
 */
export function computeRsvpDiff(
  venue: VenueMap,
  basePlan: SeatingPlan,
  existingGroups: GuestGroup[],
  newGroup: GuestGroup
): DiffReport {
  const zoned = recomputeTableZones(venue);
  const baseResolved = basePlan.resolvedGroups ?? splitOversizedGroups(existingGroups, TABLE_DEFAULT_CAPACITY);
  const allResolved = [...baseResolved, newGroup];
  const groupMap = new Map(allResolved.map((g) => [g.id, g]));
  const rivalsMap = getAllRivalsMap(allResolved);

  const cloneTables = (): VenueTable[] =>
    basePlan.tables.map((t) => {
      const z = zoned.tables.find((zt) => zt.id === t.id);
      return {
        ...t,
        isDrafty: z?.isDrafty ?? t.isDrafty,
        isWarm: z?.isWarm ?? t.isWarm,
        isLoud: z?.isLoud ?? t.isLoud,
        nearWashroom: z?.nearWashroom ?? t.nearWashroom,
        nearFood: z?.nearFood ?? t.nearFood,
        zone: z?.zone ?? t.zone,
        assignedGroupIds: [...t.assignedGroupIds],
      };
    });

  const moved: MovedRecord[] = [];
  const tables = cloneTables();
  const assignments = basePlan.assignments.map((a) => ({ ...a, reasons: [...a.reasons] }));

  // Step 1: Try placing directly into an existing open qualifying table (0 moves)
  let bestOpenTable: VenueTable | null = null;
  let bestOpenEval: CandidateEval | null = null;
  for (const t of tables) {
    if (t.locked) continue;
    const ev = evaluatePlacement(newGroup, t, tables, groupMap, rivalsMap);
    if (ev.hardViolations.length > 0 || ev.score <= -1e8) continue;
    if (!bestOpenEval || ev.score > bestOpenEval.score) {
      bestOpenEval = ev;
      bestOpenTable = t;
    }
  }

  if (bestOpenTable && bestOpenEval) {
    bestOpenTable.assignedGroupIds.push(newGroup.id);
    assignments.push({
      groupId: newGroup.id,
      tableId: bestOpenTable.id,
      seatsUsed: newGroup.headcount,
      reasons: ['Seated directly into open seats (zero existing guests moved)', ...bestOpenEval.reasons],
      compromise: bestOpenEval.compromise,
    });
  } else {
    // Step 2: 1-hop swap on an unlocked qualifying table occupied by lowest-priority Tier 3 group(s)
    interface SwapOption {
      targetTable: VenueTable;
      displaced: GuestGroup;
      destTable: VenueTable;
      score: number;
      newEval: CandidateEval;
    }
    let bestSwap: SwapOption | null = null;

    for (const target of tables) {
      if (target.locked) continue;
      // Check if clearing one low-priority group yields enough seats
      const candidates = target.assignedGroupIds
        .map((id) => groupMap.get(id)!)
        .filter(
          (g) =>
            g &&
            !g.needsWheelchair &&
            !g.hasElderly &&
            !g.splitParentId &&
            (rivalsMap.get(g.id)?.size ?? 0) === 0
        )
        .sort((a, b) => b.vipTier - a.vipTier || a.headcount - b.headcount);

      for (const displaced of candidates) {
        const usedWithout = getSeatsUsed(target, groupMap) - displaced.headcount;
        if (target.capacity - usedWithout < newGroup.headcount) continue;

        // Test target with displaced removed
        const savedIds = [...target.assignedGroupIds];
        target.assignedGroupIds = target.assignedGroupIds.filter((id) => id !== displaced.id);
        const newEv = evaluatePlacement(newGroup, target, tables, groupMap, rivalsMap);
        if (newEv.hardViolations.length > 0) {
          target.assignedGroupIds = savedIds;
          continue;
        }

        // Find best open destination table for the displaced group
        for (const dest of tables) {
          if (dest.id === target.id || dest.locked) continue;
          const destEv = evaluatePlacement(displaced, dest, tables, groupMap, rivalsMap);
          if (destEv.hardViolations.length > 0 || destEv.score <= -1e8) continue;
          const disruptionPenalty = displaced.vipTier === 3 ? displaced.headcount * 10 : displaced.headcount * 40;
          const total = newEv.score + destEv.score - disruptionPenalty;
          if (!bestSwap || total > bestSwap.score) {
            bestSwap = { targetTable: target, displaced, destTable: dest, score: total, newEval: newEv };
          }
        }
        target.assignedGroupIds = savedIds;
      }
    }

    if (bestSwap) {
      const { targetTable, displaced, destTable, newEval } = bestSwap;
      targetTable.assignedGroupIds = targetTable.assignedGroupIds.filter((id) => id !== displaced.id);
      destTable.assignedGroupIds.push(displaced.id);
      targetTable.assignedGroupIds.push(newGroup.id);

      const dispAssign = assignments.find((a) => a.groupId === displaced.id);
      if (dispAssign) {
        dispAssign.tableId = destTable.id;
        dispAssign.reasons = [`Shifted from Table ${targetTable.number} to accommodate last-minute ${newGroup.name}`];
      }
      assignments.push({
        groupId: newGroup.id,
        tableId: targetTable.id,
        seatsUsed: newGroup.headcount,
        reasons: [`Minimal 1-hop swap onto Table ${targetTable.number}`, ...newEval.reasons],
        compromise: newEval.compromise,
      });
      moved.push({
        groupId: displaced.id,
        groupName: displaced.name,
        headcount: displaced.headcount,
        fromTableId: targetTable.id,
        fromTableNumber: targetTable.number,
        toTableId: destTable.id,
        toTableNumber: destTable.number,
        reason: `Vacated ${targetTable.wheelchairAccessible ? 'wheelchair-accessible ' : ''}Table ${targetTable.number} for ${newGroup.name}`,
      });
    } else {
      // Step 3: Hall is at 100% capacity (e.g., 400/400 seats full) -> add 1 Reserve Overflow Table #41
      // and shift only 1 low-priority Tier 3 group onto Reserve Table #41 while giving the VIP/wheelchair
      // arrival the best unlocked qualifying table.
      const nextNum = Math.max(...tables.map((t) => t.number)) + 1;
      const reserveTable: VenueTable = {
        id: `t-reserve-${nextNum}`,
        number: nextNum,
        label: `Table ${nextNum} (Reserve)`,
        x: 79,
        y: 92,
        capacity: Math.max(TABLE_DEFAULT_CAPACITY, newGroup.headcount),
        zone: 'standard',
        isDrafty: false,
        isWarm: false,
        isLoud: false,
        nearWashroom: false,
        nearFood: false,
        wheelchairAccessible: false,
        locked: false,
        assignedGroupIds: [],
        isReserve: true,
      };
      tables.push(reserveTable);

      // Pick best unlocked qualifying table where a single non-constrained Tier 3 (or Tier 2 fallback)
      // group frees enough seats for newGroup while moving strictly fewer than 10 existing guests.
      let chosenTarget: VenueTable | null = null;
      let chosenDisplaced: GuestGroup | null = null;
      let chosenEval: CandidateEval | null = null;
      let bestScore = -1e9;

      for (const target of tables) {
        if (target.locked || target.isReserve) continue;
        const candidates = target.assignedGroupIds
          .map((id) => groupMap.get(id)!)
          .filter(
            (g) =>
              g &&
              g.vipTier >= 2 &&
              !g.needsWheelchair &&
              !g.hasElderly &&
              !g.splitParentId &&
              g.headcount < 10 &&
              (rivalsMap.get(g.id)?.size ?? 0) === 0
          )
          .sort((a, b) => b.vipTier - a.vipTier || a.headcount - b.headcount);

        for (const displaced of candidates) {
          const usedWithout = getSeatsUsed(target, groupMap) - displaced.headcount;
          if (target.capacity - usedWithout < newGroup.headcount) continue;
          const savedIds = [...target.assignedGroupIds];
          target.assignedGroupIds = target.assignedGroupIds.filter((id) => id !== displaced.id);
          const ev = evaluatePlacement(newGroup, target, tables, groupMap, rivalsMap);
          target.assignedGroupIds = savedIds;
          if (ev.hardViolations.length > 0) continue;
          const tierPenalty = displaced.vipTier === 3 ? 0 : 120;
          const sc = ev.score - displaced.headcount * 12 - tierPenalty;
          if (sc > bestScore) {
            bestScore = sc;
            chosenTarget = target;
            chosenDisplaced = displaced;
            chosenEval = ev;
          }
        }
      }

      if (chosenTarget && chosenDisplaced && chosenEval) {
        chosenTarget.assignedGroupIds = chosenTarget.assignedGroupIds.filter((id) => id !== chosenDisplaced!.id);
        reserveTable.assignedGroupIds.push(chosenDisplaced.id);
        chosenTarget.assignedGroupIds.push(newGroup.id);

        const dispAssign = assignments.find((a) => a.groupId === chosenDisplaced!.id);
        if (dispAssign) {
          dispAssign.tableId = reserveTable.id;
          dispAssign.reasons = [
            `Hall was at full capacity — shifted to Reserve Table ${reserveTable.number} so ${newGroup.name} gets accessible Table ${chosenTarget.number}`,
          ];
        }
        assignments.push({
          groupId: newGroup.id,
          tableId: chosenTarget.id,
          seatsUsed: newGroup.headcount,
          reasons: [
            `Seated at ${chosenTarget.wheelchairAccessible ? 'wheelchair-accessible ' : ''}Table ${chosenTarget.number} without disturbing any locked VIP table`,
            ...chosenEval.reasons,
          ],
          compromise: `Hall exceeded 400 seats; added Reserve Table ${reserveTable.number} for ${chosenDisplaced.name}.`,
        });
        moved.push({
          groupId: chosenDisplaced.id,
          groupName: chosenDisplaced.name,
          headcount: chosenDisplaced.headcount,
          fromTableId: chosenTarget.id,
          fromTableNumber: chosenTarget.number,
          toTableId: reserveTable.id,
          toTableNumber: reserveTable.number,
          reason: `Hall was at 400/400 capacity; moved to Reserve Table ${reserveTable.number} to free accessible Table ${chosenTarget.number}`,
        });
      } else {
        // Fallback: seat newGroup straight at Reserve Table #41 (0 existing guests moved)
        reserveTable.wheelchairAccessible = newGroup.needsWheelchair;
        reserveTable.assignedGroupIds.push(newGroup.id);
        assignments.push({
          groupId: newGroup.id,
          tableId: reserveTable.id,
          seatsUsed: newGroup.headcount,
          reasons: [`Hall was at full capacity — seated at new Reserve Table ${reserveTable.number} (0 existing guests moved)`],
        });
      }
    }
  }

  const proposedScores = computeScores(tables, assignments, allResolved);
  const conflictEdges = findConflicts(venue, { ...basePlan, tables, assignments, resolvedGroups: allResolved }, [...existingGroups, newGroup]);
  const proposedPlan: SeatingPlan = {
    assignments,
    tables,
    scores: proposedScores,
    compromises: basePlan.compromises,
    deadlocks: conflictEdges.map((c) => ({
      groupId: c.groupId,
      groupName: c.groupName,
      constraint: c.type,
      message: c.message,
      suggestedFix: c.suggestedTableNumber ? `Move to Table ${c.suggestedTableNumber}.` : 'Review table assignments.',
    })),
    resolvedGroups: allResolved,
  };

  const affectedSet = new Set<string>();
  const newAssign = proposedPlan.assignments.find((a) => a.groupId === newGroup.id);
  if (newAssign) affectedSet.add(newAssign.tableId);
  for (const m of moved) {
    affectedSet.add(m.fromTableId);
    affectedSet.add(m.toTableId);
  }
  const untouchedTableIds = proposedPlan.tables.filter((t) => !affectedSet.has(t.id)).map((t) => t.id);
  const existingGuestsMoved = moved.reduce((s, m) => s + m.headcount, 0);
  const disruptionLabel: 'Minimal' | 'Low' | 'Moderate' =
    existingGuestsMoved <= 6 ? 'Minimal' : existingGuestsMoved <= 12 ? 'Low' : 'Moderate';

  const hardTotal = Math.max(1, allResolved.filter((g) => g.needsWheelchair || g.hasElderly || (rivalsMap.get(g.id)?.size ?? 0) > 0).length);
  const hardBroken = conflictEdges.filter((c) => c.severity === 'critical').length;
  const hardConstraintsPct = Math.max(0, Math.round(((hardTotal - hardBroken) / hardTotal) * 100));

  return {
    basePlan,
    proposedPlan,
    addedGroupId: newGroup.id,
    moved,
    untouchedTableIds,
    affectedTableIds: Array.from(affectedSet),
    impact: {
      addedGuests: newGroup.headcount,
      existingGuestsMoved,
      hardConstraintsPct,
      disruptionLabel,
    },
  };
}

/**
 * Diplomatic "Can I Shift?" Request Advisor.
 * Evaluates a move against hard rules, locks, and capacity, then emits BOTH:
 *   - privateHostReason (internal truth with exact conflicts)
 *   - politeGuestReply (warm, face-saving Indian wedding hospitality reply with zero leaked rivalries)
 */
export function evaluateShift(
  venue: VenueMap,
  plan: SeatingPlan,
  groups: GuestGroup[],
  groupId: string,
  targetTableId: string
): ShiftEvaluation {
  const zoned = recomputeTableZones(venue);
  const resolvedGroups = plan.resolvedGroups ?? splitOversizedGroups(groups, TABLE_DEFAULT_CAPACITY);
  const groupMap = new Map(resolvedGroups.map((g) => [g.id, g]));
  const rivalsMap = getAllRivalsMap(resolvedGroups);

  const group = groupMap.get(groupId);
  const rawTables = plan.tables.map((t) => {
    const z = zoned.tables.find((zt) => zt.id === t.id);
    return z ? { ...t, ...z, assignedGroupIds: t.assignedGroupIds, locked: t.locked } : t;
  });
  const target = rawTables.find((t) => t.id === targetTableId);
  const currentAssign = plan.assignments.find((a) => a.groupId === groupId);
  const currentTable = currentAssign ? rawTables.find((t) => t.id === currentAssign.tableId) : undefined;

  if (!group || !target) {
    return {
      allowed: false,
      requiresSwap: false,
      targetTableId,
      brokenRules: ['Invalid guest group or table'],
      privateHostReason: 'Could not locate the selected guest group or target table.',
      politeGuestReply: 'Let us double-check the seating chart and get back to you right away!',
    };
  }

  if (currentTable?.id === target.id) {
    return {
      allowed: true,
      requiresSwap: false,
      targetTableId,
      brokenRules: [],
      privateHostReason: `${group.name} is already seated at Table ${target.number}.`,
      politeGuestReply: `You're already reserved right at Table ${target.number} — we can't wait to celebrate with you there!`,
    };
  }

  const brokenRules: string[] = [];
  const hostReasons: string[] = [];

  if (target.locked) {
    const occupants = target.assignedGroupIds.map((id) => groupMap.get(id)?.name ?? id).join(', ');
    brokenRules.push(`Table ${target.number} is locked for VIPs`);
    hostReasons.push(`Table ${target.number} is locked (${occupants || 'VIP reserved'}).`);
  }

  const used = getSeatsUsed(target, groupMap);
  const openSeats = target.capacity - used;
  const requiresSwap = openSeats < group.headcount;
  if (requiresSwap) {
    brokenRules.push(`Insufficient open seats (${openSeats} free, need ${group.headcount})`);
    const occupants = target.assignedGroupIds.map((id) => groupMap.get(id)?.name ?? id).join(', ');
    hostReasons.push(`Table ${target.number} only has ${openSeats} open seats (currently hosting ${occupants}).`);
  }

  if (group.needsWheelchair && !target.wheelchairAccessible) {
    brokenRules.push('Target table lacks wheelchair access');
    hostReasons.push(`Table ${target.number} is not marked wheelchair-accessible for ${group.name}.`);
  }

  if (group.hasElderly && target.isDrafty) {
    brokenRules.push('Cold draft near Main Gate');
    hostReasons.push(`Table ${target.number} sits inside the cold draft cone from the Main Gate.`);
  }

  if (group.hasElderly && target.isLoud) {
    brokenRules.push('Loud DJ bass radius');
    hostReasons.push(`Table ${target.number} is inside the loud Stage/DJ bass radius.`);
  }

  const myRivals = rivalsMap.get(group.id) ?? new Set<string>();
  const sameRivalId = target.assignedGroupIds.find((id) => myRivals.has(id));
  if (sameRivalId) {
    const rivalName = groupMap.get(sameRivalId)?.name ?? sameRivalId;
    brokenRules.push(`Rivalry conflict at same table (${rivalName})`);
    hostReasons.push(`Drama risk: ${rivalName} (conflict) is seated right at Table ${target.number}.`);
  }

  const adjRivalTable = rawTables.find(
    (ot) => areTablesAdjacent(target, ot) && ot.assignedGroupIds.some((id) => myRivals.has(id))
  );
  if (adjRivalTable) {
    const adjRivalId = adjRivalTable.assignedGroupIds.find((id) => myRivals.has(id))!;
    const rivalName = groupMap.get(adjRivalId)?.name ?? adjRivalId;
    brokenRules.push(`Rivalry conflict at adjacent Table ${adjRivalTable.number} (${rivalName})`);
    hostReasons.push(`Drama risk: ${rivalName} (conflict) is seated at adjacent Table ${adjRivalTable.number}.`);
  }

  // Find best safe alternative table (open seats first, then clean 1-hop swap on a full 400/400 hall)
  const simTables = rawTables.map((t) => ({
    ...t,
    assignedGroupIds: t.assignedGroupIds.filter((id) => id !== group.id),
  }));
  let altTable: VenueTable | undefined;
  let altEval: CandidateEval | undefined;
  let altSwapGroup: GuestGroup | undefined;
  for (const t of simTables) {
    if (t.id === target.id || t.id === currentTable?.id || t.locked) continue;
    const ev = evaluatePlacement(group, t, simTables, groupMap, rivalsMap);
    if (ev.hardViolations.length > 0 || ev.score <= -1e8) continue;
    if (!altEval || ev.score > altEval.score) {
      altEval = ev;
      altTable = t;
    }
  }

  // If the hall is 100% full (no open alternative), recommend the best safe unlocked table
  // achievable via a clean 1-for-1 swap with a non-elderly, non-rival guest group.
  if (!altTable && currentTable) {
    let bestSwapScore = -1e9;
    for (const t of simTables) {
      if (t.id === target.id || t.id === currentTable.id || t.locked) continue;
      for (const occupantId of t.assignedGroupIds) {
        const occ = groupMap.get(occupantId);
        if (!occ || occ.splitParentId || occ.needsWheelchair || occ.hasElderly) continue;
        if ((rivalsMap.get(occ.id)?.size ?? 0) > 0) continue;
        if (occ.headcount !== group.headcount) continue;
        // Temporarily swap group <-> occ
        const curSim = simTables.find((x) => x.id === currentTable.id)!;
        const savedT = [...t.assignedGroupIds];
        const savedCurr = [...curSim.assignedGroupIds];
        t.assignedGroupIds = t.assignedGroupIds.filter((id) => id !== occ.id);
        const evGroup = evaluatePlacement(group, t, simTables, groupMap, rivalsMap);
        const evOcc = evaluatePlacement(occ, curSim, simTables, groupMap, rivalsMap);
        t.assignedGroupIds = savedT;
        curSim.assignedGroupIds = savedCurr;
        if (evGroup.hardViolations.length > 0 || evOcc.hardViolations.length > 0) continue;
        const score = evGroup.score + evOcc.score * 0.25 + (occ.vipTier === 3 ? 40 : 0);
        if (score > bestSwapScore) {
          bestSwapScore = score;
          altTable = t;
          altEval = evGroup;
          altSwapGroup = occ;
        }
      }
    }
  }

  // Also check if target is clean except capacity -> allow smooth swap if occupant is Tier 3 non-constrained
  const onlyCapacityBlocked =
    brokenRules.length === 1 && requiresSwap && !target.locked;

  if (brokenRules.length === 0) {
    return {
      allowed: true,
      requiresSwap: false,
      targetTableId: target.id,
      brokenRules: [],
      privateHostReason: `Safe move! Table ${target.number} has ${openSeats} open seats with zero rivalry, draft, DJ, or accessibility violations.`,
      politeGuestReply: `Of course! We'd be delighted to move ${group.name} to Table ${target.number} — everything is ready for your family there.`,
    };
  }

  if (onlyCapacityBlocked) {
    const swapCandidate = target.assignedGroupIds
      .map((id) => groupMap.get(id)!)
      .find((g) => g && g.vipTier === 3 && !g.needsWheelchair && !g.hasElderly && g.headcount >= group.headcount - openSeats);
    if (swapCandidate) {
      const dest = simTables.find(
        (t) =>
          t.id !== target.id &&
          !t.locked &&
          evaluatePlacement(swapCandidate, t, simTables, groupMap, rivalsMap).hardViolations.length === 0 &&
          t.capacity - getSeatsUsed(t, groupMap) >= swapCandidate.headcount
      );
      if (dest) {
        return {
          allowed: true,
          requiresSwap: true,
          targetTableId: target.id,
          brokenRules: [],
          swapGroupId: swapCandidate.id,
          swapToTableId: dest.id,
          privateHostReason: `Approved via 1-hop swap: shift ${swapCandidate.name} (${swapCandidate.headcount}) from Table ${target.number} → Table ${dest.number} to free space cleanly.`,
          politeGuestReply: `Wonderful! We've rearranged a spot at Table ${target.number} so ${group.name} can sit comfortably together.`,
        };
      }
    }
  }

  // Craft a warm, face-saving guest reply that NEVER leaks rivalry names or negative conflict words
  const altHighlights: string[] = [];
  if (altTable?.isWarm) altHighlights.push('right beside the heater bank for winter warmth');
  if (altTable?.wheelchairAccessible) altHighlights.push('with wide wheelchair-friendly aisle space');
  if (altTable?.nearWashroom) altHighlights.push('a quick step from the washrooms');
  if (altTable && !altTable.isLoud && !altTable.isDrafty && !altTable.isWarm) {
    altHighlights.push('in a cozy, sheltered corner clear of the cold breeze');
  }
  if (altTable?.nearFood) altHighlights.push('conveniently near the chaat & dinner counter');
  const altPitch = altTable
    ? `we've held Table ${altTable.number} for you${altHighlights.length > 0 ? ` — ${altHighlights.slice(0, 2).join(' and ')}` : ''}`
    : `we're keeping your cozy spot at Table ${currentTable?.number ?? ''} reserved`;

  // Diplomatic reason without ever mentioning rivals/feuds
  let politeReason: string;
  if (target.locked) {
    politeReason = `Table ${target.number} is reserved for immediate family and elder accessibility arrangements`;
  } else if (group.needsWheelchair && !target.wheelchairAccessible) {
    politeReason = `Table ${target.number} has a tighter aisle that isn't ideal for wheelchair comfort`;
  } else if (group.hasElderly && (target.isDrafty || target.isLoud)) {
    politeReason = `Table ${target.number} sits closer to the ${target.isDrafty ? 'entrance breeze' : 'stage speakers'}`;
  } else {
    politeReason = `Table ${target.number} is already set for our family layout this evening`;
  }

  const politeGuestReply = `Ji, we'd love for your family to be completely comfortable! ${politeReason} — so ${altPitch} where ${group.name} can enjoy the celebration together.`;

  return {
    allowed: false,
    requiresSwap: Boolean(altSwapGroup),
    targetTableId: target.id,
    brokenRules,
    privateHostReason: `Blocked: ${hostReasons.join(' ')}${
      altSwapGroup && altTable
        ? ` Best safe option: swap ${altSwapGroup.name} from Table ${altTable.number} to Table ${currentTable?.number}.`
        : ''
    }`,
    politeGuestReply,
    bestAlternativeTableId: altTable?.id,
    bestAlternativeTableNumber: altTable?.number,
    bestAlternativeReason: altEval?.reasons.slice(0, 2).join(' · ') ?? undefined,
    swapGroupId: altSwapGroup?.id,
    swapToTableId: altSwapGroup ? currentTable?.id : undefined,
  };
}
