import {
  SAMPLE_DIARY_GROUPS,
  createSampleWinterHall,
} from '@shared/seedData.ts';
import {
  computeRsvpDiff,
  evaluateShift,
  recomputeTableZones,
  solveSeating,
} from '@shared/solver.ts';
import { parseVoiceGuestText } from '@shared/voiceParser.ts';
import type {
  DiffReport,
  GuestGroup,
  ParsedDiaryResult,
  SeatingPlan,
  ShiftEvaluation,
  VenueMap,
} from '@shared/schema.ts';

const SCAN_HALL_URL = (import.meta.env.VITE_API_SCAN_HALL_URL as string | undefined) || '/api/scan-hall';
const PARSE_GUESTS_URL = (import.meta.env.VITE_API_PARSE_GUESTS_URL as string | undefined) || '/api/parse-guests';
const SOLVE_URL = (import.meta.env.VITE_API_SOLVE_URL as string | undefined) || '/api/solve';

export type ConnectionMode = 'aws' | 'backend' | 'local';

export class ApiError extends Error {
  code: 'AI_NOT_CONFIGURED' | 'AI_FAILED' | 'BAD_REQUEST' | 'NETWORK';
  status?: number;

  constructor(
    message: string,
    code: 'AI_NOT_CONFIGURED' | 'AI_FAILED' | 'BAD_REQUEST' | 'NETWORK',
    status?: number
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export function isAwsConfigured(): boolean {
  return Boolean(
    import.meta.env.VITE_API_SCAN_HALL_URL ||
      import.meta.env.VITE_API_PARSE_GUESTS_URL ||
      import.meta.env.VITE_API_SOLVE_URL
  );
}

/**
 * Probes local/remote backend health so the top badge reports honestly:
 * `aws` (explicit VITE_API_* URLs) | `backend` (/api devServer responding) | `local` (solver in-browser only)
 */
export async function probeConnectionMode(): Promise<ConnectionMode> {
  if (isAwsConfigured()) return 'aws';
  try {
    const res = await fetch('/api/health', { method: 'GET' });
    if (res.ok) return 'backend';
  } catch {
    // Dev API server not running
  }
  return 'local';
}

/**
 * Converts ANY uploaded image (including .avif, .heic, .png, .webp) onto an offscreen
 * HTML <canvas>, resizes to max 1280px width, and exports as JPEG (quality 0.85).
 */
export async function fileToJpegBase64(file: File): Promise<{ base64: string; mimeType: 'image/jpeg' }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new ApiError(`Browser could not decode "${file.name}" (${file.type || 'unknown format'}).`, 'BAD_REQUEST'));
      el.src = objectUrl;
    });

    const maxW = 1280;
    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    const scale = naturalW > maxW ? maxW / naturalW : 1;
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new ApiError('Canvas 2D context unavailable for image conversion.', 'BAD_REQUEST');
    }
    // Paint white background in case PNG/WebP has transparency before JPEG export
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const comma = dataUrl.indexOf(',');
    return {
      base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
      mimeType: 'image/jpeg',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function parseErrorResponse(res: Response, fallbackMsg: string): Promise<ApiError> {
  try {
    const payload = (await res.json()) as { error?: string; code?: string };
    const code =
      payload.code === 'AI_NOT_CONFIGURED' ||
      payload.code === 'AI_FAILED' ||
      payload.code === 'BAD_REQUEST'
        ? payload.code
        : res.status === 503
          ? 'AI_NOT_CONFIGURED'
          : 'AI_FAILED';
    return new ApiError(payload.error || fallbackMsg, code, res.status);
  } catch {
    return new ApiError(fallbackMsg, res.status === 503 ? 'AI_NOT_CONFIGURED' : 'AI_FAILED', res.status);
  }
}

export async function apiScanHall(options: {
  imageBase64?: string;
  mimeType?: 'image/jpeg';
  useSample?: boolean;
}): Promise<VenueMap> {
  // Explicit "Load Sample" click only
  if (options.useSample) {
    try {
      const res = await fetch(SCAN_HALL_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useSample: true }),
      });
      if (res.ok) {
        return recomputeTableZones((await res.json()) as VenueMap);
      }
    } catch {
      // Sample template works offline too when user explicitly clicked Load Sample
    }
    return recomputeTableZones({ ...createSampleWinterHall(), sourceMode: 'sample' });
  }

  if (!options.imageBase64) {
    throw new ApiError('Upload a hall photo or sketch first, or click Load Sample.', 'BAD_REQUEST', 400);
  }

  let res: Response;
  try {
    res = await fetch(SCAN_HALL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: options.imageBase64,
        mimeType: 'image/jpeg',
        useSample: false,
      }),
    });
  } catch {
    throw new ApiError(
      'Backend API unreachable. Start backend with `npm --prefix backend run dev:api` or configure AWS.',
      'NETWORK'
    );
  }

  if (!res.ok) {
    throw await parseErrorResponse(res, 'Live hall scan failed.');
  }

  const data = (await res.json()) as VenueMap;
  return recomputeTableZones(data);
}

export async function apiParseGuests(options: {
  imageBase64?: string;
  mimeType?: 'image/jpeg';
  voiceText?: string;
  useSample?: boolean;
  existingGroups?: Array<{ id: string; name: string }>;
}): Promise<ParsedDiaryResult> {
  // Explicit "Sample Diary" click only
  if (options.useSample) {
    try {
      const res = await fetch(PARSE_GUESTS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useSample: true }),
      });
      if (res.ok) return (await res.json()) as ParsedDiaryResult;
    } catch {
      // Explicit sample request can still load locally
    }
    return {
      groups: SAMPLE_DIARY_GROUPS.map((g) => ({
        ...g,
        avoidGroupIds: [...g.avoidGroupIds],
        bondGroupIds: [...g.bondGroupIds],
      })),
      sourceMode: 'sample',
      summary: `Loaded ${SAMPLE_DIARY_GROUPS.length} sample diary entries (${SAMPLE_DIARY_GROUPS.reduce((s, g) => s + g.headcount, 0)} guests).`,
    };
  }

  // Deterministic live voice parser (calls backend first, falls back to identical shared parser if API offline)
  if (options.voiceText && options.voiceText.trim().length > 0) {
    try {
      const res = await fetch(PARSE_GUESTS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voiceText: options.voiceText,
          existingGroups: options.existingGroups ?? [],
        }),
      });
      if (res.ok) return (await res.json()) as ParsedDiaryResult;
    } catch {
      // Voice parser runs identically via shared/voiceParser.ts
    }
    const parsed = parseVoiceGuestText(options.voiceText, options.existingGroups ?? []);
    return {
      groups: [parsed],
      sourceMode: 'fallback',
      summary: `Parsed "${parsed.name}" (${parsed.headcount} guests, Tier ${parsed.vipTier}${parsed.needsWheelchair ? ', wheelchair' : ''}) via deterministic voice parser.`,
      rawTranscript: options.voiceText,
    };
  }

  // Real diary image scan — NEVER silently fall back to sample data!
  if (!options.imageBase64) {
    throw new ApiError('Upload a diary page photo first, or click Sample Diary.', 'BAD_REQUEST', 400);
  }

  let res: Response;
  try {
    res = await fetch(PARSE_GUESTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: options.imageBase64,
        mimeType: 'image/jpeg',
        useSample: false,
        existingGroups: options.existingGroups ?? [],
      }),
    });
  } catch {
    throw new ApiError(
      'Backend API unreachable. Start backend with `npm --prefix backend run dev:api` or configure AWS.',
      'NETWORK'
    );
  }

  if (!res.ok) {
    throw await parseErrorResponse(res, 'Live diary scan failed.');
  }

  return (await res.json()) as ParsedDiaryResult;
}

export async function apiSolveSeating(
  venue: VenueMap,
  groups: GuestGroup[],
  existingPlan?: SeatingPlan
): Promise<SeatingPlan> {
  try {
    const res = await fetch(SOLVE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'solve', venue, groups, existingPlan }),
    });
    if (res.ok) return (await res.json()) as SeatingPlan;
  } catch {
    // Run exact same deterministic shared solver in-browser when backend isn't running
  }
  return solveSeating(venue, groups, existingPlan);
}

export async function apiComputeRsvpDiff(
  venue: VenueMap,
  basePlan: SeatingPlan,
  groups: GuestGroup[],
  newGroup: GuestGroup
): Promise<DiffReport> {
  try {
    const res = await fetch(SOLVE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'rsvp_diff',
        venue,
        groups,
        existingPlan: basePlan,
        newGroup,
      }),
    });
    if (res.ok) return (await res.json()) as DiffReport;
  } catch {
    // Exact same deterministic solver locally
  }
  return computeRsvpDiff(venue, basePlan, groups, newGroup);
}

export async function apiEvaluateShift(
  venue: VenueMap,
  plan: SeatingPlan,
  groups: GuestGroup[],
  targetGroupId: string,
  targetTableId: string
): Promise<ShiftEvaluation> {
  try {
    const res = await fetch(SOLVE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'evaluate_shift',
        venue,
        groups,
        existingPlan: plan,
        targetGroupId,
        targetTableId,
      }),
    });
    if (res.ok) return (await res.json()) as ShiftEvaluation;
  } catch {
    // Exact same deterministic solver locally
  }
  return evaluateShift(venue, plan, groups, targetGroupId, targetTableId);
}
