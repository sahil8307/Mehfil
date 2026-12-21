import { useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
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

// Crisp neo-brutalist stationery coordinate space
const SVG_W = 1000;
const SVG_H = 700;
const HALL_X = 76;
const HALL_Y = 66;
const HALL_W = 848;
const HALL_H = 566;

const toX = (nx: number) => HALL_X + (nx / 100) * HALL_W;
const toY = (ny: number) => HALL_Y + (ny / 100) * HALL_H;
const toRx = (nr: number) => (nr / 100) * HALL_W;
const toRy = (nr: number) => (nr / 100) * HALL_H;

const CHAIR_ANGLES = Array.from({ length: 10 }, (_, i) => (i / 10) * Math.PI * 2 - Math.PI / 2);

const INK = '#1C1917';

function pastelTableFill(table: VenueTable): string {
  if (table.isReserve) return '#B7E4CE'; // Mint
  if (table.zone === 'warm') return '#F5CD6B'; // Honey Marigold
  if (table.zone === 'draft') return '#BDD8EC'; // Soft Sky
  if (table.isLoud) return '#CEB5DF'; // Soft Lavender
  if (table.zone === 'sheltered') return '#C4DFB2'; // Soft Sage
  return '#ECEAE2'; // Warm Ivory Stone
}

const SEAT_PASTELS = ['#FCEFC2', '#FAD7C4', '#D6ECD0', '#D9EBFA', '#E7D6F2'];

function seatColorForGroup(group: GuestGroup, idx: number): string {
  if (group.vipTier === 1) return '#FCE8A6';
  if (group.vipTier === 2) return '#FAD6C3';
  return SEAT_PASTELS[(idx + group.name.length) % SEAT_PASTELS.length];
}

function shortSeatTag(name: string): string {
  return name
    .replace(/\s*\(Part.*\)/i, '')
    .replace(/\s*Family$/i, '')
    .trim()
    .slice(0, 14);
}

function initialChar(name: string): string {
  const clean = name.replace(/^(Groom's|Bride's)\s+/i, '').trim();
  return (clean[0] || name[0] || 'G').toUpperCase();
}

function zoneTagList(t: VenueTable): string[] {
  const tags: string[] = [];
  if (t.isReserve) tags.push('Reserve');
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

  // Smooth zoom & pan so users can admire all 40 tables OR zoom into individual chair nameplates
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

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

  // Split-family golden bridge connectors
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
        const label =
          parts.length >= 2 ? `Split · ${parts[0].headcount}+${parts[1].headcount}` : 'Split Family';
        pairs.push({ key: parentId, a: list[0], b: list[1], label });
      }
    });
    return pairs;
  }, [tables, groupMap]);

  const affectedDiffSet = useMemo(
    () => (diffReport ? new Set(diffReport.affectedTableIds) : null),
    [diffReport]
  );

  const viewW = SVG_W / zoom;
  const viewH = SVG_H / zoom;
  const viewX = Math.max(-80, Math.min(SVG_W - viewW + 80, (SVG_W - viewW) / 2 + pan.x));
  const viewY = Math.max(-80, Math.min(SVG_H - viewH + 80, (SVG_H - viewH) / 2 + pan.y));

  const toNormalized = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const sx = viewX + ((clientX - rect.left) / rect.width) * viewW;
    const sy = viewY + ((clientY - rect.top) / rect.height) * viewH;
    return {
      x: Math.max(4, Math.min(96, ((sx - HALL_X) / HALL_W) * 100)),
      y: Math.max(4, Math.min(96, ((sy - HALL_Y) / HALL_H) * 100)),
    };
  };

  const handlePointerDownCanvas = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (draggingLandmarkId || zoom <= 1) return;
    panDragRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (draggingLandmarkId && onMoveLandmark) {
      const pt = toNormalized(e.clientX, e.clientY);
      if (pt) onMoveLandmark(draggingLandmarkId, pt.x, pt.y);
      return;
    }
    if (panDragRef.current && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      const dx = ((e.clientX - panDragRef.current.startX) / rect.width) * viewW;
      const dy = ((e.clientY - panDragRef.current.startY) / rect.height) * viewH;
      setPan({ x: panDragRef.current.origX - dx, y: panDragRef.current.origY - dy });
    }
  };

  const handlePointerUp = () => {
    setDraggingLandmarkId(null);
    panDragRef.current = null;
  };

  const handleWheel = (e: ReactWheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    setZoom((z) => Math.max(1, Math.min(2.6, z + (e.deltaY < 0 ? 0.18 : -0.18))));
  };

  const resetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const focusTable = (t: VenueTable) => {
    const targetZ = 1.95;
    const tx = toX(t.x);
    const ty = toY(t.y);
    setZoom(targetZ);
    setPan({ x: tx - SVG_W / 2, y: ty - SVG_H / 2 });
  };

  const gateLm = venue.landmarks.find((l) => l.type === 'gate');
  const gateCx = gateLm ? toX(gateLm.x) : toX(50);
  const stageLm = venue.landmarks.find((l) => l.type === 'stage_dj');

  const tableR = 23.5;
  const chairOrbitR = 32;
  const chairR = 6.2;

  const addedRsvpGroup = diffReport
    ? diffReport.proposedPlan.resolvedGroups?.find((g) => g.id === diffReport.addedGroupId)
    : null;
  const addedRsvpAssign = diffReport
    ? diffReport.proposedPlan.assignments.find((a) => a.groupId === diffReport.addedGroupId)
    : null;
  const addedRsvpTable = addedRsvpAssign
    ? diffReport?.proposedPlan.tables.find((t) => t.id === addedRsvpAssign.tableId)
    : null;

  const renderLandmark = (lm: Landmark) => {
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
      const stageW = 210;
      const stageH = 44;
      const sy = Math.max(HALL_Y - 12, cy - stageH / 2);
      return (
        <g key={lm.id} {...dragProps}>
          {/* Neo-brutalist hard shadow */}
          <rect x={cx - stageW / 2 + 3.5} y={sy + 3.5} width={stageW} height={stageH} rx={6} fill={INK} />
          {/* Soft Peach Head Table / Mandap body */}
          <rect
            x={cx - stageW / 2}
            y={sy}
            width={stageW}
            height={stageH}
            rx={6}
            fill="#F9B08E"
            stroke={INK}
            strokeWidth={isDragging ? 2.4 : 1.8}
          />
          <text x={cx} y={sy + 20} textAnchor="middle" fill={INK} fontSize="11.5" fontWeight="700">
            Head Table · Mandap
          </text>
          <text x={cx} y={sy + 34} textAnchor="middle" fill="#44403C" fontSize="9.5" fontWeight="600">
            2/2 · Stage &amp; DJ
          </text>

          {/* Two circular pastel seats perched on top edge with rotated white nameplates (just like reference!) */}
          {[
            { dx: -44, initial: 'B', label: 'Bride', bg: '#FCE8A6', rot: -24 },
            { dx: 44, initial: 'G', label: 'Groom', bg: '#FAD8C5', rot: 24 },
          ].map((seat) => (
            <g key={seat.label} transform={`translate(${cx + seat.dx}, ${sy - 7})`}>
              <circle r="10.5" fill={seat.bg} stroke={INK} strokeWidth="1.5" />
              <text y="3.8" textAnchor="middle" fill={INK} fontSize="9.5" fontWeight="700">
                {seat.initial}
              </text>
              <g transform={`translate(${seat.dx < 0 ? -4 : 4}, -18) rotate(${seat.rot})`}>
                <rect x="-24" y="-8" width="48" height="15" rx="3" fill="#FFFFFF" stroke={INK} strokeWidth="1.2" />
                <text y="2.8" textAnchor="middle" fill={INK} fontSize="8.5" fontWeight="600">
                  {seat.label}
                </text>
              </g>
            </g>
          ))}
        </g>
      );
    }

    if (lm.type === 'gate') {
      const doorHalf = 52;
      return (
        <g key={lm.id} {...dragProps}>
          <rect x={cx - doorHalf} y={HALL_Y + HALL_H - 5} width={doorHalf * 2} height={11} fill="#FBF7F1" />
          <line x1={cx - doorHalf} y1={HALL_Y + HALL_H} x2={cx - doorHalf + 34} y2={HALL_Y + HALL_H - 26} stroke="#3B82C4" strokeWidth="2.4" />
          <path
            d={`M ${cx - doorHalf + 34} ${HALL_Y + HALL_H - 26} A 42 42 0 0 1 ${cx - doorHalf + 42} ${HALL_Y + HALL_H}`}
            fill="none"
            stroke="#3B82C4"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <line x1={cx + doorHalf} y1={HALL_Y + HALL_H} x2={cx + doorHalf - 34} y2={HALL_Y + HALL_H - 26} stroke="#3B82C4" strokeWidth="2.4" />
          <path
            d={`M ${cx + doorHalf - 34} ${HALL_Y + HALL_H - 26} A 42 42 0 0 0 ${cx + doorHalf - 42} ${HALL_Y + HALL_H}`}
            fill="none"
            stroke="#3B82C4"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          {/* Pill below bottom wall with hard drop shadow */}
          <rect x={cx - 86 + 2.5} y={HALL_Y + HALL_H + 15 + 2.5} width={172} height={22} rx={6} fill={INK} />
          <rect x={cx - 86} y={HALL_Y + HALL_H + 15} width={172} height={22} rx={6} fill="#D6EAF8" stroke={INK} strokeWidth="1.4" />
          <text x={cx} y={HALL_Y + HALL_H + 30} textAnchor="middle" fill={INK} fontSize="10.5" fontWeight="700">
            Main Gate · Cold Draft
          </text>
        </g>
      );
    }

    if (lm.type === 'washroom') {
      const wx = HALL_X - 46;
      const wy = Math.max(HALL_Y + 42, Math.min(HALL_Y + HALL_H - 200, cy - 82));
      return (
        <g key={lm.id} {...dragProps}>
          <rect x={wx + 2.5} y={wy + 2.5} width={40} height={164} rx={5} fill={INK} />
          <rect x={wx} y={wy} width={40} height={164} rx={5} fill="#C5E8D5" stroke={INK} strokeWidth="1.5" />
          <text
            x={wx + 24}
            y={wy + 82}
            textAnchor="middle"
            fill={INK}
            fontSize="10.5"
            fontWeight="700"
            letterSpacing="0.06em"
            transform={`rotate(-90 ${wx + 24} ${wy + 82})`}
          >
            WC &amp; RAMP
          </text>
        </g>
      );
    }

    if (lm.type === 'food') {
      const fx = HALL_X + HALL_W + 6;
      const fy = Math.max(HALL_Y + 42, Math.min(HALL_Y + HALL_H - 230, cy - 102));
      return (
        <g key={lm.id} {...dragProps}>
          <rect x={fx + 2.5} y={fy + 2.5} width={42} height={204} rx={5} fill={INK} />
          <rect x={fx} y={fy} width={42} height={204} rx={5} fill="#FCDAC4" stroke={INK} strokeWidth="1.5" />
          <text
            x={fx + 25}
            y={fy + 102}
            textAnchor="middle"
            fill={INK}
            fontSize="10.5"
            fontWeight="700"
            letterSpacing="0.06em"
            transform={`rotate(90 ${fx + 25} ${fy + 102})`}
          >
            CHAAT &amp; BUFFET
          </text>
        </g>
      );
    }

    // Heater neo-brutalist badge
    return (
      <g key={lm.id} transform={`translate(${cx}, ${cy})`} {...dragProps}>
        <circle cx={2.2} cy={2.2} r={14} fill={INK} />
        <circle r={14} fill="#F5CD6B" stroke={INK} strokeWidth="1.6" />
        <path
          d="M -4 4 C -4 0.5, -1.5 -2, 0 -5.5 C 1.5 -2, 4 0.5, 4 4 C 4 6.2, 2.2 7.5, 0 7.5 C -2.2 7.5, -4 6.2, -4 4 Z"
          fill="#D97706"
          stroke={INK}
          strokeWidth="0.9"
        />
        <rect x={-32} y={17} width={64} height={16} rx={4} fill="#FFFFFF" stroke={INK} strokeWidth="1.1" />
        <text y={28.5} textAnchor="middle" fill={INK} fontSize="8.8" fontWeight="700">
          {lm.label.split('(')[0].trim()}
        </text>
      </g>
    );
  };

  return (
    <div className="studio-panel flex h-full w-full min-h-0 flex-col overflow-hidden rounded-xl">
      {/* Drafting Paper Canvas */}
      <div className="relative min-h-0 flex-1 blueprint-grid">
        {/* Top-right Zoom & Focus Controls */}
        <div className="absolute right-3 top-3 z-20 flex items-center gap-1 rounded-lg border-[1.5px] border-[#1C1917] bg-[#FFFDF9] p-1 shadow-[2px_2px_0px_#1C1917]">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, +(z - 0.25).toFixed(2)))}
            className="rounded p-1 text-[#1C1917] hover:bg-[#F3ECE2]"
            title="Zoom out"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[38px] text-center text-[10.5px] font-bold tabular-nums text-[#1C1917]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.6, +(z + 0.25).toFixed(2)))}
            className="rounded p-1 text-[#1C1917] hover:bg-[#F3ECE2]"
            title="Zoom in to see guest nameplates"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={resetZoom}
            className="ml-0.5 rounded border-l border-[#E5DDD2] px-1.5 py-1 text-[10px] font-semibold text-[#57534E] hover:bg-[#F3ECE2] hover:text-[#1C1917]"
            title="Fit entire hall"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
        </div>

        {/* Floating Dashed Peach Assignment Card (matching screenshot's Smith Family card!) */}
        {addedRsvpGroup && addedRsvpTable && (
          <div className="pointer-events-none absolute left-4 top-4 z-20 flex items-center gap-2.5 rounded-xl border-[1.5px] border-dashed border-[#1C1917] bg-[#FCE6DC] px-3.5 py-2 shadow-[3px_3px_0px_#1C1917]">
            <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#1C1917] bg-[#BDD8EC] text-[12px] font-bold text-[#1C1917]">
              {addedRsvpGroup.needsWheelchair ? '♿' : initialChar(addedRsvpGroup.name)}
            </span>
            <div className="leading-tight">
              <div className="text-[12px] font-bold text-[#1C1917]">
                {addedRsvpGroup.name} ({addedRsvpGroup.headcount})
              </div>
              <div className="text-[10.5px] font-semibold text-[#9A3412]">
                Assigning to Table {addedRsvpTable.number}
                {addedRsvpTable.isReserve ? ' (Reserve)' : ' · Accessible Zone'}
              </div>
            </div>
          </div>
        )}

        <svg
          ref={svgRef}
          viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
          preserveAspectRatio="xMidYMid meet"
          className={`h-full w-full select-none touch-none ${
            zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''
          }`}
          onPointerDown={handlePointerDownCanvas}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onWheel={handleWheel}
        >
          <defs>
            <marker
              id="diff-arrow-head"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill={INK} />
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
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#2563EB" fillOpacity="0.7" />
            </marker>
          </defs>

          {/* Clean architectural hall boundary */}
          <rect
            x={HALL_X}
            y={HALL_Y}
            width={HALL_W}
            height={HALL_H}
            rx={10}
            fill="rgba(255, 253, 249, 0.45)"
            stroke="#3F3933"
            strokeWidth="1.8"
          />

          {/* Soft pastel Zone Overlays (gentle watercolor paper feel) */}
          {overlays.warmth &&
            venue.landmarks
              .filter((l) => l.type === 'heater')
              .map((lm) => (
                <ellipse
                  key={`warm-${lm.id}`}
                  cx={toX(lm.x)}
                  cy={toY(lm.y)}
                  rx={toRx(lm.radius)}
                  ry={toRy(lm.radius)}
                  fill="#F5CD6B"
                  fillOpacity="0.16"
                  stroke="#B45309"
                  strokeOpacity="0.38"
                  strokeWidth="1.3"
                  strokeDasharray="6 5"
                  className="pointer-events-none"
                />
              ))}

          {overlays.noise &&
            stageLm &&
            [0.6, 1].map((scale, i) => (
              <ellipse
                key={`dj-arc-${i}`}
                cx={toX(stageLm.x)}
                cy={toY(stageLm.y)}
                rx={toRx(stageLm.radius) * scale}
                ry={toRy(stageLm.radius) * scale}
                fill="#CEB5DF"
                fillOpacity={i === 1 ? 0.14 : 0.08}
                stroke="#7E22CE"
                strokeOpacity={i === 1 ? 0.34 : 0.18}
                strokeWidth="1.15"
                strokeDasharray="6 5"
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
                fill="#BDD8EC"
                fillOpacity="0.22"
                stroke="#2563EB"
                strokeOpacity="0.4"
                strokeWidth="1.25"
                strokeDasharray="6 5"
              />
              {[
                { dx1: -26, dx2: -90, dy2: -98 },
                { dx1: 0, dx2: 0, dy2: -108 },
                { dx1: 26, dx2: 90, dy2: -98 },
              ].map((w, idx) => (
                <path
                  key={`wind-${idx}`}
                  d={`M ${gateCx + w.dx1} ${HALL_Y + HALL_H - 12} Q ${gateCx + w.dx2 * 0.4} ${HALL_Y + HALL_H - 60} ${gateCx + w.dx2} ${HALL_Y + HALL_H + w.dy2}`}
                  fill="none"
                  stroke="#2563EB"
                  strokeOpacity="0.55"
                  strokeWidth="1.5"
                  strokeDasharray="5 5"
                  markerEnd="url(#wind-arrow)"
                  className="animate-draft-flow"
                />
              ))}
            </g>
          )}

          {/* Crisp White Dance Floor Block (matching screenshot!) */}
          {stageLm && (
            <g className="pointer-events-none">
              <rect x={toX(50) - 52 + 2.5} y={HALL_Y + 46 + 2.5} width={104} height={44} rx={3} fill="rgba(28,25,23,0.12)" />
              <rect
                x={toX(50) - 52}
                y={HALL_Y + 46}
                width={104}
                height={44}
                rx={3}
                fill="#FFFFFF"
                stroke={INK}
                strokeWidth="1.4"
              />
              <text x={toX(50)} y={HALL_Y + 72} textAnchor="middle" fill={INK} fontSize="10" fontWeight="600">
                Dance Floor ✦
              </text>
            </g>
          )}

          {/* Split-family tactile paper connector */}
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
                <line x1={ax} y1={ay} x2={bx} y2={by} stroke="#B45309" strokeWidth="2.6" strokeDasharray="6 4" />
                <rect x={mx - 39 + 1.8} y={my - 9 + 1.8} width={78} height={18} rx={4} fill={INK} />
                <rect x={mx - 39} y={my - 9} width={78} height={18} rx={4} fill="#FDE6A8" stroke={INK} strokeWidth="1.2" />
                <text x={mx} y={my + 3.2} textAnchor="middle" fill={INK} fontSize="8.5" fontWeight="700">
                  {pair.label}
                </text>
              </g>
            );
          })}

          {/* 40 Neo-Brutalist Pastel Round Tables + Dashed Empty / Initial Occupied Chairs */}
          {tables.map((t) => {
            const tx = toX(t.x);
            const ty = toY(t.y);
            const seatedList = t.assignedGroupIds
              .map((id) => groupMap.get(id))
              .filter((g): g is GuestGroup => Boolean(g));

            const seats: Array<{ initial: string; color: string; groupName: string; isFirstOfGroup: boolean }> = [];
            seatedList.forEach((g, gi) => {
              const color = seatColorForGroup(g, gi);
              const init = initialChar(g.name);
              for (let k = 0; k < g.headcount; k++) {
                seats.push({ initial: init, color, groupName: g.name, isFirstOfGroup: k === 0 });
              }
            });

            const seatsUsed = seats.length;
            const fill = pastelTableFill(t);
            const isSelected = selectedTableId === t.id;
            const isHovered = hoveredTableId === t.id;
            const isDragOver = dragOverTableId === t.id;
            const isDiffDim = Boolean(affectedDiffSet && !affectedDiffSet.has(t.id));
            const isShiftTarget = highlightTargetTableId === t.id;
            const isShiftAlt = highlightAlternativeTableId === t.id;
            const hasConflict =
              overlays.drama && conflicts.some((c) => c.tableId === t.id || c.otherTableId === t.id);
            const showSeatTags = zoom >= 1.45 || isSelected || isHovered;

            return (
              <g
                key={t.id}
                transform={`translate(${tx}, ${ty})`}
                opacity={isDiffDim ? 0.25 : 1}
                className="cursor-pointer transition-opacity duration-200"
                onClick={() => onSelectTable(t.id)}
                onDoubleClick={() => focusTable(t)}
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
                {/* Highlight halo for selection / conflict / shift alternative */}
                {(isSelected || isDragOver || hasConflict || isShiftTarget || isShiftAlt) && (
                  <circle
                    r={chairOrbitR + chairR + 5}
                    fill="none"
                    stroke={
                      hasConflict || (isShiftTarget && highlightBlocked)
                        ? '#DC2626'
                        : isShiftAlt
                          ? '#15803D'
                          : INK
                    }
                    strokeWidth="2.4"
                    strokeDasharray={isSelected || isDragOver ? undefined : '5 4'}
                    className={hasConflict || isShiftAlt ? 'animate-radarPulse' : undefined}
                  />
                )}

                {/* 10 Orbiting Circular Chairs (dashed empty OR solid pastel initial!) */}
                {CHAIR_ANGLES.map((ang, ci) => {
                  const sx = Math.cos(ang) * chairOrbitR;
                  const sy = Math.sin(ang) * chairOrbitR;
                  const seat = showOccupancy ? seats[ci] : undefined;
                  return (
                    <g key={ci} transform={`translate(${sx}, ${sy})`}>
                      {seat ? (
                        <>
                          <circle r={chairR} fill={seat.color} stroke={INK} strokeWidth="1.25" />
                          <text
                            y="2.7"
                            textAnchor="middle"
                            fill={INK}
                            fontSize="7"
                            fontWeight="700"
                          >
                            {seat.initial}
                          </text>
                          {showSeatTags && seat.isFirstOfGroup && (
                            <g transform={`translate(${sx >= 0 ? 12 : -12}, ${sy >= 0 ? 10 : -11})`}>
                              <rect
                                x="-27"
                                y="-6.5"
                                width="54"
                                height="12.5"
                                rx="2.5"
                                fill="#FFFFFF"
                                stroke={INK}
                                strokeWidth="0.95"
                              />
                              <text y="2.4" textAnchor="middle" fill={INK} fontSize="6.7" fontWeight="700">
                                {shortSeatTag(seat.groupName)}
                              </text>
                            </g>
                          )}
                        </>
                      ) : (
                        <circle
                          r={chairR}
                          fill="#FBF7F1"
                          stroke={INK}
                          strokeOpacity="0.72"
                          strokeWidth="1.15"
                          strokeDasharray="2.5 2"
                        />
                      )}
                    </g>
                  );
                })}

                {/* Neo-brutalist hard offset shadow */}
                <circle cx={2.8} cy={2.8} r={tableR} fill={INK} />

                {/* Round Pastel Table Top */}
                <circle
                  r={tableR}
                  fill={hasConflict ? '#FCA5A5' : fill}
                  stroke={INK}
                  strokeWidth={isSelected ? 2.4 : 1.7}
                  strokeDasharray={t.isReserve ? '5 3' : undefined}
                />

                {/* Table Label & Seat Ratio (matching screenshot!) */}
                <text
                  y={showOccupancy ? -1 : 4}
                  textAnchor="middle"
                  fill={INK}
                  fontSize="9.5"
                  fontWeight="700"
                >
                  {`Table ${t.number}`}
                </text>
                {showOccupancy && (
                  <text
                    y={9.5}
                    textAnchor="middle"
                    fill="#44403C"
                    fontSize="8.5"
                    fontWeight="600"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {`${seatsUsed}/${t.capacity}`}
                  </text>
                )}

                {/* Crisp Wheelchair badge */}
                {t.wheelchairAccessible && (
                  <g transform="translate(17, -17)">
                    <circle r="7.5" fill="#D9EBFA" stroke={INK} strokeWidth="1.15" />
                    <text y="2.9" textAnchor="middle" fill={INK} fontSize="8.5" fontWeight="700">
                      ♿
                    </text>
                  </g>
                )}

                {/* Clickable Lock VIP badge */}
                {(t.locked || onToggleLock) && (
                  <g
                    transform="translate(-17, -17)"
                    onClick={(e) => {
                      if (!onToggleLock) return;
                      e.stopPropagation();
                      onToggleLock(t.id);
                    }}
                    opacity={t.locked ? 1 : wheelchairPaintMode ? 0 : 0.35}
                    className={onToggleLock ? 'hover:opacity-100' : undefined}
                  >
                    <circle
                      r="7.2"
                      fill={t.locked ? '#FCE8A6' : '#FFFDF9'}
                      stroke={INK}
                      strokeWidth="1.15"
                    />
                    <text y="2.8" textAnchor="middle" fill={INK} fontSize="7.8" fontWeight="800">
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
                    stroke={INK}
                    strokeWidth="2.4"
                    strokeDasharray="6 4"
                    markerEnd="url(#diff-arrow-head)"
                  />
                  <rect x={Math.max(82, Math.min(736, mx - 92)) + 2} y={Math.max(76, my - 15) + 2} width={184} height={21} rx={5} fill={INK} />
                  <rect x={Math.max(82, Math.min(736, mx - 92))} y={Math.max(76, my - 15)} width={184} height={21} rx={5} fill="#FCE8A6" stroke={INK} strokeWidth="1.3" />
                  <text
                    x={Math.max(174, Math.min(828, mx))}
                    y={Math.max(90, my - 1)}
                    textAnchor="middle"
                    fill={INK}
                    fontSize="9.8"
                    fontWeight="700"
                  >
                    {`${m.groupName.slice(0, 15)} (${m.headcount}): T${m.fromTableNumber} → T${m.toTableNumber}`}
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
                        r={chairOrbitR + chairR + 9}
                        fill="none"
                        stroke="#DC2626"
                        strokeWidth="3"
                        strokeDasharray="6 4"
                        className="animate-radarPulse"
                      />
                    ) : (
                      <line
                        x1={toX(t1.x)}
                        y1={toY(t1.y)}
                        x2={toX(t2.x)}
                        y2={toY(t2.y)}
                        stroke="#DC2626"
                        strokeWidth="3"
                        strokeDasharray="7 5"
                        className="animate-radarPulse"
                      />
                    )}
                  </g>
                );
              })}

          {/* Head Table, Gate, WC, Buffet & Heaters */}
          {venue.landmarks.map(renderLandmark)}
        </svg>

        {/* Tactile Paper Hover Card */}
        {hoveredTable && !addedRsvpGroup && (
          <div className="pointer-events-none absolute left-3 top-3 z-20 min-w-[210px] rounded-xl border-[1.5px] border-[#1C1917] bg-[#FFFDF9] p-2.5 text-[11px] shadow-[3px_3px_0px_#1C1917]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#1C1917]">{hoveredTable.label}</span>
              <span className="rounded border border-[#1C1917] bg-[#F5CD6B] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#1C1917]">
                {hoveredGroups.reduce((s, g) => s + g.headcount, 0)}/{hoveredTable.capacity}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {zoneTagList(hoveredTable).map((tag) => (
                <span
                  key={tag}
                  className="rounded border border-[#1C1917]/40 bg-[#FAF5EE] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#44403C]"
                >
                  {tag}
                </span>
              ))}
            </div>
            {hoveredGroups.length > 0 && (
              <div className="mt-2 space-y-0.5 border-t border-[#E5DDD2] pt-1.5">
                {hoveredGroups.map((g, gi) => (
                  <div key={g.id} className="flex items-center justify-between gap-2 text-[10.5px] text-[#1C1917]">
                    <span className="flex items-center gap-1.5 truncate font-medium">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full border border-[#1C1917]"
                        style={{ backgroundColor: seatColorForGroup(g, gi) }}
                      />
                      <span className="truncate">{g.name}</span>
                    </span>
                    <span className="shrink-0 font-bold tabular-nums text-[#57534E]">
                      {g.headcount}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Slim 38px Stationery Legend Bar BELOW Canvas */}
      <div className="flex h-[38px] shrink-0 items-center justify-between gap-3 border-t-[1.5px] border-[#1C1917] bg-[#FFFDF9] px-3.5 text-[11px] font-medium text-[#44403C]">
        <div className="flex items-center gap-3 overflow-x-auto whitespace-nowrap">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full border border-[#1C1917] bg-[#F5CD6B]" /> Warm
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full border border-[#1C1917] bg-[#C4DFB2]" /> Sheltered
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full border border-[#1C1917] bg-[#BDD8EC]" /> Draft
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full border border-[#1C1917] bg-[#CEB5DF]" /> DJ Loud
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full border border-dashed border-[#1C1917] bg-[#FBF7F1]" /> Open Seat
          </span>
          <span className="h-3 w-px bg-[#D6CBC0]" />
          <span>♿ Accessible</span>
          <span>L Locked</span>
        </div>
        <span className="hidden shrink-0 text-[10.5px] text-[#78716C] lg:inline">
          Double-click or zoom any table to see guest nameplates
        </span>
      </div>
    </div>
  );
}
