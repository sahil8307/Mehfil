import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { SAMPLE_DIARY_GROUPS } from '../../shared/seedData.ts';
import { inferVipTier } from '../../shared/schema.ts';
import { parseVoiceGuestText } from '../../shared/voiceParser.ts';
import { getHttpMethod, jsonResponse, optionsResponse, parseEventBody } from './_http.ts';
import type { LambdaLikeEvent } from './_http.ts';
import type { GuestGroup, ParseGuestsRequest, ParsedDiaryResult } from '../../shared/schema.ts';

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

function parseStrictGuestGroups(rawText: string): GuestGroup[] {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start < 0 || end <= start) {
    throw new Error('Bedrock did not return a JSON array of guest groups.');
  }

  const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Bedrock returned no guest entries.');
  }

  return parsed.map((item, idx) => {
    const g = (item ?? {}) as Record<string, unknown>;
    const relation =
      typeof g.relation === 'string' && g.relation.trim() ? g.relation.trim() : 'Relative';
    const rawTier = Number(g.vipTier);
    const vipTier =
      rawTier === 1 || rawTier === 2 || rawTier === 3 ? rawTier : inferVipTier(relation);
    const rawSide = String(g.side ?? 'both');
    const side = rawSide === 'bride' || rawSide === 'groom' ? rawSide : 'both';
    const headcount = Math.max(1, Math.min(24, Math.round(Number(g.headcount) || 4)));

    return {
      id: typeof g.id === 'string' && g.id.trim() ? g.id.trim() : `live-${Date.now().toString(36)}-${idx + 1}`,
      name: typeof g.name === 'string' && g.name.trim() ? g.name.trim() : `Family ${idx + 1}`,
      headcount,
      relation,
      vipTier,
      side,
      hasElderly: Boolean(g.hasElderly),
      needsWheelchair: Boolean(g.needsWheelchair),
      prefersWarm: Boolean(g.prefersWarm),
      prefersQuiet: Boolean(g.prefersQuiet),
      avoidGroupIds: Array.isArray(g.avoidGroupIds)
        ? g.avoidGroupIds.filter((x): x is string => typeof x === 'string')
        : [],
      bondGroupIds: Array.isArray(g.bondGroupIds)
        ? g.bondGroupIds.filter((x): x is string => typeof x === 'string')
        : [],
      notes: typeof g.notes === 'string' ? g.notes : undefined,
    };
  });
}

async function parseDiaryImageWithBedrock(
  imageBase64: string,
  mimeType: string,
  existingGroups: Array<{ id: string; name: string }>
): Promise<GuestGroup[]> {
  const { modelId, region } = getBedrockConfig();
  const client = new BedrockRuntimeClient({
    region,
    maxAttempts: 5,
    retryMode: 'adaptive',
  });
  const bytes = Buffer.from(imageBase64, 'base64');
  const format = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpeg';

  const existingList = existingGroups.length
    ? `\nExisting guest groups (use exact IDs for avoidGroupIds / bondGroupIds when mentioned): ${JSON.stringify(existingGroups)}`
    : '';

  const command = new ConverseCommand({
    modelId,
    messages: [
      {
        role: 'user',
        content: [
          { image: { format, source: { bytes } } },
          {
            text: `Extract every Indian wedding family/group from this handwritten diary page or guest list image.${existingList}
Return ONLY a valid JSON array matching:
[{"id":"diary-1","name":"...","headcount":6,"relation":"Mama","vipTier":2,"side":"bride","hasElderly":true,"needsWheelchair":false,"prefersWarm":true,"prefersQuiet":false,"avoidGroupIds":[],"bondGroupIds":[],"notes":"..."}]
Rules:
- vipTier: 1 = Parents/Grandparents/Siblings/Joint Family, 2 = Mama/Chacha/Bua/Fufa/Mausi/Uncle/Aunt, 3 = Friends/Colleagues/Neighbors.
- Include realistic unique short IDs; if two extracted entries conflict with each other, link their avoidGroupIds symmetrically.
No markdown fences, no extra prose.`,
          },
        ],
      },
    ],
    inferenceConfig: { maxTokens: 1600, temperature: 0.1 },
  });

  const resp = await client.send(command);
  const text = resp.output?.message?.content?.[0]?.text?.trim() ?? '';
  if (!text) {
    throw new Error('Bedrock returned an empty diary response.');
  }
  return parseStrictGuestGroups(text);
}

async function parseVoiceWithBedrock(
  voiceText: string,
  existingGroups: Array<{ id: string; name: string }>
): Promise<GuestGroup[]> {
  const { modelId, region } = getBedrockConfig();
  const client = new BedrockRuntimeClient({
    region,
    maxAttempts: 5,
    retryMode: 'adaptive',
  });

  const command = new ConverseCommand({
    modelId,
    messages: [
      {
        role: 'user',
        content: [
          {
            text: `Parse this spoken Indian wedding guest entry into structured JSON:
"${voiceText}"
Existing guest groups (map rivalries like "keep away from X" or bonds like "next to Y" to the matching existing id):
${JSON.stringify(existingGroups)}

Rules:
- Strip leading command verbs ("Add", "Seat", "Put", "Include") from "name" (e.g. "Add Mehta Dadi" -> "name": "Mehta Dadi").
- Headcount: "family of 4" = EXACTLY 4 total (do NOT add 1). "5 people" = 5. "plus 4" = 5 total (1 + 4). "couple" = 2. "solo" = 1.
- side: "groom" for Dadi/Dada/Chacha/Bua/Fufa/Tauji; "bride" for Nani/Nana/Mama/Mausi; otherwise "both" unless explicitly stated.
- vipTier: 1 = Parents/Dadi/Dada/Nana/Nani/Siblings/Joint Family, 2 = Mama/Chacha/Bua/Fufa/Mausi/Uncle/Aunt, 3 = Friends/Colleagues/Neighbors.
- Wheelchair/ramp/mobility -> needsWheelchair: true, hasElderly: true.
- Dadi/Dada/Nana/Nani/elderly/grandparents -> hasElderly: true, prefersWarm: true, prefersQuiet: true.
Return ONLY a valid JSON array with 1 object (or more if multiple families were spoken):
[{"id":"voice-1","name":"...","headcount":5,"relation":"Mama","vipTier":2,"side":"bride","hasElderly":true,"needsWheelchair":true,"prefersWarm":true,"prefersQuiet":true,"avoidGroupIds":[],"bondGroupIds":[],"notes":"..."}]
No markdown fences, no commentary.`,
          },
        ],
      },
    ],
    inferenceConfig: { maxTokens: 600, temperature: 0 },
  });

  const resp = await client.send(command);
  const text = resp.output?.message?.content?.[0]?.text?.trim() ?? '';
  if (!text) {
    throw new Error('Bedrock returned an empty voice parse response.');
  }
  return parseStrictGuestGroups(text);
}

export async function handler(event: LambdaLikeEvent) {
  if (getHttpMethod(event) === 'OPTIONS') {
    return optionsResponse();
  }

  try {
    const body = parseEventBody<ParseGuestsRequest>(event);
    const { hasCreds } = getBedrockConfig();

    // Voice/text entry: call Amazon Bedrock live first when configured, fallback to deterministic parser
    if (body.voiceText && body.voiceText.trim().length > 0) {
      if (hasCreds) {
        try {
          const liveGroups = await parseVoiceWithBedrock(
            body.voiceText.trim(),
            body.existingGroups ?? []
          );
          const first = liveGroups[0];
          const result: ParsedDiaryResult = {
            groups: liveGroups,
            sourceMode: 'bedrock',
            summary: `Bedrock Live parsed "${first.name}" (${first.headcount} guests, Tier ${first.vipTier}${first.needsWheelchair ? ', wheelchair' : ''}${first.avoidGroupIds.length ? `, ${first.avoidGroupIds.length} rivalry` : ''})`,
            rawTranscript: body.voiceText,
          };
          return jsonResponse(200, result);
        } catch {
          // Gracefully fall back to deterministic Indian-relation parser if Bedrock throttles/fails
        }
      }

      const parsed = parseVoiceGuestText(body.voiceText, body.existingGroups ?? []);
      const result: ParsedDiaryResult = {
        groups: [parsed],
        sourceMode: 'fallback',
        summary: `Parsed "${parsed.name}" (${parsed.headcount} guests, Tier ${parsed.vipTier}${parsed.needsWheelchair ? ', wheelchair' : ''}${parsed.avoidGroupIds.length ? `, ${parsed.avoidGroupIds.length} rivalry` : ''})`,
        rawTranscript: body.voiceText,
      };
      return jsonResponse(200, result);
    }

    // Explicit sample request only
    if (body.useSample === true) {
      const result: ParsedDiaryResult = {
        groups: SAMPLE_DIARY_GROUPS,
        sourceMode: 'sample',
        summary: `Loaded ${SAMPLE_DIARY_GROUPS.length} sample diary entries (${SAMPLE_DIARY_GROUPS.reduce((s, g) => s + g.headcount, 0)} guests).`,
      };
      return jsonResponse(200, result);
    }

    if (!body.imageBase64) {
      return jsonResponse(400, {
        error: 'Upload a diary photo or speak a guest entry to parse live with Amazon Bedrock.',
        code: 'BAD_REQUEST',
      });
    }

    if (!hasCreds) {
      return jsonResponse(503, {
        error:
          'Amazon Bedrock is not configured. Set AWS_REGION and AWS_PROFILE (from `aws login`) in backend/.env.',
        code: 'AI_NOT_CONFIGURED',
      });
    }

    try {
      const extracted = await parseDiaryImageWithBedrock(
        body.imageBase64,
        body.mimeType ?? 'image/jpeg',
        body.existingGroups ?? []
      );
      const result: ParsedDiaryResult = {
        groups: extracted,
        sourceMode: 'bedrock',
        summary: `Bedrock Live extracted ${extracted.length} guest group${extracted.length > 1 ? 's' : ''}.`,
      };
      return jsonResponse(200, result);
    } catch (bedrockErr) {
      return jsonResponse(502, {
        error: `Bedrock diary scan failed: ${(bedrockErr as Error).message}`,
        code: 'AI_FAILED',
      });
    }
  } catch (err) {
    return jsonResponse(400, { error: (err as Error).message, code: 'BAD_REQUEST' });
  }
}
