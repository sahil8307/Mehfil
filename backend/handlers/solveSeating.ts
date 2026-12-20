import { computeRsvpDiff, evaluateShift, solveSeating } from '../../shared/solver.ts';
import { getHttpMethod, jsonResponse, optionsResponse, parseEventBody } from './_http.ts';
import type { LambdaLikeEvent } from './_http.ts';
import type { SolveActionRequest } from '../../shared/schema.ts';

export async function handler(event: LambdaLikeEvent) {
  if (getHttpMethod(event) === 'OPTIONS') {
    return optionsResponse();
  }

  try {
    const body = parseEventBody<SolveActionRequest>(event);
    const { action, venue, groups, existingPlan, newGroup, targetGroupId, targetTableId } = body;

    if (!venue || !groups) {
      return jsonResponse(400, {
        error: 'Both venue and groups are required.',
        code: 'BAD_REQUEST',
      });
    }

    if (action === 'rsvp_diff') {
      if (!existingPlan || !newGroup) {
        return jsonResponse(400, {
          error: 'existingPlan and newGroup are required for rsvp_diff.',
          code: 'BAD_REQUEST',
        });
      }
      return jsonResponse(200, computeRsvpDiff(venue, existingPlan, groups, newGroup));
    }

    if (action === 'evaluate_shift') {
      if (!existingPlan || !targetGroupId || !targetTableId) {
        return jsonResponse(400, {
          error: 'existingPlan, targetGroupId, and targetTableId are required for evaluate_shift.',
          code: 'BAD_REQUEST',
        });
      }
      return jsonResponse(
        200,
        evaluateShift(venue, existingPlan, groups, targetGroupId, targetTableId)
      );
    }

    return jsonResponse(200, solveSeating(venue, groups, existingPlan));
  } catch (err) {
    return jsonResponse(500, { error: (err as Error).message });
  }
}
