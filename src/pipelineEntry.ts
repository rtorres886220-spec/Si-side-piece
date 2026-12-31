/**
 * Sidekick Shared Deterministic Core Bundle Entry (MV3 Safe)
 *
 * Compiled via esbuild (IIFE) to public/agents/pipeline.bundle.js
 * Exposes globalThis.SidekickPipeline with zero Node.js dependencies so the
 * Chrome extension service worker, side panel, and server proxy share one
 * single source of truth for routing, evidence retrieval, element resolution,
 * safety checks, grounding validation, and rate-limit scheduling.
 */

import { routeUserRequest, resolveEpistemicScope } from "./deterministicRouter";
import { retrieveAdaptiveEvidence } from "./adaptiveEvidenceRetriever";
import {
  isConsequentialAction,
  verifyElementFreshness,
  isElementRestricted,
  resolveActionTarget,
  validateModelActionSelection,
  reIdentifyTarget,
  classifyInteractionFailure,
} from "./actionResolver";
import {
  GROUNDING_SYSTEM_POLICY,
  validateAndEnforceGrounding,
  filterTargetedInteractiveElements,
  compactHistoryForModel,
  verifyQuoteInSource,
  extractNumbersWithContext,
  getEvidenceAwareWindow,
} from "./groundingEngine";
import { RateLimitScheduler, globalRateLimitScheduler } from "./rateLimitScheduler";
import {
  decomposeObjectiveDeterministic,
  isMultiStepRequest,
  createPlanLedger,
  insertPrerequisiteSubStep,
  getActiveStep,
  advanceActiveStepPointer,
  updateStep,
  detectAmbiguousTargets,
  evaluateStepPreconditions,
  checkTargetAmbiguity,
  isActionCompatibleWithPostcondition,
  evaluatePostActionVerification,
  recordStepVerification,
  applyUserClarification,
  formatUnconfirmedSummary,
  auditPlanCompletion,
  extractCriticalGroundingIssues,
} from "./planVerifyEngine";

export const SidekickPipeline = {
  // Intent routing & scope
  routeUserRequest,
  resolveEpistemicScope,

  // Adaptive evidence retrieval
  retrieveAdaptiveEvidence,
  getEvidenceAwareWindow,

  // Action target resolution & safety
  isConsequentialAction,
  verifyElementFreshness,
  isElementRestricted,
  resolveActionTarget,
  validateModelActionSelection,
  reIdentifyTarget,
  classifyInteractionFailure,
  filterTargetedInteractiveElements,

  // Grounding & verification
  GROUNDING_SYSTEM_POLICY,
  validateAndEnforceGrounding,
  verifyQuoteInSource,
  extractNumbersWithContext,
  compactHistoryForModel,

  // Grounded plan-execute-verify state machine
  decomposeObjectiveDeterministic,
  isMultiStepRequest,
  createPlanLedger,
  insertPrerequisiteSubStep,
  getActiveStep,
  advanceActiveStepPointer,
  updateStep,
  detectAmbiguousTargets,
  evaluateStepPreconditions,
  checkTargetAmbiguity,
  isActionCompatibleWithPostcondition,
  evaluatePostActionVerification,
  recordStepVerification,
  applyUserClarification,
  formatUnconfirmedSummary,
  auditPlanCompletion,
  extractCriticalGroundingIssues,

  // Pacing
  RateLimitScheduler,
  globalRateLimitScheduler,
};

const g = globalThis as Record<string, unknown>;
g.SidekickPipeline = SidekickPipeline;

export default SidekickPipeline;
