# Mehfil — Winter Wedding Seating Planner

Built for **WeMakeDevs × AWS Winter Hacks**. An architectural, full-stack TypeScript web app that solves 400-guest Indian winter wedding seating deterministically — keeping elders out of cold drafts and DJ bass, reserving wheelchair aisles, splitting 14-member joint families onto adjacent tables, separating feuding relatives, and handling last-minute RSVPs and table-shift requests diplomatically.

## Why It Stands Out
- **Zero-LLM Seat Assignment:** Amazon Bedrock Vision (`amazon.nova-lite-v1:0`) is used **only** for `scan-hall` and `parse-guests` image extraction. Every seat assignment, split, deadlock check, RSVP diff, conflict check, and polite reply is computed deterministically by `shared/solver.ts`.
- **No Silent Fake Fallbacks:** Real image uploads convert `.avif` / `.heic` / `.png` / `.webp` onto an offscreen `<canvas>` (`max 1280px`, `image/jpeg` `0.85`). When AWS credentials aren't configured, the backend explicitly returns `503 AI_NOT_CONFIGURED` instead of faking data.
- **Architectural Blueprint UI (Zero Heavy Libraries):** Both the 40-table wedding floor plan (with 10 radial chairs/table, double-door Main Gate draft arrows, DJ sound arcs, wall-mounted WC/ramp & buffet strip) and the concentric 3-ring VIP Relationship Graph render in crisp `1000×700` pure React SVG.

## The 4-Screen Demo Flow
1. **Venue Studio (`1 Venue`):** Upload a hall photo/sketch (`scan-hall`) or click **Reset Hall** to use the realistic scarcity template (`12 Warm`, `4 Cold Draft [T35–T38]`, `4 DJ Loud [T3–T6]`, `12 Wheelchair Accessible`). Drag any landmark pin or add up to 4 aisle heaters (`×` to delete) to recompute table zones live.
2. **Guests & Graph (`2 Guests`):** Scan a handwritten diary photo (`parse-guests`), click **Mic (en-IN)** to speak families aloud (supports `"couple"`, `"solo"`, `"plus 4"`, `"family of 6"`, Indian relations → VIP tier, wheelchair/elderly flags, and bidirectional fuzzy rivalry matching + 1-click Undo), or load the exact **400-guest wedding (72 groups)**.
3. **Live Seating Hall (`3 Hall`):** Single-row Harmony Score (`95` on the 400-guest preset: `Warmth 96%`, `Accessibility 83%`, `Quiet Comfort 100%`, `Zero-Drama 100%`), `400/400` seated across `40/40` full tables, `Bansal Joint Family (14)` auto-split onto adjacent Tables `9 & 17` with a golden connector bracket, clickable VIP lock pins, and 3-tab Inspector Drawer (`Table` / `Why This Seat?` with **Inspect Grandfather** shortcut / `Compromises`).
4. **Live Chaos Trio (`4 Chaos`):**
   - **RSVP Diff:** Lock parent VIP tables, load **Gupta Family (6 · 1 Wheelchair)**, preview reshuffle (dims untouched tables to `25%` opacity, shows Reserve Table `#41` + Impact Card: `+6 Added · 0 Moved · 100% Hard Rules Kept · Minimal Disruption`).
   - **Drama Radar:** Drag or trigger `Sharma → Verma` to flash a pulsing crimson SVG line, conflict alert, and 1-click safe table move.
   - **Can I Shift?:** Returns both a candid **Private Host Note (Internal Truth)** and a rivalry-free **Polite Guest Reply (Copy-Ready)** plus a 1-click **Apply Alternative Table #14** button.

## AWS Architecture
```text
Frontend (AWS Amplify · React 18 + Vite + Pure SVG)
   │  VITE_API_SCAN_HALL_URL / VITE_API_PARSE_GUESTS_URL / VITE_API_SOLVE_URL
   ▼
AWS Lambda Function URLs (Node.js 20 · 512MB · 30s · CORS *)
   ├─ ScanHallFunction      ──► Amazon Bedrock Vision (nova-lite-v1:0)
   ├─ ParseGuestsFunction   ──► Amazon Bedrock Vision + Deterministic Voice Parser
   └─ SolveSeatingFunction  ──► shared/solver.ts (solve | rsvp_diff | evaluate_shift)

Orchestrated batch pipeline: backend/step-function.asl.json
   Parallel(ScanHall, ParseGuests) ──► SolveSeating
```

## Local Development (Backend + Frontend Together)
```powershell
# 1. Verify solver invariants & edge cases (400/400, split family, diff, shift, deadlocks)
node scripts/verify-solver.mjs

# 2. Install dependencies once
npm --prefix backend install
npm --prefix frontend install

# 3. Start local Lambda runner (port 3001) — Terminal 1
npm --prefix backend run dev:api

# 4. Start Vite frontend (port 5173, proxies /api -> 3001) — Terminal 2
npm --prefix frontend run dev
```
*(To test live Bedrock Vision locally, copy `backend/.env.example` to `backend/.env` and set `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and optional `BEDROCK_MODEL_ID`.)*

## AWS Deployment (`ap-southeast-2`, Project `mehfil`)

### 1. Deploy Backend (CloudFormation / Lambdas / Step Functions)
```powershell
cd backend
npm install
node bundle-lambdas.mjs
aws cloudformation deploy `
  --template-file template.yaml `
  --stack-name mehfil-backend `
  --parameter-overrides ArtifactBucket=<your-s3-bucket> BedrockModelId=apac.amazon.nova-lite-v1:0 `
  --capabilities CAPABILITY_IAM `
  --profile mehfil `
  --region ap-southeast-2
```
Outputs `ScanHallFunctionUrl`, `ParseGuestsFunctionUrl`, `SolveSeatingFunctionUrl`, and `StateMachineArn`.

### 2. Deploy Frontend (AWS Amplify Gen 3)
`amplify.jsonc` at the repository root builds `frontend/` cleanly with `shared/`. Set the 3 Lambda Function URLs via Amplify Gen 3 variables and deploy:
```powershell
aws amplifygen3 create --name mehfil --profile mehfil --region ap-southeast-2
aws amplifygen3 var set VITE_API_SCAN_HALL_URL <ScanHallFunctionUrl> -e preview -e production --app mehfil --profile mehfil --region ap-southeast-2
aws amplifygen3 var set VITE_API_PARSE_GUESTS_URL <ParseGuestsFunctionUrl> -e preview -e production --app mehfil --profile mehfil --region ap-southeast-2
aws amplifygen3 var set VITE_API_SOLVE_URL <SolveSeatingFunctionUrl> -e preview -e production --app mehfil --profile mehfil --region ap-southeast-2
aws amplifygen3 deploy --app mehfil --profile mehfil --region ap-southeast-2
```

For local Vite development (`npm --prefix frontend run build` / `dev`), put those same 3 keys into `frontend/.env` (see `frontend/.env.example`).

## Repository Layout
- `shared/schema.ts` — Single source of truth TypeScript interfaces & zone/VIP helpers
- `shared/seedData.ts` — Realistic scarcity Winter Hall (40×10), Sample Diary, 400-guest wedding, Gupta Family preset
- `shared/solver.ts` — Deterministic seating solver, auto-splitter, deadlock detector, RSVP diff, Drama Radar, Diplomatic Shift Advisor
- `shared/voiceParser.ts` — Indian-relation voice/text parser with fuzzy rivalry detection
- `backend/handlers/` — `_http.ts`, `scanHall.ts`, `parseGuests.ts`, `solveSeating.ts`
- `backend/bundle-lambdas.mjs` — `esbuild` CJS packager creating `.dist-zips/*.zip`
- `backend/devServer.ts` — Lightweight local Lambda runner (`port 3001`) with `.env` loader
- `backend/template.yaml` — CloudFormation template (3 Node.js 20 Lambdas, Function URLs, least-privilege IAM, Step Functions state machine)
- `backend/step-function.asl.json` — ASL pipeline (`Parallel(ScanHall, ParseGuests) -> SolveSeating` with retries & catch)
- `amplify.jsonc` & `amplify.yml` — AWS Amplify build configuration (`frontend/dist`)
- `frontend/` — React 18 + Vite + TypeScript + Tailwind CSS + Lucide React
- `scripts/verify-solver.mjs` — Automated invariant check script
