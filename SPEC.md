# Mehfil — Wedding Seating Planner Technical Specification

## Architecture Overview
- **Single Source of Truth:** `shared/schema.ts` defines all domain contracts shared across `shared/`, `frontend/`, and `backend/`.
- **Zero-LLM Deterministic Engine:** `shared/solver.ts` implements zone tagging, oversized joint-family auto-splitting, greedy priority seating, deadlock detection, explainability, minimal-disruption RSVP diffing, live Drama Radar validation, and the Diplomatic Shift Advisor.
- **Seed Data:** `shared/seedData.ts` ships a 5-landmark Sample Winter Hall (40 tables × 10 seats = 400 capacity), a Sample Diary Page parsed preview, an exact 400-guest Indian winter wedding dataset, and the last-minute Gupta Family preset (6 guests, 1 wheelchair).
- **Frontend (`/frontend`):** React 18 + Vite + TypeScript + Tailwind CSS + Lucide React. Pure React SVG floor plan (40 tables) and concentric 3-ring VIP Relationship Graph. Calls backend Lambda Function URLs when `VITE_API_*` env vars are configured; falls back seamlessly to local in-browser execution of `shared/solver.ts` when offline.
- **Backend (`/backend`):** Three AWS Lambda handlers (Node.js 20, TypeScript) wired in `template.yaml` (AWS SAM with CORS-enabled Function URLs) and `step-function.asl.json` (AWS Step Functions chaining `scan-hall` + `parse-guests` → `solve-seating`).

## Key Algorithms
1. **Zone Calculator (`recomputeTableZones`):** Euclidean distance on a normalized `0..100` coordinate grid against landmark radii (`gate` → `isDrafty`, `heater` → `isWarm`, `stage_dj` → `isLoud`, `washroom` → `nearWashroom`, `food` → `nearFood`).
2. **Joint-Family Auto-Splitter (`splitOversizedGroups`):** Groups exceeding table capacity (`10`) split deterministically (e.g., `14 → 8 + 6`) linked via `splitParentId` and `mustBeAdjacent: true`.
3. **Priority Greedy Solver (`solveSeating`):** Places hardest constraints first (`needsWheelchair`, split pairs, rivalries, `hasElderly`, `vipTier`, `headcount`), keeping locked tables frozen when re-solving.
4. **Minimal-Disruption RSVP Diff (`computeRsvpDiff`):** Attempts 0-move open seating first, then a 1-hop Tier 3 swap into an open table, and on a sold-out 400/400 hall transparently adds Reserve Table #41 so the wheelchair/VIP family is seated with `< 10` existing guests moved and all locked tables intact.
5. **Live Drama Radar (`findConflicts`):** Detects same-table and adjacent-table rivalries plus wheelchair, draft, loud-DJ, and lock violations in real time after any manual drag or move.
6. **Diplomatic Shift Advisor (`evaluateShift`):** Produces a candid `privateHostReason` and a rivalry-free, face-saving `politeGuestReply` paired with the highest-scoring safe alternative table.

