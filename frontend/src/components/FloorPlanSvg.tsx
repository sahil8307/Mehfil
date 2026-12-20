import { useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type {
  ConflictEdge,
  DiffReport,
  GuestGroup,
  Landmark,
  VenueMap,
  VenueTable,
} from '@shared/schema.ts';

export interface OverlayToggles {
  draft: boolean;
  warmth: boolean;
  noise: boolean;
  drama: boolean;
}

interface FloorPlanSvgProps {
  venue: VenueMap;
  tables: VenueTable[];
  groups: GuestGroup[];
  overlays: OverlayToggles;
  selectedTableId: string | null;
  onSelectTable: (tableId: string) => void;
  onToggleLock?: (tableId: string) => void;
  onMoveGroupDrop?: (groupId: string, targetTableId: string) => void;
  draggableLandmarks?: boolean;
  onMoveLandmark?: (landmarkId: string, x: number, y: number) => void;
  wheelchairPaintMode?: boolean;
  conflicts?: ConflictEdge[];
  diffReport?: DiffReport | null;
  highlightTargetTableId?: string | null;
  highlightAlternativeTableId?: string | null;
  highlightBlocked?: boolean;
  showOccupancy?: boolean;
}

// High-resolution 1000×700 architectural wedding blueprint coordinate space
const SVG_W = 1000;
const SVG_H = 700;
const HALL_X = 76;
const HALL_Y = 68;
const HALL_W = 848;
const HALL_H = 564;

const toX = (nx: number) => HALL_X + (nx / 100) * HALL_W;
const toY = (ny: number) => HALL_Y + (ny / 100) * HALL_H;
const toRx = (nr: number) => (nr / 100) * HALL_W;
const toRy = (nr: number) => (nr / 100) * HALL_H;

const CHAIR_INDICES = Array.from({ length: 10 }, (_, i) => i);

function tableTheme(table: VenueTable) {
  if (table.isReserve) {
    return {
      cloth: '#112520',
      inner: 'rgba(52, 199, 141, 0.22)',
      stroke: '#34C78D',
      accent: '#6EE7B7',
      text: '#ECFDF5',
    };
  }
  if (table.zone === 'warm') {
    return {
      cloth: '#231C11',
      inner: 'rgba(229, 169, 60, 0.20)',
      stroke: '#E5A93C',
      accent: '#FDE68A',
      text: '#FFFBEB',
    };
  }
  if (table.zone === 'draft') {
    return {
      cloth: '#12202E',
      inner: 'rgba(75, 163, 227, 0.20)',
      stroke: '#4BA3E3',
      accent: '#BAE6FD',
      text: '#F0F9FF',
    };
  }
  if (table.isLoud) {
    return {
      cloth: '#1F182D',
      inner: 'rgba(157, 108, 232, 0.20)',
      stroke: '#9D6CE8',
      accent: '#DDD6FE',
      text: '#F5F3FF',
    };
  }
  if (table.zone === 'sheltered') {
    return {
      cloth: '#12221E',
      inner: 'rgba(52, 199, 141, 0.14)',
      stroke: '#34C78D',
      accent: '#A7F3D0',
      text: '#F1F5F9',
    };
  }
  return {
    cloth: '#181E29',
    inner: 'rgba(148, 163, 184, 0.10)',
    stroke: '#465266',
    accent: '#CBD5E1',
    text: '#F1F5F9',
  };
}

function chairTierColor(tier?: number): string {
  if (tier === 1) return '#E5A93C';
  if (tier === 2) return '#4BA3E3';
  return '#34C78D';
}

function shortGroupLabel(name: string): string {
  return name
    .replace(/\s*\(Part.*\)/i, '')
    .replace(/\s*Family$/i, '')
    .replace(/\s*Joint$/i, '')
    .replace(/\s*&\s*Siblings$/i, '')
    .replace(/\s*&\s*Brother$/i, '')
    .trim()
    .slice(0, 12);
}

function zoneTagList(t: VenueTable): string[] {
  const tags: string[] = [];
  if (t.isReserve) tags.push('Reserve Table');
  if (t.isWarm) tags.push('Warm');
  if (t.isDrafty) tags.push('Cold Draft');
  if (t.isLoud) tags.push('DJ Loud');
  if (!t.isWarm && !t.isDrafty && !t.isLoud) tags.push('Sheltered');
  if (t.wheelchairAccessible) tags.push('Wheelchair');
  if (t.nearWashroom) tags.push('Near WC');
  if (t.nearFood) tags.push('Near Buffet');
  if (t.locked) tags.push('VIP Locked');
  return tags;
}

export function FloorPlanSvg({
  venue,
  tables,
  groups,
  overlays,
  selectedTableId,
  onSelectTable,
  onToggleLock,
  onMoveGroupDrop,
  draggableLandmarks = false,
  onMoveLandmark,
  wheelchairPaintMode = false,
  conflicts = [],
  diffReport = null,
  highlightTargetTableId = null,
  highlightAlternativeTableId = null,
  highlightBlocked = false,
  showOccupancy = false,
}: FloorPlanSvgProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingLandmarkId, setDraggingLandmarkId] = useState<string | null>(null);
  const [dragOverTableId, setDragOverTableId] = useState<string | null>(null);
  const [hoveredTableId, setHoveredTableId] = useState<string | null>(null);

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const tableMap = useMemo(() => new Map(tables.map((t) => [t.id, t])), [tables]);

  const hoveredTable = hoveredTableId ? tableMap.get(hoveredTableId) ?? null : null;
  const hoveredGroups = useMemo(
    () =>
      hoveredTable
        ? hoveredTable.assignedGroupIds
            .map((id) => groupMap.get(id))
            .filter((g): g is GuestGroup => Boolean(g))
        : [],
    [hoveredTable, groupMap]
  );

  // Split-family ornate golden bridge connectors
  const splitBrackets = useMemo(() => {
    const byParent = new Map<string, VenueTable[]>();
    for (const t of tables) {
      for (const gid of t.assignedGroupIds) {
        const g = groupMap.get(gid);
        if (!g?.splitParentId) continue;
        const arr = byParent.get(g.splitParentId) ?? [];
        if (!arr.some((x) => x.id === t.id)) arr.push(t);
        byParent.set(g.splitParentId, arr);
      }
    }
    const pairs: Array<{ key: string; a: VenueTable; b: VenueTable; label: string }> = [];
    byParent.forEach((list, parentId) => {
      if (list.length >= 2) {
        const parts = list
          .flatMap((t) => t.assignedGroupIds)
          .map((id) => groupMap.get(id))
          .filter((g): g is GuestGroup => g?.splitParentId === parentId);
        const label = parts.length >= 2 ? `SPLIT · ${parts[0].headcount} + ${parts[1].headcount}` : 'SPLIT FAMILY';
        pairs.push({ key: parentId, a: list[0], b: list[1], label });
      }
    });
    return pairs;
  }, [tables, groupMap]);

  const affectedDiffSet = useMemo(
    () => (diffReport ? new Set(diffReport.affectedTableIds) : null),
    [diffReport]
  );

  const toNormalized = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const sx = ((clientX - rect.left) / rect.width) * SVG_W;
    const sy = ((clientY - rect.top) / rect.height) * SVG_H;
    const nx = Math.max(4, Math.min(96, ((sx - HALL_X) / HALL_W) * 100));
    const ny = Math.max(4, Math.min(96, ((sy - HALL_Y) / HALL_H) * 100));
    return { x: nx, y: ny };
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!draggingLandmarkId || !onMoveLandmark) return;
    const pt = toNormalized(e.clientX, e.clientY);
    if (pt) onMoveLandmark(draggingLandmarkId, pt.x, pt.y);
  };

  const handlePointerUp = () => {
    if (draggingLandmarkId) setDraggingLandmarkId(null);
  };

  const gateLm = venue.landmarks.find((l) => l.type === 'gate');
  const gateCx = gateLm ? toX(gateLm.x) : toX(50);
  const stageLm = venue.landmarks.find((l) => l.type === 'stage_dj');

  const tableR = 22.5;
  const chairR = 30.5;
  const ringR = 26.8;
  const ringCirc = 2 * Math.PI * ringR;

  // String-light festoon bulb coordinates along left/right inner courtyard edges
  const fairyBulbs = useMemo(() => {
    const bulbs: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const lx = HALL_X + 18 + Math.sin(t * Math.PI * 3) * 4;
      const rx = HALL_X + HALL_W - 18 - Math.sin(t * Math.PI * 3) * 4;
      const y = HALL_Y + 34 + t * (HALL_H - 68);
      bulbs.push({ x: lx, y }, { x: rx, y });
    }
    return bulbs;
  }, []);

  const renderArchitecturalLandmark = (lm: Landmark) => {
    const cx = toX(lm.x);
    const cy = toY(lm.y);
    const isDragging = draggingLandmarkId === lm.id;
    const dragProps = draggableLandmarks
      ? {
          className: 'cursor-grab active:cursor-grabbing',
          onPointerDown: (e: ReactPointerEvent<SVGGElement>) => {
            e.stopPropagation();
            (e.currentTarget as SVGGElement).setPointerCapture?.(e.pointerId);
            setDraggingLandmarkId(lm.id);
          },
        }
      : { className: 'pointer-events-none' };

    if (lm.type === 'stage_dj') {
      const stageW = 280;
      const stageH = 44;
      const sy = Math.max(HALL_Y - 10, cy - stageH / 2);
      return (
        <g key={lm.id} {...dragProps}>
          {/* Tiered royal stage steps */}
          <rect
            x={cx - stageW / 2 - 12}
            y={sy + stageH - 6}
            width={stageW + 24}
            height={11}
            rx={4}
            fill="#281C2E"
            stroke="#9D6CE8"
            strokeOpacity="0.35"
            strokeWidth="1"
          />
          {/* Main Mandap & Stage platform */}
          <rect
            x={cx - stageW / 2}
            y={sy}
            width={stageW}
            height={stageH}
            rx={7}
            fill="url(#stage-deck-grad)"
            stroke={isDragging ? '#DDD6FE' : '#9D6CE8'}
            strokeWidth={isDragging ? 2.2 : 1.5}
          />
          {/* Mandap floral gold corner pillars */}
          {[
            [cx - 64, sy + 6],
            [cx + 64, sy + 6],
            [cx - 64, sy + stageH - 6],
            [cx + 64, sy + stageH - 6],
          ].map(([px, py], idx) => (
            <circle key={idx} cx={px} cy={py} r={4.2} fill="#E5A93C" stroke="#2D1F0B" strokeWidth="1" />
          ))}
          {/* Bride & Groom Throne Sofa centerpiece */}
          <rect
            x={cx - 32}
            y={sy + 11}
            width={64}
            height={21}
            rx={6}
            fill="#3B1D2A"
            stroke="#E5A93C"
            strokeOpacity="0.8"
            strokeWidth="1.2"
          />
          <circle cx={cx - 12} cy={sy + 21.5} r={5.5} fill="#E5A93C" fillOpacity="0.28" stroke="#E5A93C" strokeWidth="0.9" />
          <circle cx={cx + 12} cy={sy + 21.5} r={5.5} fill="#F43F5E" fillOpacity="0.28" stroke="#FDA4AF" strokeWidth="0.9" />
          <text x={cx} y={sy + 39} textAnchor="middle" fill="#FDE68A" fontSize="8" fontWeight="700" letterSpacing="0.14em">
            MANDAP
          </text>

          {/* Dual DJ speaker stacks & console */}
          <g transform={`translate(${cx + stageW / 2 - 42}, ${sy + 11})`}>
            <rect width={30} height={22} rx={3} fill="#14111F" stroke="#9D6CE8" strokeWidth="1" />
            <circle cx={9} cy={11} r={4.5} fill="#251C3D" stroke="#9D6CE8" strokeWidth="0.9" />
            <circle cx={21} cy={11} r={4.5} fill="#251C3D" stroke="#9D6CE8" strokeWidth="0.9" />
          </g>
          <g transform={`translate(${cx - stageW / 2 + 12}, ${sy + 11})`}>
            <rect width={30} height={22} rx={3} fill="#14111F" stroke="#9D6CE8" strokeWidth="1" />
            <circle cx={9} cy={11} r={4.5} fill="#251C3D" stroke="#9D6CE8" strokeWidth="0.9" />
            <circle cx={21} cy={11} r={4.5} fill="#251C3D" stroke="#9D6CE8" strokeWidth="0.9" />
          </g>

          {/* Crisp label pill ABOVE Stage */}
          <rect
            x={cx - 98}
            y={sy - 30}
            width={196}
            height={22}
            rx={11}
            fill="#131720"
            fillOpacity="0.95"
            stroke="#9D6CE8"
            strokeOpacity="0.5"
            strokeWidth="1"
          />
          <text x={cx} y={sy - 15} textAnchor="middle" fill="#E9D5FF" fontSize="11" fontWeight="600" letterSpacing="0.02em">
            Mandap · Stage &amp; DJ Console
          </text>
        </g>
      );
    }

    if (lm.type === 'gate') {
      const doorHalf = 54;
      return (
        <g key={lm.id} {...dragProps}>
          {/* Welcome carpet mat inside entrance */}
          <rect
            x={cx - 38}
            y={HALL_Y + HALL_H - 18}
            width={76}
            height={16}
            rx={3}
            fill="#4A1D29"
            stroke="#E5A93C"
            strokeOpacity="0.45"
            strokeWidth="1"
          />
          {/* Doorway architectural opening cutting the bottom wall */}
          <rect x={cx - doorHalf} y={HALL_Y + HALL_H - 5} width={doorHalf * 2} height={12} fill="#0B0E14" />
          {/* Ornate brass entrance pillars */}
          <rect x={cx - doorHalf - 8} y={HALL_Y + HALL_H - 7} width={10} height={14} rx={2} fill="#2B2112" stroke="#E5A93C" strokeWidth="1.2" />
          <rect x={cx + doorHalf - 2} y={HALL_Y + HALL_H - 7} width={10} height={14} rx={2} fill="#2B2112" stroke="#E5A93C" strokeWidth="1.2" />
          {/* Double doors swinging inward */}
          <line x1={cx - doorHalf} y1={HALL_Y + HALL_H} x2={cx - doorHalf + 36} y2={HALL_Y + HALL_H - 28} stroke="#4BA3E3" strokeWidth="2.6" strokeLinecap="round" />
          <path
            d={`M ${cx - doorHalf + 36} ${HALL_Y + HALL_H - 28} A 45 45 0 0 1 ${cx - doorHalf + 45} ${HALL_Y + HALL_H}`}
            fill="none"
            stroke="#4BA3E3"
            strokeOpacity="0.55"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <line x1={cx + doorHalf} y1={HALL_Y + HALL_H} x2={cx + doorHalf - 36} y2={HALL_Y + HALL_H - 28} stroke="#4BA3E3" strokeWidth="2.6" strokeLinecap="round" />
          <path
            d={`M ${cx + doorHalf - 36} ${HALL_Y + HALL_H - 28} A 45 45 0 0 0 ${cx + doorHalf - 45} ${HALL_Y + HALL_H}`}
            fill="none"
            stroke="#4BA3E3"
            strokeOpacity="0.55"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          {/* Label pill BELOW bottom wall */}
          <rect
            x={cx - 90}
            y={HALL_Y + HALL_H + 16}
            width={180}
            height={24}
            rx={12}
            fill="#131720"
            fillOpacity="0.96"
            stroke={isDragging ? '#93C5FD' : '#4BA3E3'}
            strokeOpacity="0.65"
            strokeWidth="1.2"
          />
          <text x={cx} y={HALL_Y + HALL_H + 32} textAnchor="middle" fill="#BAE6FD" fontSize="11" fontWeight="600">
            Main Gate · Cold Draft Entry
          </text>
        </g>
      );
    }

    if (lm.type === 'washroom') {
      const wx = HALL_X - 46;
      const wy = Math.max(HALL_Y + 42, Math.min(HALL_Y + HALL_H - 200, cy - 88));
      return (
        <g key={lm.id} {...dragProps}>
          <rect
            x={wx}
            y={wy}
            width={44}
            height={176}
            rx={6}
            fill="#10211F"
            stroke="#34C78D"
            strokeOpacity="0.72"
            strokeWidth="1.4"
          />
          {/* Subtle architectural stall partitions */}
          {[44, 88, 132].map((off) => (
            <line
              key={off}
              x1={wx + 5}
              y1={wy + off}
              x2={wx + 24}
              y2={wy + off}
              stroke="#34C78D"
              strokeOpacity="0.28"
              strokeWidth="1"
            />
          ))}
          {/* Wheelchair ramp hatched strip inside left wall */}
          <rect
            x={HALL_X + 2}
            y={wy + 20}
            width={13}
            height={136}
            rx={3}
            fill="rgba(52, 199, 141, 0.14)"
            stroke="#34C78D"
            strokeOpacity="0.48"
            strokeWidth="1"
            strokeDasharray="4 3"
          />
          <text
            x={wx + 31}
            y={wy + 88}
            textAnchor="middle"
            fill="#A7F3D0"
            fontSize="10.5"
            fontWeight="600"
            letterSpacing="0.09em"
            transform={`rotate(-90 ${wx + 31} ${wy + 88})`}
          >
            WC &amp; RAMP
          </text>
        </g>
      );
    }

    if (lm.type === 'food') {
      const fx = HALL_X + HALL_W + 2;
      const fy = Math.max(HALL_Y + 42, Math.min(HALL_Y + HALL_H - 240, cy - 110));
      const stations = [
        { label: 'CHAAT', y: fy + 26 },
        { label: 'MAIN', y: fy + 82 },
        { label: 'TANDOOR', y: fy + 138 },
        { label: 'CHAI', y: fy + 190 },
      ];
      return (
        <g key={lm.id} {...dragProps}>
          <rect
            x={fx}
            y={fy}
            width={46}
            height={220}
            rx={6}
            fill="#241B14"
            stroke="#E5A93C"
            strokeOpacity="0.65"
            strokeWidth="1.4"
          />
          {/* Individual chafing dish circles along buffet bays */}
          {stations.map((st, idx) => (
            <g key={st.label}>
              {idx > 0 && (
                <line
                  x1={fx + 5}
                  y1={st.y - 24}
                  x2={fx + 41}
                  y2={st.y - 24}
                  stroke="#E5A93C"
                  strokeOpacity="0.22"
                  strokeWidth="1"
                />
              )}
              <circle cx={fx + 14} cy={st.y} r={6} fill="#36271A" stroke="#E5A93C" strokeOpacity="0.65" strokeWidth="1" />
              <circle cx={fx + 14} cy={st.y} r={2.2} fill="#E5A93C" fillOpacity="0.55" />
              <text
                x={fx + 33}
                y={st.y}
                textAnchor="middle"
                fill="#FDE68A"
                fontSize="8"
                fontWeight="700"
                letterSpacing="0.06em"
                transform={`rotate(90 ${fx + 33} ${st.y})`}
              >
                {st.label}
              </text>
            </g>
          ))}
        </g>
      );
    }

    // Brass Patio Pyramid Flame Heater (clean architectural top-down icon)
    return (
      <g key={lm.id} transform={`translate(${cx}, ${cy})`} {...dragProps}>
        <circle r={isDragging ? 20 : 17} fill="#1B150C" stroke={isDragging ? '#FDE68A' : '#E5A93C'} strokeWidth={isDragging ? 2.2 : 1.5} />
        <polygon points="0,-10 9,0 0,10 -9,0" fill="#2B1F0F" stroke="#E5A93C" strokeOpacity="0.65" strokeWidth="1" />
        <path
          d="M -4 3.5 C -4 0.5, -1.5 -2, 0 -5 C 1.5 -2, 4 0.5, 4 3.5 C 4 5.8, 2.2 7, 0 7 C -2.2 7, -4 5.8, -4 3.5 Z"
          fill="#E5A93C"
        />
        <rect
          x={-36}
          y={20}
          width={72}
          height={18}
          rx={9}
          fill="#131720"
          fillOpacity="0.94"
          stroke="#E5A93C"
          strokeOpacity="0.5"
          strokeWidth="1"
        />
        <text y={32.5} textAnchor="middle" fill="#FDE68A" fontSize="9.5" fontWeight="600">
          {lm.label.split('(')[0].trim()}
        </text>
      </g>
    );
  };

  return (
    <div className="flex h-full w-full min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-[#0B0E14] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
      {/* Architectural Courtyard Canvas */}
      <div className="relative min-h-0 flex-1 blueprint-grid">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          preserveAspectRatio="xMidYMid meet"
          className="h-full w-full select-none touch-none"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          <defs>
            <linearGradient id="stage-deck-grad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#2A1D3D" />
              <stop offset="100%" stopColor="#1A1526" />
            </linearGradient>
            <linearGradient id="carpet-grad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#5C1F30" stopOpacity="0.34" />
              <stop offset="50%" stopColor="#4A1A28" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#5C1F30" stopOpacity="0.34" />
            </linearGradient>
            <marker
              id="diff-arrow-head"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#E5A93C" />
            </marker>
            <marker
              id="wind-arrow"
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#4BA3E3" fillOpacity="0.7" />
            </marker>
          </defs>

          {/* Outer double architectural courtyard wall */}
          <rect
            x={HALL_X - 5}
            y={HALL_Y - 5}
            width={HALL_W + 10}
            height={HALL_H + 10}
            rx={10}
            fill="none"
            stroke="#1F2735"
            strokeWidth="1.4"
          />
          <rect
            x={HALL_X}
            y={HALL_Y}
            width={HALL_W}
            height={HALL_H}
            rx={7}
            fill="rgba(16, 20, 29, 0.72)"
            stroke="#313C4E"
            strokeWidth="2.2"
          />

          {/* Brass corner pillars & minimal diamond marigold motifs */}
          {[
            [HALL_X, HALL_Y],
            [HALL_X + HALL_W, HALL_Y],
            [HALL_X, HALL_Y + HALL_H],
            [HALL_X + HALL_W, HALL_Y + HALL_H],
          ].map(([px, py], i) => (
            <g key={`pillar-${i}`} transform={`translate(${px}, ${py})`}>
              <rect x={-7} y={-7} width={14} height={14} rx={3} fill="#1B1710" stroke="#E5A93C" strokeOpacity="0.55" strokeWidth="1.2" />
              <polygon points="0,-3.5 3.5,0 0,3.5 -3.5,0" fill="#E5A93C" fillOpacity="0.7" />
            </g>
          ))}

          {/* Subtle architectural blueprint ticks */}
          {[1, 2, 3, 4, 5, 6, 7].map((i) => {
            const tx = HALL_X + (HALL_W / 8) * i;
            return (
              <g key={`tk-${i}`} stroke="#2B3442" strokeOpacity="0.6" strokeWidth="1">
                <line x1={tx} y1={HALL_Y} x2={tx} y2={HALL_Y + 7} />
                <line x1={tx} y1={HALL_Y + HALL_H - 7} x2={tx} y2={HALL_Y + HALL_H} />
              </g>
            );
          })}

          {/* Courtyard ambient fairy lights along side edges */}
          {fairyBulbs.map((b, idx) => (
            <circle
              key={`bulb-${idx}`}
              cx={b.x}
              cy={b.y}
              r={1.7}
              fill="#FDE68A"
              fillOpacity={idx % 3 === 0 ? 0.45 : 0.24}
              className="pointer-events-none"
            />
          ))}

          {/* Sangeet Dance Floor zone directly in front of Mandap/Stage */}
          {stageLm && (
            <g className="pointer-events-none" opacity="0.72">
              <rect
                x={toX(stageLm.x) - 102}
                y={HALL_Y + 46}
                width={204}
                height={52}
                rx={6}
                fill="rgba(157, 108, 232, 0.05)"
                stroke="rgba(157, 108, 232, 0.22)"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              {/* Subtle parquet diamond floor */}
              {[-68, -34, 0, 34, 68].map((dx) => (
                <line
                  key={`df-${dx}`}
                  x1={toX(stageLm.x) + dx}
                  y1={HALL_Y + 48}
                  x2={toX(stageLm.x) + dx}
                  y2={HALL_Y + 96}
                  stroke="#9D6CE8"
                  strokeOpacity="0.1"
                  strokeWidth="0.9"
                />
              ))}
              <text
                x={toX(stageLm.x)}
                y={HALL_Y + 75}
                textAnchor="middle"
                fill="rgba(221, 214, 254, 0.28)"
                fontSize="9"
                fontWeight="700"
                letterSpacing="0.22em"
              >
                DANCE FLOOR
              </text>
            </g>
          )}

          {/* Royal Burgundy & Gold-Trimmed Central Aisle Carpet Runner */}
          <rect
            x={toX(50) - 21}
            y={HALL_Y + 98}
            width={42}
            height={HALL_H - 116}
            rx={3}
            fill="url(#carpet-grad)"
            stroke="#E5A93C"
            strokeOpacity="0.28"
            strokeWidth="1"
          />
          <line x1={toX(50) - 16} y1={HALL_Y + 102} x2={toX(50) - 16} y2={HALL_Y + HALL_H - 22} stroke="#E5A93C" strokeOpacity="0.16" strokeWidth="0.8" />
          <line x1={toX(50) + 16} y1={HALL_Y + 102} x2={toX(50) + 16} y2={HALL_Y + HALL_H - 22} stroke="#E5A93C" strokeOpacity="0.16" strokeWidth="0.8" />
          <text
            x={toX(50)}
            y={toY(51)}
            textAnchor="middle"
            fill="rgba(253, 230, 138, 0.42)"
            fontSize="10"
            fontWeight="600"
            letterSpacing="0.3em"
            transform={`rotate(-90 ${toX(50)} ${toY(51)})`}
          >
            ROYAL AISLE
          </text>

          {/* ── Thermal / Acoustic / Draft Architectural Contours ──────── */}
          {overlays.warmth &&
            venue.landmarks
              .filter((l) => l.type === 'heater')
              .map((lm) => (
                <g key={`warm-${lm.id}`} className="pointer-events-none">
                  {[1, 0.68, 0.36].map((scale, i) => (
                    <ellipse
                      key={scale}
                      cx={toX(lm.x)}
                      cy={toY(lm.y)}
                      rx={toRx(lm.radius) * scale}
                      ry={toRy(lm.radius) * scale}
                      fill="#E5A93C"
                      fillOpacity={i === 0 ? 0.065 : i === 1 ? 0.05 : 0.055}
                      stroke="#E5A93C"
                      strokeOpacity={i === 0 ? 0.4 : 0.16}
                      strokeWidth={i === 0 ? 1.2 : 0.8}
                      strokeDasharray={i === 0 ? '6 5' : undefined}
                    />
                  ))}
                </g>
              ))}

          {overlays.noise &&
            stageLm &&
            [0.45, 0.72, 1].map((scale, i) => (
              <ellipse
                key={`dj-arc-${i}`}
                cx={toX(stageLm.x)}
                cy={toY(stageLm.y)}
                rx={toRx(stageLm.radius) * scale}
                ry={toRy(stageLm.radius) * scale}
                fill="#9D6CE8"
                fillOpacity={i === 2 ? 0.055 : 0.02}
                stroke="#9D6CE8"
                strokeOpacity={i === 2 ? 0.36 : 0.18}
                strokeWidth="1.05"
                strokeDasharray="6 6"
                className="pointer-events-none"
              />
            ))}

          {overlays.draft && gateLm && (
            <g className="pointer-events-none">
              <ellipse
                cx={gateCx}
                cy={toY(gateLm.y)}
                rx={toRx(gateLm.radius)}
                ry={toRy(gateLm.radius)}
                fill="#4BA3E3"
                fillOpacity="0.08"
                stroke="#4BA3E3"
                strokeOpacity="0.42"
                strokeWidth="1.2"
                strokeDasharray="6 5"
              />
              {[
                { dx1: -26, dx2: -94, dy2: -102 },
                { dx1: 0, dx2: 0, dy2: -115 },
                { dx1: 26, dx2: 94, dy2: -102 },
              ].map((w, idx) => (
                <path
                  key={`wind-${idx}`}
                  d={`M ${gateCx + w.dx1} ${HALL_Y + HALL_H - 14} Q ${gateCx + w.dx2 * 0.4} ${HALL_Y + HALL_H - 64} ${gateCx + w.dx2} ${HALL_Y + HALL_H + w.dy2}`}
                  fill="none"
                  stroke="#4BA3E3"
                  strokeOpacity="0.55"
                  strokeWidth="1.4"
                  strokeDasharray="5 5"
                  markerEnd="url(#wind-arrow)"
                  className="animate-draft-flow"
                />
              ))}
            </g>
          )}

          {/* Ornate Golden Split-Family Bridge Connectors */}
          {splitBrackets.map((pair) => {
            const ax = toX(pair.a.x);
            const ay = toY(pair.a.y);
            const bx = toX(pair.b.x);
            const by = toY(pair.b.y);
            const dim =
              affectedDiffSet && !affectedDiffSet.has(pair.a.id) && !affectedDiffSet.has(pair.b.id);
            const mx = (ax + bx) / 2;
            const my = (ay + by) / 2;
            return (
              <g key={pair.key} opacity={dim ? 0.25 : 1} className="pointer-events-none">
                <line
                  x1={ax}
                  y1={ay}
                  x2={bx}
                  y2={by}
                  stroke="#E5A93C"
                  strokeWidth="10"
                  strokeOpacity="0.16"
                  strokeLinecap="round"
                />
                <line
                  x1={ax}
                  y1={ay}
                  x2={bx}
                  y2={by}
                  stroke="#E5A93C"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                />
                <rect
                  x={mx - 46}
                  y={my - 10}
                  width={92}
                  height={20}
                  rx={10}
                  fill="#19140B"
                  stroke="#E5A93C"
                  strokeWidth="1.2"
                />
                <text x={mx} y={my + 3.5} textAnchor="middle" fill="#FDE68A" fontSize="9.2" fontWeight="700">
                  {pair.label}
                </text>
              </g>
            );
          })}

          {/* ── Top-Down Royal Wedding Banquet Tables ─────────────────── */}
          {tables.map((t) => {
            const tx = toX(t.x);
            const ty = toY(t.y);
            const seatedList = t.assignedGroupIds
              .map((id) => groupMap.get(id))
              .filter((g): g is GuestGroup => Boolean(g));

            // Expand individual chair colors matching seated families
            const chairColors: string[] = [];
            seatedList.forEach((g) => {
              const col = chairTierColor(g.vipTier);
              for (let k = 0; k < g.headcount; k++) chairColors.push(col);
            });

            const seatsUsed = seatedList.reduce((s, g) => s + g.headcount, 0);
            const pct = Math.min(1, seatsUsed / Math.max(1, t.capacity));
            const dashOffset = ringCirc * (1 - pct);
            const theme = tableTheme(t);
            const isSelected = selectedTableId === t.id;
            const isDragOver = dragOverTableId === t.id;
            const isDiffDim = Boolean(affectedDiffSet && !affectedDiffSet.has(t.id));
            const isShiftTarget = highlightTargetTableId === t.id;
            const isShiftAlt = highlightAlternativeTableId === t.id;
            const hasConflict =
              overlays.drama && conflicts.some((c) => c.tableId === t.id || c.otherTableId === t.id);
            const hasNewRsvp = Boolean(
              diffReport &&
                diffReport.proposedPlan.assignments.some(
                  (a) => a.groupId === diffReport.addedGroupId && a.tableId === t.id
                )
            );
            const hasTier1 = seatedList.some((g) => g.vipTier === 1);
            const leadGroup = seatedList[0];

            return (
              <g
                key={t.id}
                transform={`translate(${tx}, ${ty})`}
                opacity={isDiffDim ? 0.25 : 1}
                className="cursor-pointer transition-opacity duration-200"
                onClick={() => onSelectTable(t.id)}
                onMouseEnter={() => setHoveredTableId(t.id)}
                onMouseLeave={() => setHoveredTableId((cur) => (cur === t.id ? null : cur))}
                onDragOver={(e) => {
                  if (!onMoveGroupDrop) return;
                  e.preventDefault();
                  setDragOverTableId(t.id);
                }}
                onDragLeave={() => {
                  if (dragOverTableId === t.id) setDragOverTableId(null);
                }}
                onDrop={(e) => {
                  if (!onMoveGroupDrop) return;
                  e.preventDefault();
                  setDragOverTableId(null);
                  const gid = e.dataTransfer.getData('text/shaadi-group-id');
                  if (gid) onMoveGroupDrop(gid, t.id);
                }}
              >
                {/* Soft table ground shadow */}
                <circle r={tableR + 2} cy="2.5" fill="rgba(0,0,0,0.4)" />

                {/* Selection / conflict / alternative ring */}
                {(isSelected || isDragOver || hasConflict || isShiftTarget || isShiftAlt || hasNewRsvp) && (
                  <circle
                    r={chairR + 6.5}
                    fill="none"
                    stroke={
                      hasConflict || (isShiftTarget && highlightBlocked)
                        ? '#F05252'
                        : isShiftAlt || hasNewRsvp
                          ? '#34C78D'
                          : '#E5A93C'
                    }
                    strokeWidth={isSelected || isDragOver ? 2.2 : 1.9}
                    strokeDasharray={isShiftTarget && highlightBlocked ? '5 4' : undefined}
                    className={hasConflict || isShiftAlt || hasNewRsvp ? 'animate-pulse' : undefined}
                  />
                )}

                {/* 10 Real Curved Top-Down Dining Chairs rotated tangentially around table */}
                {CHAIR_INDICES.map((ci) => {
                  const deg = (ci / 10) * 360 - 90;
                  const occupiedColor = showOccupancy ? chairColors[ci] : undefined;
                  return (
                    <g key={ci} transform={`rotate(${deg}) translate(${chairR}, 0)`}>
                      {/* Chair cushion + curved backrest */}
                      <rect
                        x={-2.5}
                        y={-4.6}
                        width={5.2}
                        height={9.2}
                        rx={2.2}
                        fill={occupiedColor ? occupiedColor : '#1C2432'}
                        fillOpacity={occupiedColor ? 0.92 : 0.9}
                        stroke={occupiedColor ? '#0B0E14' : '#3A465C'}
                        strokeWidth={occupiedColor ? 0.6 : 0.85}
                      />
                    </g>
                  );
                })}

                {/* Outer seat-fill progress ring */}
                {showOccupancy && seatsUsed > 0 && (
                  <circle
                    r={ringR}
                    fill="none"
                    stroke={t.isReserve ? '#34C78D' : seatsUsed > t.capacity ? '#F05252' : theme.stroke}
                    strokeWidth="2"
                    strokeDasharray={ringCirc}
                    strokeDashoffset={dashOffset}
                    strokeLinecap="round"
                    transform="rotate(-90)"
                  />
                )}

                {/* Tablecloth drape base */}
                <circle
                  r={tableR}
                  fill={hasConflict ? '#361519' : theme.cloth}
                  stroke={isSelected ? '#F8FAFC' : theme.stroke}
                  strokeWidth={isSelected ? 2 : hasTier1 ? 1.8 : 1.3}
                  strokeDasharray={t.isReserve ? '4 3' : undefined}
                />

                {/* Inner linen fold ring + subtle centerpiece floral hint */}
                <circle
                  r={tableR - 4.5}
                  fill={theme.inner}
                  stroke={theme.stroke}
                  strokeOpacity="0.28"
                  strokeWidth="0.8"
                />
                {!showOccupancy && (
                  <g opacity="0.55">
                    <circle r={4} fill="none" stroke={theme.accent} strokeOpacity="0.4" strokeWidth="0.7" />
                    <circle r={1.6} cy={-13} fill={theme.accent} fillOpacity="0.35" />
                  </g>
                )}

                {/* Table number */}
                <text
                  y={showOccupancy && seatsUsed > 0 ? -0.5 : 5}
                  textAnchor="middle"
                  fill={theme.text}
                  fontSize="13.5"
                  fontWeight="700"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {t.number}
                </text>

                {/* Occupancy readout */}
                {showOccupancy && seatsUsed > 0 && (
                  <text
                    y={11.5}
                    textAnchor="middle"
                    fill={seatsUsed >= t.capacity ? theme.accent : '#94A3B8'}
                    fontSize="8.8"
                    fontWeight="600"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {seatsUsed}/{t.capacity}
                  </text>
                )}

                {/* Tiny VIP crown dot or family chip below VIP/selected tables */}
                {showOccupancy && leadGroup && (hasTier1 || isSelected || t.isReserve) && (
                  <g transform={`translate(0, ${chairR + 11})`} className="pointer-events-none">
                    <rect
                      x={-34}
                      y={-7.5}
                      width={68}
                      height={14}
                      rx={7}
                      fill="#11151E"
                      fillOpacity="0.92"
                      stroke={t.isReserve ? '#34C78D' : theme.stroke}
                      strokeOpacity="0.55"
                      strokeWidth="0.8"
                    />
                    <text
                      y="2.5"
                      textAnchor="middle"
                      fill={t.isReserve ? '#6EE7B7' : '#E2E8F0'}
                      fontSize="8"
                      fontWeight="600"
                    >
                      {shortGroupLabel(leadGroup.name)}
                    </text>
                  </g>
                )}

                {/* Wheelchair pill tucked cleanly at top-right */}
                {t.wheelchairAccessible && (
                  <g transform="translate(19.5, -19.5)">
                    <circle r="8.2" fill="#0B0E14" stroke="#4BA3E3" strokeWidth="1.2" />
                    <text y="3.3" textAnchor="middle" fill="#7DD3FC" fontSize="9.5" fontWeight="700">
                      ♿
                    </text>
                  </g>
                )}

                {/* Clickable Lock VIP pin tucked cleanly at top-left */}
                {(t.locked || onToggleLock) && (
                  <g
                    transform="translate(-19.5, -19.5)"
                    onClick={(e) => {
                      if (!onToggleLock) return;
                      e.stopPropagation();
                      onToggleLock(t.id);
                    }}
                    opacity={t.locked ? 1 : wheelchairPaintMode ? 0 : 0.3}
                    className={onToggleLock ? 'hover:opacity-100' : undefined}
                  >
                    <circle
                      r="7.8"
                      fill={t.locked ? '#30230D' : '#13171F'}
                      stroke={t.locked ? '#E5A93C' : '#475569'}
                      strokeWidth="1.2"
                    />
                    <text
                      y="3.1"
                      textAnchor="middle"
                      fill={t.locked ? '#FDE68A' : '#94A3B8'}
                      fontSize="8.8"
                      fontWeight="700"
                    >
                      {t.locked ? 'L' : '·'}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* RSVP Diff directional move arrows */}
          {diffReport &&
            diffReport.moved.map((m) => {
              const fromT = tableMap.get(m.fromTableId);
              const toT = tableMap.get(m.toTableId);
              if (!fromT || !toT) return null;
              const fx = toX(fromT.x);
              const fy = toY(fromT.y);
              const tx = toX(toT.x);
              const ty = toY(toT.y);
              const mx = (fx + tx) / 2;
              const my = (fy + ty) / 2 - 28;
              return (
                <g key={`diff-${m.groupId}`} className="pointer-events-none">
                  <path
                    d={`M ${fx} ${fy} Q ${mx} ${my} ${tx} ${ty}`}
                    fill="none"
                    stroke="#E5A93C"
                    strokeWidth="2.5"
                    strokeDasharray="7 5"
                    markerEnd="url(#diff-arrow-head)"
                  />
                  <rect
                    x={Math.max(82, Math.min(736, mx - 96))}
                    y={Math.max(76, my - 16)}
                    width={192}
                    height={22}
                    rx={11}
                    fill="#131720"
                    stroke="#E5A93C"
                    strokeWidth="1.2"
                  />
                  <text
                    x={Math.max(178, Math.min(832, mx))}
                    y={Math.max(91, my - 1)}
                    textAnchor="middle"
                    fill="#FDE68A"
                    fontSize="10.2"
                    fontWeight="600"
                  >
                    {`${m.groupName.slice(0, 16)} (${m.headcount}): T${m.fromTableNumber} → T${m.toTableNumber}`}
                  </text>
                </g>
              );
            })}

          {/* Drama Radar pulsing crimson conflict lines */}
          {overlays.drama &&
            conflicts
              .filter((c) => c.type === 'rivalry_same_table' || c.type === 'rivalry_adjacent')
              .map((c) => {
                const t1 = tableMap.get(c.tableId);
                const t2 = c.otherTableId ? tableMap.get(c.otherTableId) : t1;
                if (!t1 || !t2) return null;
                return (
                  <g key={c.id} className="pointer-events-none">
                    {t1.id === t2.id ? (
                      <circle
                        cx={toX(t1.x)}
                        cy={toY(t1.y)}
                        r={chairR + 10}
                        fill="none"
                        stroke="#F05252"
                        strokeWidth="2.8"
                        strokeDasharray="6 5"
                        className="animate-radarPulse"
                      />
                    ) : (
                      <line
                        x1={toX(t1.x)}
                        y1={toY(t1.y)}
                        x2={toX(t2.x)}
                        y2={toY(t2.y)}
                        stroke="#F05252"
                        strokeWidth="2.8"
                        strokeDasharray="7 5"
                        className="animate-radarPulse"
                      />
                    )}
                  </g>
                );
              })}

          {/* Architectural Landmarks */}
          {venue.landmarks.map(renderArchitecturalLandmark)}
        </svg>

        {/* Rich Glassmorphic Hover Card */}
        {hoveredTable && (
          <div className="pointer-events-none absolute left-3 top-3 z-20 min-w-[210px] rounded-xl border border-line bg-[#111620]/95 p-2.5 text-[11px] shadow-2xl backdrop-blur-md">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-50 tabular-nums">
                {hoveredTable.label}
              </span>
              <span className="rounded bg-[#1E2636] px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-slate-300">
                {hoveredGroups.reduce((s, g) => s + g.headcount, 0)}/{hoveredTable.capacity} seats
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {zoneTagList(hoveredTable).map((tag) => (
                <span
                  key={tag}
                  className="rounded bg-[#1B2230] px-1.5 py-0.5 text-[9.5px] font-medium text-[#E5A93C]"
                >
                  {tag}
                </span>
              ))}
            </div>
            {hoveredGroups.length > 0 && (
              <div className="mt-2 space-y-0.5 border-t border-line pt-1.5">
                {hoveredGroups.map((g) => (
                  <div key={g.id} className="flex items-center justify-between gap-2 text-[10.5px] text-slate-200">
                    <span className="flex items-center gap-1.5 truncate">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: chairTierColor(g.vipTier) }}
                      />
                      <span className="truncate">{g.name}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-slate-400">{g.headcount}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Slim 38px Footer Legend BELOW Canvas */}
      <div className="flex h-[38px] shrink-0 items-center justify-between gap-3 border-t border-line bg-[#11151E] px-3.5 text-[11px] text-slate-400">
        <div className="flex items-center gap-3 overflow-x-auto whitespace-nowrap">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#E5A93C]" /> Warm / T1
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#34C78D]" /> Sheltered / T3
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#4BA3E3]" /> Draft / T2
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#9D6CE8]" /> DJ Loud
          </span>
          <span className="h-3 w-px bg-[#252E3D]" />
          <span className="text-[#7DD3FC]">♿ Accessible</span>
          <span className="text-[#E5A93C]">L Locked</span>
        </div>
        {draggableLandmarks && (
          <span className="hidden shrink-0 text-[11px] text-slate-400 lg:inline">
            Drag stage, gate, buffet, WC, or heaters live
          </span>
        )}
      </div>
    </div>
  );
}
