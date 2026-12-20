import { inferVipTier } from './schema.ts';
import type { GuestGroup, GuestSide } from './schema.ts';

const RELATION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Grandparents', regex: /\b(dadi|dada|nani|nana|grandparents?|grandfather|grandmother)\b/i },
  { label: 'Parents', regex: /\b(parents?|mummy|papa|mother|father|mom|dad)\b/i },
  { label: 'Joint Family', regex: /\b(joint\s+family)\b/i },
  { label: 'Tauji', regex: /\b(tauji|taiji|tau)\b/i },
  { label: 'Sibling', regex: /\b(brother|sister|sibling|bhabhi|jija)\b/i },
  { label: 'Mama', regex: /\b(mama|mami|mamaji)\b/i },
  { label: 'Chacha', regex: /\b(chacha|chachi|chachaji)\b/i },
  { label: 'Bua', regex: /\b(bua|buaji)\b/i },
  { label: 'Fufa', regex: /\b(fufa|fufaji)\b/i },
  { label: 'Mausi', regex: /\b(mausi|mausa|mausiji)\b/i },
  { label: 'Uncle', regex: /\b(uncle|aunt|aunty)\b/i },
  { label: 'College Friends', regex: /\b(college|batchmates?|hostel|roomies?)\b/i },
  { label: 'Colleagues', regex: /\b(colleagues?|office|team|coworkers?|boss)\b/i },
  { label: 'Neighbors', regex: /\b(neighbors?|neighbours?|society|block)\b/i },
  { label: 'Friends', regex: /\b(friends?|crew|squad|gang|club)\b/i },
];

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fourteen: 14,
};

function parseHeadcount(text: string): number {
  const lower = text.toLowerCase();
  if (/\bsolo\b|\balone\b|\bjust\s+(?:him|her|me|1|one)\b/i.test(lower)) return 1;
  if (/\bcouple\b/i.test(lower)) return 2;
  const plusMatch = text.match(/\bplus\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i);
  if (plusMatch) {
    const raw = plusMatch[1].toLowerCase();
    const extra = Number.isNaN(Number(raw)) ? (NUMBER_WORDS[raw] ?? 1) : Number(raw);
    return Math.min(24, Math.max(1, 1 + extra));
  }
  const familyNum = text.match(
    /\bfamily\s+of\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen)\b/i
  );
  if (familyNum) {
    const raw = familyNum[1].toLowerCase();
    const n = Number.isNaN(Number(raw)) ? (NUMBER_WORDS[raw] ?? 4) : Number(raw);
    return Math.min(24, Math.max(1, n));
  }
  const countMatch = text.match(
    /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen)\s*(people|guests?|members?|persons?|pax|adults?|seats?|of them|folks?)\b/i
  );
  if (countMatch) {
    const raw = countMatch[1].toLowerCase();
    const n = Number.isNaN(Number(raw)) ? (NUMBER_WORDS[raw] ?? 4) : Number(raw);
    return Math.min(24, Math.max(1, n));
  }
  return 4;
}

function parseName(text: string, fallbackRelation: string): string {
  // Strip leading verbs like "Add" / "Seat" / "Include"
  const cleaned = text
    .trim()
    .replace(/^(please\s+)?(add|seat|include|put|create)\s+/i, '');

  // Take clause before first comma, headcount keyword, or constraint phrase
  const head = cleaned
    .split(
      /,|\b\d+\s*(people|guests?|members?|persons?|pax|seats?)\b|\bplus\s+\d+\b|\bfamily\s+of\s+\w+\b|\bcouple\b|\bsolo\b|\bwheelchair\b|\belderly\b|\bkeep\s+away\b|\bseparate\s+from\b|\bnot\s+with\b|\bavoid\b|\baway\s+from\b|\bprefers?\b|\bneed(s|ed)?\b|\bfrom\s+(bride|groom)/i
    )[0]
    .trim()
    .replace(/[.;:]+$/, '')
    .trim();

  if (head.length >= 2 && head.length <= 42) {
    return head
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  return `${fallbackRelation} Group`;
}

/**
 * Deterministic Indian-wedding voice/text parser for zero-typing guest entry.
 * Example: "Add Verma Mama, 5 people, wheelchair needed, keep away from Gupta Uncle"
 */
export function parseVoiceGuestText(
  rawText: string,
  existingGroups: Array<{ id: string; name: string }> = []
): GuestGroup {
  const lower = rawText.toLowerCase();
  const relMatch = RELATION_PATTERNS.find((p) => p.regex.test(rawText));
  const relation = relMatch?.label ?? 'Friends';
  const vipTier = inferVipTier(relation);
  const headcount = parseHeadcount(rawText);
  const name = parseName(rawText, relation);

  const needsWheelchair = /\b(wheelchair|wheel\s*chair|ramp|mobility|walker)\b/i.test(rawText);
  const hasElderly =
    needsWheelchair ||
    /\b(elderly|senior|dadi|dada|nani|nana|grandparent|grandma|grandpa|old|aged|bujurg|tauji|taiji)\b/i.test(
      rawText
    );
  const prefersWarm =
    hasElderly || vipTier === 1 || /\b(warm|heater|cold|draft|chilly|breeze)\b/i.test(rawText);
  const prefersQuiet =
    hasElderly || vipTier === 1 || /\b(quiet|away from dj|no dj|loud|speaker|peaceful|silent)\b/i.test(rawText);

  let side: GuestSide = 'both';
  if (/\bbride('?s)?\s*(side|family)?\b/i.test(rawText) || /\b(nana|nani|mama|mausi)\b/i.test(lower)) {
    side = 'bride';
  } else if (/\bgroom('?s)?\s*(side|family)?\b/i.test(rawText) || /\b(dada|dadi|chacha|bua|fufa|tauji)\b/i.test(lower)) {
    side = 'groom';
  }

  // Fuzzy rivalry matching against existing groups by full name, substring, or surname token
  const avoidGroupIds = new Set<string>();
  const avoidClauseMatch = rawText.match(
    /(?:keep\s+(?:them\s+)?away\s+from|separate\s+from|avoid|don'?t\s+seat\s+(?:near|with)|not\s+(?:near|with)|away\s+from|rival(?:ry)?\s+with)\s+([^.,;]+)/i
  );
  if (avoidClauseMatch) {
    const phrase = avoidClauseMatch[1].toLowerCase().trim();
    const stopWords = new Set(['uncle', 'aunt', 'aunty', 'family', 'group', 'side', 'the', 'from', 'and']);
    const phraseTokens = phrase.split(/\s+/).filter((t) => t.length >= 3 && !stopWords.has(t));

    let bestId: string | null = null;
    let bestScore = 0;

    for (const eg of existingGroups) {
      const egLower = eg.name.toLowerCase();
      let score = 0;
      if (phrase.includes(egLower) || egLower.includes(phrase)) {
        score = 100;
      } else {
        for (const tok of phraseTokens) {
          if (egLower.includes(tok)) {
            score += tok.length >= 5 ? 30 : 18;
          }
        }
        const firstToken = egLower.split(/\s+/)[0];
        if (firstToken.length >= 4 && phrase.includes(firstToken)) {
          score += 25;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestId = eg.id;
      }
    }

    if (bestId && bestScore >= 18) {
      avoidGroupIds.add(bestId);
    }
  }

  // Also check explicit "with <name>" bonds
  const bondGroupIds = new Set<string>();
  const bondMatch = rawText.match(/(?:seat\s+near|next\s+to|together\s+with|bond(?:ed)?\s+with|near)\s+([^.,;]+)/i);
  if (bondMatch && !avoidClauseMatch?.[0]?.toLowerCase().includes(bondMatch[0].toLowerCase())) {
    const phrase = bondMatch[1].toLowerCase().trim();
    for (const eg of existingGroups) {
      const egLower = eg.name.toLowerCase();
      const firstToken = egLower.split(/\s+/)[0];
      if (
        (phrase.includes(egLower) || (firstToken.length >= 4 && phrase.includes(firstToken))) &&
        !avoidGroupIds.has(eg.id)
      ) {
        bondGroupIds.add(eg.id);
      }
    }
  }

  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20);
  const id = `voice-${slug}-${Date.now().toString(36).slice(-4)}`;

  return {
    id,
    name,
    headcount,
    relation,
    vipTier,
    side,
    hasElderly,
    needsWheelchair,
    prefersWarm,
    prefersQuiet,
    avoidGroupIds: Array.from(avoidGroupIds),
    bondGroupIds: Array.from(bondGroupIds),
    notes: `Parsed from voice/text: "${rawText.trim()}"`,
  };
}

