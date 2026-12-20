import { createSample400Wedding, createSampleWinterHall, LAST_MINUTE_GUPTA_PRESET } from '../shared/seedData.ts';
import { areTablesAdjacent, computeRsvpDiff, evaluateShift, findConflicts, solveSeating } from '../shared/solver.ts';

const venue = createSampleWinterHall();
const guests = createSample400Wedding();
const totalGuests = guests.reduce((s, g) => s + g.headcount, 0);

console.log(`TOTAL_GUESTS: ${totalGuests} (across ${guests.length} groups)`);

const plan = solveSeating(venue, guests);
const seatedGuests = plan.assignments.reduce((s, a) => s + a.seatsUsed, 0);
console.log(`SEATED_GUESTS: ${seatedGuests} / ${totalGuests}`);
console.log(`DEADLOCKS: ${plan.deadlocks.length}`);
console.log(`COMPROMISES: ${plan.compromises.length}`);
console.log(`SCORES: ${JSON.stringify(plan.scores)}`);

if (plan.deadlocks.length > 0) {
  console.log('DEADLOCK_DETAILS:', JSON.stringify(plan.deadlocks, null, 2));
}

// Check 14-member Bansal Joint Family split across 2 adjacent tables
const splits = plan.assignments.filter((a) => a.groupId.startsWith('g-bansal__part'));
const t1 = plan.tables.find((t) => t.id === splits[0]?.tableId);
const t2 = plan.tables.find((t) => t.id === splits[1]?.tableId);
const isAdj = Boolean(t1 && t2 && areTablesAdjacent(t1, t2));
console.log(
  `BANSAL_SPLIT: ${splits.map((s) => s.seatsUsed).join(' + ')} on Tables ${t1?.number} & ${t2?.number} (adjacent=${isAdj})`
);

// Check initial conflicts
const conflicts = findConflicts(venue, plan, guests);
console.log(`INITIAL_CONFLICTS: ${conflicts.length}`);
if (conflicts.length > 0) {
  console.log('CONFLICT_DETAILS:', JSON.stringify(conflicts, null, 2));
}

// Check table occupancy distribution
const fullTables = plan.tables.filter((t) => {
  const used = plan.assignments.filter((a) => a.tableId === t.id).reduce((s, a) => s + a.seatsUsed, 0);
  return used === t.capacity;
}).length;
console.log(`FULL_TABLES: ${fullTables} / ${plan.tables.length}`);

// Check minimal-disruption RSVP diff with locked VIP tables
const vipTables = plan.tables.filter((t) =>
  t.assignedGroupIds.some(
    (id) => id === 'g-bride-parents' || id === 'g-groom-parents' || id === 'g-dadi-dada'
  )
);
vipTables.forEach((t) => (t.locked = true));

const diff = computeRsvpDiff(venue, plan, guests, LAST_MINUTE_GUPTA_PRESET);
console.log(`DIFF_IMPACT: ${JSON.stringify(diff.impact)}`);
console.log(`DIFF_MOVED: ${JSON.stringify(diff.moved)}`);
const guptaAssign = diff.proposedPlan.assignments.find((a) => a.groupId === LAST_MINUTE_GUPTA_PRESET.id);
const guptaTable = diff.proposedPlan.tables.find((t) => t.id === guptaAssign?.tableId);
console.log(
  `GUPTA_TABLE: #${guptaTable?.number} (wc=${guptaTable?.wheelchairAccessible}, warm=${guptaTable?.isWarm}, drafty=${guptaTable?.isDrafty}, loud=${guptaTable?.isLoud})`
);
const locksIntact = vipTables.every((vt) => {
  const pt = diff.proposedPlan.tables.find((x) => x.id === vt.id);
  return pt && JSON.stringify(pt.assignedGroupIds) === JSON.stringify(vt.assignedGroupIds);
});
console.log(`LOCKED_VIPS_INTACT: ${locksIntact}`);

// Check Diplomatic Shift Advisor
const vermaAssign = plan.assignments.find((a) => a.groupId === 'g-verma-uncle');
const shift = evaluateShift(venue, plan, guests, 'g-sharma-uncle', vermaAssign.tableId);
console.log(`SHIFT_ALLOWED: ${shift.allowed}`);
console.log(`SHIFT_PRIVATE: ${shift.privateHostReason}`);
console.log(`SHIFT_POLITE: ${shift.politeGuestReply}`);
console.log(`SHIFT_ALT: Table #${shift.bestAlternativeTableNumber} (${shift.bestAlternativeReason})`);

// Hard assertions
const failures = [];
if (totalGuests !== 400) failures.push(`Expected 400 guests, got ${totalGuests}`);
if (seatedGuests !== 400) failures.push(`Expected 400 seated, got ${seatedGuests}`);
if (plan.deadlocks.length > 0) failures.push(`Expected 0 deadlocks, got ${plan.deadlocks.length}`);
if (conflicts.length > 0) failures.push(`Expected 0 initial conflicts, got ${conflicts.length}`);
if (!isAdj || splits.length !== 2) failures.push('Bansal Joint Family did not split onto 2 adjacent tables');
if (!guptaTable) failures.push('Gupta Family was not seated in RSVP diff');
if (diff.impact.existingGuestsMoved >= 10)
  failures.push(`RSVP diff moved ${diff.impact.existingGuestsMoved} guests (must be < 10)`);
if (!locksIntact) failures.push('Locked VIP tables were modified during RSVP diff');
if (shift.allowed) failures.push('Diplomatic shift should have blocked Sharma Uncle onto Verma Uncle table');
if (/verma|sharma|rival|feud|conflict/i.test(shift.politeGuestReply.replace('Sharma Uncle Family', ''))) {
  failures.push(`Polite guest reply leaked conflict terms: ${shift.politeGuestReply}`);
}

if (failures.length > 0) {
  console.error('\nFAILURES:\n' + failures.map((f) => ' - ' + f).join('\n'));
  process.exit(1);
}
console.log('\nALL SOLVER INVARIANTS PASSED!');

