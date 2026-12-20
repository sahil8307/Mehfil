import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { createSampleWinterHall } from '../../shared/seedData.ts';
import { recomputeTableZones } from '../../shared/solver.ts';
import { TABLE_DEFAULT_CAPACITY } from '../../shared/schema.ts';
import { getHttpMethod, jsonResponse, optionsResponse, parseEventBody } from './_http.ts';
import type { LambdaLikeEvent } from './_http.ts';
import type {
  Landmark,
  LandmarkType,
  ScanHallRequest,
  VenueMap,
  VenueTable,
} from '../../shared/schema.ts';

const VALID_TYPES = new Set<LandmarkType>(['gate', 'heater', 'stage_dj', 'washroom', 'food']);

function getBedrockConfig() {
  const modelId = process.env.BEDROCK_MODEL_ID || 'apac.amazon.nova-lite-v1:0';
  const region = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'ap-southeast-2';
  const hasCreds = Boolean(
    (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.AWS_PROFILE
  );
  return { modelId, region, hasCreds };
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function generateGridTables(count: number): VenueTable[] {
  const safeCount = Math.max(4, Math.min(60, Math.round(count)));
  const cols = Math.min(8, Math.max(2, Math.ceil(Math.sqrt(safeCount * 1.45))));
  const rows = Math.ceil(safeCount / cols);
  const tables: VenueTable[] = [];
  let num = 1;

  for (let r = 0; r < rows && num <= safeCount; r++) {
    const itemsInRow = Math.min(cols, safeCount - r * cols);
    for (let c = 0; c < itemsInRow; c++) {
      const rawX = itemsInRow === 1 ? 50 : 14 + (c / (itemsInRow - 1)) * 72;
      const rawY = rows === 1 ? 50 : 23 + (r / (rows - 1)) * 56;
      // Nudge slightly away from center aisle if there are >= 4 columns
      const x =
        cols >= 4 && Math.abs(rawX - 50) < 5
          ? rawX < 50
            ? rawX - 4
            : rawX + 4
          : rawX;
      tables.push({
        id: `t-${num}`,
        number: num,
        label: `Table ${num}`,
        x: Math.round(x * 10) / 10,
        y: Math.round(rawY * 10) / 10,
        capacity: TABLE_DEFAULT_CAPACITY,
        zone: 'standard',
        isDrafty: false,
        isWarm: false,
        isLoud: false,
        nearWashroom: false,
        nearFood: false,
        wheelchairAccessible: r === 1 || r === 2 || c === 0,
        locked: false,
        assignedGroupIds: [],
      });
      num++;
    }
  }
  return tables;
}

function parseStrictVenueResponse(rawText: string): {
  name: string;
  landmarks: Landmark[];
  tables: VenueTable[];
} {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  // Accept either a JSON object { name, landmarks, tables } or a plain array of landmarks
  const objStart = cleaned.indexOf('{');
  const arrStart = cleaned.indexOf('[');

  let name = 'Scanned Live Venue';
  let rawLandmarks: unknown[] = [];
  let rawTables: unknown[] = [];
  let estimatedTables = 0;

  if (objStart >= 0 && (arrStart < 0 || objStart < arrStart)) {
    const objEnd = cleaned.lastIndexOf('}');
    if (objEnd <= objStart) {
      throw new Error('Bedrock returned malformed JSON object.');
    }
    const obj = JSON.parse(cleaned.slice(objStart, objEnd + 1)) as Record<string, unknown>;
    if (typeof obj.name === 'string' && obj.name.trim()) {
      name = obj.name.trim().slice(0, 64);
    }
    if (Array.isArray(obj.landmarks)) rawLandmarks = obj.landmarks;
    if (Array.isArray(obj.tables)) rawTables = obj.tables;
    estimatedTables = Number(obj.estimatedTables) || 0;
  } else if (arrStart >= 0) {
    const arrEnd = cleaned.lastIndexOf(']');
    if (arrEnd <= arrStart) {
      throw new Error('Bedrock returned malformed JSON array.');
    }
    const parsed = JSON.parse(cleaned.slice(arrStart, arrEnd + 1)) as unknown;
    if (Array.isArray(parsed)) rawLandmarks = parsed;
  } else {
    throw new Error('Bedrock did not return valid JSON.');
  }

  const landmarks: Landmark[] = [];
  rawLandmarks.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const o = item as Record<string, unknown>;
    const type = String(o.type ?? '') as LandmarkType;
    if (!VALID_TYPES.has(type)) return;
    landmarks.push({
      id: typeof o.id === 'string' && o.id.trim() ? o.id.trim() : `lm-live-${idx + 1}`,
      type,
      label: typeof o.label === 'string' && o.label.trim() ? o.label.trim().slice(0, 40) : type,
      x: clamp(o.x, 4, 96, 50),
      y: clamp(o.y, 6, 95, 50),
      radius: clamp(o.radius, 12, 34, 22),
    });
  });

  if (landmarks.length === 0) {
    throw new Error('Bedrock response contained no valid landmarks.');
  }

  let tables: VenueTable[] = [];
  if (rawTables.length >= 4) {
    tables = rawTables.slice(0, 60).map((item, idx) => {
      const o = (item ?? {}) as Record<string, unknown>;
      const num = Math.max(1, Math.round(Number(o.number) || idx + 1));
      return {
        id: `t-${num}`,
        number: num,
        label: `Table ${num}`,
        x: clamp(o.x, 12, 88, 50),
        y: clamp(o.y, 18, 84, 50),
        capacity: clamp(o.capacity, 4, 16, TABLE_DEFAULT_CAPACITY),
        zone: 'standard',
        isDrafty: false,
        isWarm: false,
        isLoud: false,
        nearWashroom: false,
        nearFood: false,
        wheelchairAccessible: Boolean(o.wheelchairAccessible),
        locked: false,
        assignedGroupIds: [],
      };
    });
  } else {
    tables = generateGridTables(estimatedTables > 0 ? estimatedTables : 24);
  }

  return { name, landmarks, tables };
}

async function scanHallWithBedrock(
  imageBase64: string,
  mimeType: string
): Promise<{ name: string; landmarks: Landmark[]; tables: VenueTable[] }> {
  const { modelId, region } = getBedrockConfig();
  const client = new BedrockRuntimeClient({
    region,
    maxAttempts: 5,
    retryMode: 'adaptive',
  });
  const bytes = Buffer.from(imageBase64, 'base64');
  const format = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpeg';

  const command = new ConverseCommand({
    modelId,
    messages: [
      {
        role: 'user',
        content: [
          {
            image: {
              format,
              source: { bytes },
            },
          },
          {
            text: `You are analyzing a real wedding hall photo, banquet floor plan, or hand-drawn sketch.
Extract:
1. "name": short descriptive name for this specific venue you actually see (do NOT invent a fake city).
2. "estimatedTables": integer count of dining tables visible (or reasonable banquet count between 8 and 40 if photo shows a wide room).
3. "landmarks": normalized 0..100 coordinates and zone radius (15..28) for each landmark present or logically inferred from the layout:
   - "gate": Main entrance / cold draft source (prefer bottom/edge wall)
   - "heater": Heater / warm cozy corner (place in open aisle, NOT on top of tables)
   - "stage_dj": Stage / DJ / mandap / focal area
   - "washroom": Washrooms / side access ramp (side wall)
   - "food": Buffet / catering / chaat counter (opposite wall)
4. "tables": if individual tables are clearly visible in a sketch/top-down layout, return up to 40 entries with {"number":1,"x":20,"y":30,"capacity":10,"wheelchairAccessible":true}; otherwise return [] and estimatedTables will lay out the room cleanly.

Return ONLY valid JSON matching:
{"name":"...","estimatedTables":24,"landmarks":[{"id":"lm-gate","type":"gate","label":"Main Gate","x":50,"y":94,"radius":22}],"tables":[]}
No markdown fences, no commentary.`,
          },
        ],
      },
    ],
    inferenceConfig: { maxTokens: 1600, temperature: 0.1 },
  });

  const resp = await client.send(command);
  const text = resp.output?.message?.content?.[0]?.text?.trim() ?? '';
  if (!text) {
    throw new Error('Bedrock returned an empty response.');
  }
  return parseStrictVenueResponse(text);
}

export async function handler(event: LambdaLikeEvent) {
  if (getHttpMethod(event) === 'OPTIONS') {
    return optionsResponse();
  }

  try {
    const body = parseEventBody<ScanHallRequest>(event);

    if (body.useSample === true) {
      const sample = recomputeTableZones({ ...createSampleWinterHall(), sourceMode: 'sample' });
      return jsonResponse(200, sample);
    }

    if (!body.imageBase64) {
      return jsonResponse(400, {
        error: 'Upload a hall photo or sketch first to scan live with Amazon Bedrock.',
        code: 'BAD_REQUEST',
      });
    }

    const { hasCreds } = getBedrockConfig();
    if (!hasCreds) {
      return jsonResponse(503, {
        error:
          'Amazon Bedrock is not configured. Set AWS_REGION and AWS_PROFILE (from `aws login`) in backend/.env.',
        code: 'AI_NOT_CONFIGURED',
      });
    }

    try {
      const extracted = await scanHallWithBedrock(
        body.imageBase64,
        body.mimeType ?? 'image/jpeg'
      );
      const mapped: VenueMap = recomputeTableZones({
        name: extracted.name,
        width: 100,
        height: 100,
        landmarks: extracted.landmarks,
        tables: extracted.tables,
        sourceMode: 'bedrock',
      });
      return jsonResponse(200, mapped);
    } catch (bedrockErr) {
      return jsonResponse(502, {
        error: `Bedrock hall scan failed: ${(bedrockErr as Error).message}`,
        code: 'AI_FAILED',
      });
    }
  } catch (err) {
    return jsonResponse(400, { error: (err as Error).message, code: 'BAD_REQUEST' });
  }
}
