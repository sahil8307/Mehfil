export type LandmarkType = 'gate' | 'heater' | 'stage_dj' | 'washroom' | 'food';

export type VenueZone = 'warm' | 'sheltered' | 'standard' | 'draft';

export type SourceMode = 'bedrock' | 'fallback' | 'sample';

export type VipTier = 1 | 2 | 3;

export type GuestSide = 'bride' | 'groom' | 'both';

export interface Landmark {
  id: string;
  type: LandmarkType;
  label: string;
  x: number;
  y: number;
  radius: number;
}

export interface VenueTable {
  id: string;
  number: number;
  label: string;
  x: number;
  y: number;
  capacity: number;
  zone: VenueZone;
  isDrafty: boolean;
  isWarm: boolean;
  isLoud: boolean;
  nearWashroom: boolean;
  nearFood: boolean;
  wheelchairAccessible: boolean;
  locked: boolean;
  assignedGroupIds: string[];
  isReserve?: boolean;
}

export interface VenueMap {
  name: string;
  width: 100;
  height: 100;
  landmarks: Landmark[];
  tables: VenueTable[];
  sourceMode: SourceMode;
}

export interface GuestGroup {
  id: string;
  name: string;
  headcount: number;
  relation: string;
  vipTier: VipTier;
  side: GuestSide;
  hasElderly: boolean;
  needsWheelchair: boolean;
  prefersWarm: boolean;
  prefersQuiet: boolean;
  avoidGroupIds: string[];
  bondGroupIds: string[];
  splitParentId?: string;
  mustBeAdjacent?: boolean;
  isLastMinute?: boolean;
  notes?: string;
}

export interface Assignment {
  groupId: string;
  tableId: string;
  seatsUsed: number;
  reasons: string[];
  compromise?: string;
}

export interface DeadlockIssue {
  groupId: string;
  groupName: string;
  constraint: string;
  message: string;
  suggestedFix: string;
}

export interface ScoreBreakdown {
  overall: number;
  warmth: number;
  accessibility: number;
  quietComfort: number;
  zeroDrama: number;
}

export interface CompromiseEntry {
  groupId: string;
  groupName: string;
  message: string;
}

export interface SeatingPlan {
  assignments: Assignment[];
  tables: VenueTable[];
  scores: ScoreBreakdown;
  compromises: CompromiseEntry[];
  deadlocks: DeadlockIssue[];
  /** Expanded guest records (including split sub-groups) used inside this plan. */
  resolvedGroups?: GuestGroup[];
}

export interface MovedRecord {
  groupId: string;
  groupName: string;
  headcount: number;
  fromTableId: string;
  fromTableNumber: number;
  toTableId: string;
  toTableNumber: number;
  reason: string;
}

export interface DiffReport {
  basePlan: SeatingPlan;
  proposedPlan: SeatingPlan;
  addedGroupId: string;
  moved: MovedRecord[];
  untouchedTableIds: string[];
  affectedTableIds: string[];
  impact: {
    addedGuests: number;
    existingGuestsMoved: number;
    hardConstraintsPct: number;
    disruptionLabel: 'Minimal' | 'Low' | 'Moderate';
  };
}

export interface ShiftEvaluation {
  allowed: boolean;
  requiresSwap: boolean;
  targetTableId: string;
  brokenRules: string[];
  privateHostReason: string;
  politeGuestReply: string;
  bestAlternativeTableId?: string;
  bestAlternativeTableNumber?: number;
  bestAlternativeReason?: string;
  swapGroupId?: string;
  swapToTableId?: string;
}

export interface ConflictEdge {
  id: string;
  type: 'rivalry_same_table' | 'rivalry_adjacent' | 'wheelchair' | 'draft_elderly' | 'loud_elderly' | 'locked';
  severity: 'critical' | 'warning';
  groupId: string;
  groupName: string;
  otherGroupId?: string;
  otherGroupName?: string;
  tableId: string;
  tableNumber: number;
  otherTableId?: string;
  otherTableNumber?: number;
  message: string;
  suggestedTableId?: string;
  suggestedTableNumber?: number;
}

export interface ParsedDiaryResult {
  groups: GuestGroup[];
  sourceMode: SourceMode;
  summary: string;
  rawTranscript?: string;
}

export interface ScanHallRequest {
  imageBase64?: string;
  mimeType?: string;
  useSample?: boolean;
}

export interface ParseGuestsRequest {
  imageBase64?: string;
  mimeType?: string;
  voiceText?: string;
  useSample?: boolean;
  existingGroups?: Array<{ id: string; name: string }>;
}

export interface SolveActionRequest {
  action: 'solve' | 'rsvp_diff' | 'evaluate_shift';
  venue: VenueMap;
  groups: GuestGroup[];
  existingPlan?: SeatingPlan;
  newGroup?: GuestGroup;
  targetGroupId?: string;
  targetTableId?: string;
}

export const TABLE_DEFAULT_CAPACITY = 10;

export const ADJACENCY_MAX_DISTANCE = 16.5;

export const RELATION_TIER_MAP: Array<{ tier: VipTier; keywords: string[] }> = [
  {
    tier: 1,
    keywords: [
      'parent', 'mom', 'dad', 'mother', 'father', 'mummy', 'papa',
      'dadi', 'dada', 'nani', 'nana', 'grandparent', 'grandfather', 'grandmother',
      'brother', 'sister', 'sibling', 'bhabhi', 'jija', 'in-law', 'inlaw',
      'joint family', 'tauji', 'taiji', 'great-aunt', 'immediate',
    ],
  },
  {
    tier: 2,
    keywords: [
      'mama', 'mami', 'chacha', 'chachi', 'bua', 'fufa', 'fufaji',
      'mausi', 'mausa', 'uncle', 'aunt', 'cousin', 'relative', 'family elder',
    ],
  },
  {
    tier: 3,
    keywords: [
      'friend', 'colleague', 'office', 'neighbor', 'neighbour', 'college',
      'school', 'batchmate', 'boss', 'team', 'club', 'squad', 'roomie',
      'doctor', 'planner', 'crew', 'member', 'guest',
    ],
  },
];

export function inferVipTier(relation: string): VipTier {
  const lower = relation.toLowerCase();
  for (const entry of RELATION_TIER_MAP) {
    if (entry.keywords.some((kw) => lower.includes(kw))) {
      return entry.tier;
    }
  }
  return 3;
}

export function inferZone(
  table: Pick<VenueTable, 'isDrafty' | 'isWarm' | 'isLoud'>
): VenueZone {
  if (table.isDrafty) return 'draft';
  if (table.isWarm && !table.isLoud) return 'warm';
  if (!table.isLoud) return 'sheltered';
  return 'standard';
}

