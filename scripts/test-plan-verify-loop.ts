import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import {
  decomposeObjectiveDeterministic,
  isMultiStepRequest,
  createPlanLedger,
  insertPrerequisiteSubStep,
  getActiveStep,
  updateStep,
  detectAmbiguousTargets,
  evaluateStepPreconditions,
  checkTargetAmbiguity,
  isActionCompatibleWithPostcondition,
  evaluatePostActionVerification,
  recordStepVerification,
  applyUserClarification,
  auditPlanCompletion,
  extractCriticalGroundingIssues,
} from "../src/planVerifyEngine";
import { validateAndEnforceGrounding } from "../src/groundingEngine";

test("1. Upfront decomposition splits multi-step prompts & locks original steps", () => {
  assert.equal(isMultiStepRequest("hi"), false);
  assert.equal(isMultiStepRequest("scroll down"), false);
  assert.equal(isMultiStepRequest('Search "headphones" and then click Add to Cart'), true);

  const ledger = createPlanLedger('Search "headphones" and then click Add to Cart');
  assert.ok(ledger.steps.length >= 2);
  assert.equal(ledger.steps[0].locked, true);
  assert.deepEqual(ledger.steps[1].dependsOn, ["step_1"]);

  // Attempt to overwrite locked description must be blocked in code
  const tampered = updateStep(ledger, "step_1", { description: "Deleted step" });
  assert.equal(tampered.steps[0].description, ledger.steps[0].description);

  // Prerequisite sub-step can be inserted without removing original locked steps
  const withSub = insertPrerequisiteSubStep(ledger, "step_1", "Dismiss cookie banner");
  assert.equal(withSub.steps.length, ledger.steps.length + 1);
  assert.equal(withSub.steps[0].isSubStep, true);
  assert.equal(withSub.steps[1].locked, true);
  assert.ok(withSub.steps[1].dependsOn.includes(withSub.steps[0].id));
});

test("2. Precondition gate blocks unverified deps, pauses on missing info, allows inline info", () => {
  const ledger = createPlanLedger("Enter my email and submit the form");
  assert.equal(ledger.steps[0].requiresUserInfo, true);

  const pre1 = evaluateStepPreconditions(ledger, ledger.steps[0], { url: "https://example.com" });
  assert.equal(pre1.ok, false);
  assert.equal(pre1.shouldPause, true);
  assert.equal(pre1.reasonCode, "missing_user_info");

  // Dependency gate blocks Step 2 until Step 1 is verified
  const depCheck = evaluateStepPreconditions(ledger, ledger.steps[1], { url: "https://example.com" });
  assert.equal(depCheck.ok, false);
  assert.equal(depCheck.shouldPause, false);

  // Inline email avoids false pause
  const inlineLedger = createPlanLedger('Enter my email "alex@example.com" and click Continue');
  assert.equal(inlineLedger.steps[0].requiresUserInfo, false);
});

test("3. Ambiguity detector pauses when multiple live controls match equally", () => {
  const elements = [
    { id: "b1", label: "Download PDF", tag: "button", visible: true },
    { id: "b2", label: "Download PDF", tag: "button", visible: true },
    { id: "b3", label: "Cancel", tag: "button", visible: true },
  ];
  const amb = detectAmbiguousTargets("download pdf", elements);
  assert.equal(amb.ambiguous, true);
  assert.equal(amb.candidates.length, 2);

  const check = checkTargetAmbiguity("download pdf", elements, []);
  assert.equal(check.ok, false);
  assert.equal(check.shouldPause, true);
  assert.equal(check.reasonCode, "ambiguous_target");

  // Unblocks once user disambiguates
  const resolved = checkTargetAmbiguity("download pdf", elements, [
    { stepId: "step_1", question: "Which?", answer: "Download PDF", skipped: false, timestamp: Date.now() },
  ]);
  assert.equal(resolved.ok, true);
});

test("4. Post-action verifier enforces real outcome checks for CLICK, fallback, TYPE (+Enter), SELECT, NAVIGATE, SCROLL", () => {
  // CLICK no-op (even after DOM fallback!) must NOT verify
  const clickFbFail = evaluatePostActionVerification({
    actionType: "CLICK",
    usedFallback: true,
    preState: { url: "https://a.com", mutationVersion: 1, elementsCount: 5, openModalCount: 0, cartCount: 0 },
    postState: { url: "https://a.com", mutationVersion: 1, elementsCount: 5, openModalCount: 0, cartCount: 0 },
  });
  assert.equal(clickFbFail.verified, false);
  assert.match(clickFbFail.reason, /fallback/i);

  // CLICK intercepted must fail
  const clickInt = evaluatePostActionVerification({
    actionType: "CLICK",
    contentVerifyResult: { success: false, outcome: "intercepted", isIntercepted: true, interceptedBy: "div.modal" },
  });
  assert.equal(clickInt.verified, false);
  assert.equal(clickInt.failureType, "INTERCEPTED");

  // CLICK cart increment verifies
  const clickCart = evaluatePostActionVerification({
    actionType: "CLICK",
    preState: { url: "https://shop.com", cartCount: 0 },
    postState: { url: "https://shop.com", cartCount: 1 },
  });
  assert.equal(clickCart.verified, true);
  assert.equal(clickCart.outcome, "cart_updated");

  // TYPE mismatch fails; native retry readback mismatch still fails; match succeeds
  const typeFail = evaluatePostActionVerification({
    actionType: "TYPE",
    expectedText: "headphones",
    usedFallback: true,
    postState: { inputValue: "wrong" },
  });
  assert.equal(typeFail.verified, false);

  const typeOk = evaluatePostActionVerification({
    actionType: "TYPE",
    expectedText: "headphones",
    usedFallback: true,
    postState: { inputValue: "headphones" },
  });
  assert.equal(typeOk.verified, true);

  // TYPE with pressEnter: text retained without submit effect MUST fail (not silently pass!)
  const enterNoEffect = evaluatePostActionVerification({
    actionType: "TYPE",
    expectedText: "headphones",
    pressEnter: true,
    preState: { url: "https://shop.com", mutationVersion: 2, elementsCount: 10 },
    postState: { url: "https://shop.com", mutationVersion: 2, elementsCount: 10, inputValue: "headphones" },
  });
  assert.equal(enterNoEffect.verified, false);
  assert.equal(enterNoEffect.failureType, "ENTER_NO_EFFECT");

  // TYPE with pressEnter: DOM changed verifies
  const enterDom = evaluatePostActionVerification({
    actionType: "TYPE",
    expectedText: "headphones",
    pressEnter: true,
    preState: { url: "https://shop.com", mutationVersion: 2, elementsCount: 10 },
    postState: { url: "https://shop.com", mutationVersion: 5, elementsCount: 12 },
  });
  assert.equal(enterDom.verified, true);

  // TYPE on protected sensitive field must NOT claim verified
  const typeBlocked = evaluatePostActionVerification({
    actionType: "TYPE",
    expectedText: "secret",
    contentVerifyResult: { blocked: true },
  });
  assert.equal(typeBlocked.verified, false);
  assert.equal(typeBlocked.failureType, "SENSITIVE_READBACK_BLOCKED");

  // SELECT match & mismatch
  assert.equal(
    evaluatePostActionVerification({
      actionType: "SELECT",
      expectedOption: "Express Shipping",
      postState: { selectedValue: "express", selectedLabel: "Express Shipping" },
    }).verified,
    true
  );
  assert.equal(
    evaluatePostActionVerification({
      actionType: "SELECT",
      expectedOption: "Express Shipping",
      postState: { selectedValue: "std", selectedLabel: "Standard" },
    }).verified,
    false
  );

  // NAVIGATE URL change vs unchanged
  assert.equal(
    evaluatePostActionVerification({
      actionType: "NAVIGATE",
      preState: { url: "https://a.com" },
      postState: { url: "https://b.com" },
    }).verified,
    true
  );
  assert.equal(
    evaluatePostActionVerification({
      actionType: "NAVIGATE",
      preState: { url: "https://a.com" },
      postState: { url: "https://a.com" },
    }).verified,
    false
  );

  // SCROLL moved vs wrong direction vs boundary vs stuck
  assert.equal(
    evaluatePostActionVerification({
      actionType: "SCROLL",
      expectedDirection: "down",
      preState: { scrollY: 0 },
      postState: { scrollY: 500 },
    }).verified,
    true
  );
  assert.equal(
    evaluatePostActionVerification({
      actionType: "SCROLL",
      expectedDirection: "down",
      preState: { scrollY: 500 },
      postState: { scrollY: 100 },
    }).verified,
    false
  );
  assert.equal(
    evaluatePostActionVerification({
      actionType: "SCROLL",
      expectedDirection: "down",
      preState: { scrollY: 1600 },
      postState: { scrollY: 1600, atScrollBoundary: true },
    }).verified,
    true
  );
  assert.equal(
    evaluatePostActionVerification({
      actionType: "SCROLL",
      expectedDirection: "down",
      preState: { scrollY: 200 },
      postState: { scrollY: 200, atScrollBoundary: false },
    }).verified,
    false
  );

  // KEY_PRESS / HOVER / DRAG_AND_DROP with no DOM mutation MUST fail
  assert.equal(
    evaluatePostActionVerification({
      actionType: "KEY_PRESS",
      preState: { url: "https://a.com", mutationVersion: 1, elementsCount: 5, scrollY: 0 },
      postState: { url: "https://a.com", mutationVersion: 1, elementsCount: 5, scrollY: 0 },
    }).verified,
    false
  );
  assert.equal(
    evaluatePostActionVerification({
      actionType: "DRAG_AND_DROP",
      preState: { url: "https://a.com", mutationVersion: 1, elementsCount: 5 },
      postState: { url: "https://a.com", mutationVersion: 3, elementsCount: 5 },
    }).verified,
    true
  );
});

test("5. Double verification failure auto-pauses; user reply resets & resumes; skip records unconfirmed", () => {
  let ledger = createPlanLedger("Click Save and then click Publish");
  const failRes = { verified: false, outcome: "no_op", reason: "No DOM change", evidence: "", failureType: "NO_STATE_CHANGE" };

  // 1st failure retries (no pause yet)
  const r1 = recordStepVerification(ledger, "step_1", failRes);
  assert.equal(r1.shouldPause, false);
  assert.equal(r1.ledger.steps[0].attempts, 1);

  // 2nd failure auto-pauses with PendingQuestion
  const r2 = recordStepVerification(r1.ledger, "step_1", failRes);
  assert.equal(r2.shouldPause, true);
  assert.equal(r2.question?.reasonCode, "verify_failed_twice");
  assert.equal(r2.ledger.steps[0].status, "needs_user");

  // Reply resets blocked step and resumes cleanly
  const resumed = applyUserClarification(r2.ledger, "Use top Save button", false);
  assert.equal(resumed.pendingQuestion, null);
  assert.equal(resumed.steps[0].attempts, 0);
  assert.equal(resumed.steps[0].status, "pending");
  assert.equal(resumed.userClarifications.length, 1);

  // Skip marks step unconfirmed and advances active pointer to step_2
  const pausedAgain = recordStepVerification(
    recordStepVerification(resumed, "step_1", failRes).ledger,
    "step_1",
    failRes
  ).ledger;
  const skipped = applyUserClarification(pausedAgain, "", true);
  assert.equal(skipped.steps[0].status, "unconfirmed");
  assert.equal(getActiveStep(skipped)?.id, "step_2");
});

test("6. Completion audit blocks premature FINISH & reports unconfirmed items when exhausted", () => {
  let ledger = createPlanLedger("Scroll down and then click Export");
  // Attempt to finish immediately — MUST reject
  const premature = auditPlanCompletion(ledger);
  assert.equal(premature.canFinish, false);
  assert.match(premature.rejectionReason || "", /Unverified step/i);

  // Verify step 1, leave step 2 unconfirmed
  ledger = updateStep(ledger, "step_1", { status: "verified", evidence: "scrollY=500" });
  ledger = updateStep(ledger, "step_2", { status: "unconfirmed", verificationReason: "Export button missing." });

  const done = auditPlanCompletion(ledger);
  assert.equal(done.canFinish, true);
  assert.equal(done.allRequestedVerified, false);
  assert.equal(done.verifiedSteps.length, 1);
  assert.equal(done.unconfirmedSteps.length, 1);
  assert.match(done.unconfirmedSummaryText, /Could not confirm:/);
  assert.match(done.unconfirmedSummaryText, /Export button missing\./);
});

test("7. Fixed grounding critic contract emits severity='critical' on issuesDetected & issues", () => {
  const source = "Model Alpha achieved 92% accuracy on Dataset X in 2024.";
  const payload = {
    paragraphs: [
      {
        text: "Model Alpha achieved 99% accuracy because it doubled memory bandwidth.",
        citations: [{ quote: "achieved 99% accuracy", label: "Fake" }],
      },
    ],
  };
  const { auditReport } = validateAndEnforceGrounding(payload as any, source);
  assert.ok(auditReport.issuesDetected.length > 0);
  assert.ok(auditReport.issuesDetected.every((i) => i.severity === "critical"));
  assert.equal(auditReport.issues?.length, auditReport.issuesDetected.length);

  const critical = extractCriticalGroundingIssues(auditReport);
  assert.ok(critical.length > 0);

  // Backward-compatible with legacy issuesDetected-without-severity reports
  const legacyCritical = extractCriticalGroundingIssues({
    issuesDetected: [{ type: "unsupported-claim", description: "Missing quote" }],
  });
  assert.equal(legacyCritical.length, 1);
  assert.equal(legacyCritical[0].severity, "critical");
});

test("8. MV3 pipeline.bundle.js parity check in isolated sandbox", () => {
  const bundlePath = path.resolve(process.cwd(), "public/agents/pipeline.bundle.js");
  assert.ok(fs.existsSync(bundlePath), "pipeline.bundle.js must exist");
  const code = fs.readFileSync(bundlePath, "utf8");
  const ctx: any = { console, Math, Date, JSON, RegExp, Object, Array, Set, Map, Number, String, Boolean };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);

  const P = ctx.SidekickPipeline;
  assert.ok(P, "SidekickPipeline must be exposed on globalThis");
  for (const fn of [
    "decomposeObjectiveDeterministic",
    "isMultiStepRequest",
    "createPlanLedger",
    "evaluateStepPreconditions",
    "isActionCompatibleWithPostcondition",
    "evaluatePostActionVerification",
    "recordStepVerification",
    "applyUserClarification",
    "auditPlanCompletion",
    "extractCriticalGroundingIssues",
  ]) {
    assert.equal(typeof P[fn], "function", `Missing ${fn} on bundled SidekickPipeline`);
  }

  // Verify bundled engine enforces the exact same premature FINISH rejection
  const bLedger = P.createPlanLedger("Scroll down and then click Next");
  const bAudit = P.auditPlanCompletion(bLedger);
  assert.equal(bAudit.canFinish, false);
});

test("9. Helper actions (SCROLL/HOVER) never prematurely verify CLICK/TYPE/SELECT steps", () => {
  assert.equal(isActionCompatibleWithPostcondition("SCROLL", { type: "dom_mutated" }), false);
  assert.equal(isActionCompatibleWithPostcondition("HOVER", { type: "dom_mutated" }), false);
  assert.equal(isActionCompatibleWithPostcondition("SCROLL", { type: "dropdown_selected" }), false);
  assert.equal(isActionCompatibleWithPostcondition("SCROLL", { type: "text_value" }), false);
  assert.equal(isActionCompatibleWithPostcondition("SCROLL", { type: "scroll_changed" }), true);
  assert.equal(isActionCompatibleWithPostcondition("CLICK", { type: "dom_mutated" }), true);

  let ledger = createPlanLedger("Click Submit Order");
  const helperVerify = evaluatePostActionVerification({
    actionType: "SCROLL",
    expectedDirection: "down",
    expectedPostcondition: ledger.steps[0].expectedPostcondition,
    preState: { scrollY: 0 },
    postState: { scrollY: 420 },
  });
  assert.equal(helperVerify.verified, true);
  assert.equal(helperVerify.isHelperAction, true);
  assert.equal(helperVerify.satisfiesExpectedPostcondition, false);

  const rec = recordStepVerification(ledger, "step_1", helperVerify, { pauseOnDoubleFail: true, actionType: "SCROLL" });
  assert.equal(rec.shouldPause, false);
  assert.notEqual(rec.ledger.steps[0].status, "verified");
  assert.equal(rec.ledger.steps[0].attempts, 0);
});

test("10. Answering clarification on Step 1 never unlocks Step 2 missing-info gate", () => {
  let ledger = createPlanLedger("Click Continue and then enter my email");
  // Step 1 answered with a user clarification
  ledger = {
    ...ledger,
    userClarifications: [
      { stepId: "step_1", question: "Which Continue?", answer: "Top Continue button", skipped: false, timestamp: Date.now() },
    ],
    steps: ledger.steps.map((s) => (s.id === "step_1" ? { ...s, status: "verified" as const } : s)),
  };

  assert.equal(ledger.steps[1].requiresUserInfo, true);
  const pre2 = evaluateStepPreconditions(ledger, ledger.steps[1], { url: "https://example.com" });
  assert.equal(pre2.ok, false);
  assert.equal(pre2.shouldPause, true);
  assert.equal(pre2.reasonCode, "missing_user_info");

  // Answering specifically for step_2 unblocks it
  const ledgerWithStep2Answer = {
    ...ledger,
    userClarifications: [
      ...ledger.userClarifications,
      { stepId: "step_2", question: "Email?", answer: "alex@example.com", skipped: false, timestamp: Date.now() },
    ],
  };
  const pre2After = evaluateStepPreconditions(ledgerWithStep2Answer, ledgerWithStep2Answer.steps[1], { url: "https://example.com" });
  assert.equal(pre2After.ok, true);
});

test("11. Repeated occluded CLICKs and thrown TYPE retries increment attempts & pause on 2nd failure", () => {
  let clickLedger = createPlanLedger("Click Save");
  const occRes = evaluatePostActionVerification({
    actionType: "CLICK",
    expectedPostcondition: clickLedger.steps[0].expectedPostcondition,
    contentVerifyResult: { success: false, outcome: "intercepted", isIntercepted: true, interceptedBy: "div.modal" },
  });
  const c1 = recordStepVerification(clickLedger, "step_1", occRes, { pauseOnDoubleFail: true, actionType: "CLICK" });
  assert.equal(c1.shouldPause, false);
  assert.equal(c1.ledger.steps[0].attempts, 1);

  const c2 = recordStepVerification(c1.ledger, "step_1", occRes, { pauseOnDoubleFail: true, actionType: "CLICK" });
  assert.equal(c2.shouldPause, true);
  assert.equal(c2.ledger.steps[0].status, "needs_user");

  let typeLedger = createPlanLedger('Type "hello" in Search');
  const tFail1 = evaluatePostActionVerification({
    actionType: "TYPE",
    expectedText: "hello",
    expectedPostcondition: typeLedger.steps[0].expectedPostcondition,
    postState: { inputValue: "" },
  });
  const tr1 = recordStepVerification(typeLedger, "step_1", tFail1, { pauseOnDoubleFail: true, actionType: "TYPE" });
  assert.equal(tr1.shouldPause, false);

  const tThrow2 = evaluatePostActionVerification({
    actionType: "TYPE",
    expectedText: "hello",
    usedFallback: true,
    expectedPostcondition: tr1.ledger.steps[0].expectedPostcondition,
    contentVerifyResult: { success: false, outcome: "type_retry_error", reason: "Element detached" },
  });
  const tr2 = recordStepVerification(tr1.ledger, "step_1", tThrow2, { pauseOnDoubleFail: true, actionType: "TYPE" });
  assert.equal(tr2.shouldPause, true);
  assert.equal(tr2.ledger.steps[0].attempts, 2);
});

test("12. TYPE readBack merges cleanly when postState lacks inputValue & finishRejections persists across JSON round-trip", () => {
  // Simulate approved TYPE where postState exists (mutationVersion) but inputValue was omitted
  const postStateFromDom = { url: "https://shop.com", mutationVersion: 4 };
  const readBack = { success: true, value: "express note" };
  const mergedPost = { ...postStateFromDom, inputValue: readBack.success ? readBack.value : undefined };
  const mergedVerify = evaluatePostActionVerification({
    actionType: "TYPE",
    expectedText: "express note",
    preState: { url: "https://shop.com", mutationVersion: 3 },
    postState: mergedPost,
    contentVerifyResult: { value: readBack.value },
  });
  assert.equal(mergedVerify.verified, true);
  assert.equal(mergedVerify.outcome, "text_verified");

  // finishRejections persists across session serialization
  const ledger = { ...createPlanLedger("Scroll down and then click Export"), finishRejections: 2 };
  const restored = JSON.parse(JSON.stringify(ledger));
  assert.equal(restored.finishRejections, 2);
  const finalAudit = auditPlanCompletion(restored);
  assert.equal(finalAudit.canFinish, true);
  assert.equal(finalAudit.allRequestedVerified, false);
  assert.match(finalAudit.unconfirmedSummaryText, /Could not confirm:/);
});
