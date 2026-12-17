const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const source = ts.transpileModule(fs.readFileSync(require.resolve('../lib/field-next-action.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const mod = { exports: {} };
new Function('exports', 'module', source)(mod.exports, mod);
const { nextFieldAction: next, paperworkReviewHref, fieldOutcomePatch, FIELD_OUTCOMES } = mod.exports;
const none = { before: 0, after: 0 };
const { arrivalVisitPatch, suggestedPhotoKind } = mod.exports;
const arrival = arrivalVisitPatch('2026-09-23T16:00:00Z');
assert.equal(arrival.FieldArrivedAt, arrival.VisitStartedAt);
assert.equal(arrival.ActualWorkStartDate, undefined);
assert.equal(arrival.ActualWorkCompletionDate, undefined);
assert.equal(arrival.WorkflowStatus, undefined);
assert.equal(next({ arrived: arrival.FieldArrivedAt, visit: arrival.VisitStartedAt }, none).key, 'before');
assert.equal(suggestedPhotoKind({}), 'before');
assert.equal(suggestedPhotoKind({ work: 'saved' }), 'after');
assert.equal(next({}, none).key, 'arrived');
assert.equal(next({ arrived: 'saved' }, none).key, 'visit');
assert.equal(next({ arrived: 'saved', visit: 'saved' }, none).key, 'before');
assert.equal(next({ arrived: 'saved', visit: 'saved' }, { before: 1, after: 0 }).key, 'after', 'before photos lead straight to after photos (no Start work step)');
assert.equal(next({ arrived: 'saved', visit: 'saved', work: 'saved' }, none).key, 'after');
assert.equal(next({ arrived: 'saved', visit: 'saved', work: 'saved' }, { before: 1, after: 1 }).key, 'record');
for (const status of ['Refused Access', 'No Access', 'Work Completed', 'Partial Work', 'Completed by others']) assert.equal(next({ status }, none).key, 'review');
assert.equal(next({ status: 'Appointment requested' }, none).key, 'record');
for (const media of [true, false]) {
  const url = new URL(paperworkReviewHref('TEST 1', media), 'https://example.test');
  assert.equal(url.searchParams.get('job'), 'TEST 1');
  assert.equal(url.searchParams.get('media'), media ? 'all' : 'none');
  for (const key of ['auto','fieldStatus','outcome','workCompletedAt','refusedAt','noAccessAt']) assert.equal(url.searchParams.has(key), false);
}
const job = { FieldVisitHistory: [{ note: 'Earlier visit' }] };
for (const outcome of Object.keys(FIELD_OUTCOMES)) {
  const patch = fieldOutcomePatch(job, outcome, 'Sample note', '2026-09-23T16:00:00Z');
  assert.equal(patch.FieldOutcome, outcome);
  assert.equal(patch.FieldVisitHistory.length, 2);
  assert.equal(patch.ArchivedFromMap, undefined);
  assert.equal(patch.ActualWorkCompletionDate !== undefined, outcome === 'WORK_COMPLETED');
}
assert.equal(job.FieldVisitHistory.length, 1);
assert.equal(fieldOutcomePatch(job, '', 'Note only', '2026-09-23T16:00:00Z').FieldOutcome, undefined);
assert.throws(() => fieldOutcomePatch(job, '', '', '2026-09-23T16:00:00Z'));
assert.throws(() => fieldOutcomePatch(job, 'INVALID', '', '2026-09-23T16:00:00Z'));
assert.equal(fieldOutcomePatch({ NoAccessFirstAttemptAt: 'previous' }, 'NO_ACCESS_1_WAITING_72H', '', '2026-09-23T16:00:00Z').NoAccessFirstAttemptAt, undefined);
console.log('PASS: guided steps, six outcomes, append-only visit history, no inferred completion/archival, review-only links');
assert.equal(next({}, { before: 1, after: 1 }).key, 'record');
for (const outcome of Object.keys(FIELD_OUTCOMES).filter(value => value !== 'APPOINTMENT_REQUESTED')) {
  const link = new URL(mod.exports.paperworkGenerateHref('TEST 1', outcome), 'https://example.test');
  assert.equal(link.searchParams.get('auto'), 'package');
  assert.equal(link.searchParams.has('signature'), false, 'job card packages are signed; the unsigned print copy is made on approve');
  assert.notEqual(link.searchParams.get('outcome'), 'pending');
}
assert.throws(() => mod.exports.paperworkGenerateHref('TEST', 'APPOINTMENT_REQUESTED'));
assert.equal(new URL(mod.exports.paperworkNextHref('TEST 1', 'WORK_COMPLETED'), 'https://example.test').searchParams.get('auto'), 'package');
assert.equal(new URL(mod.exports.paperworkNextHref('TEST 1', ''), 'https://example.test').searchParams.has('auto'), false);
const page = fs.readFileSync('app/paperwork/page.tsx', 'utf8');
const start = page.indexOf('  async function markPackageGenerated(');
const end = page.indexOf('  async function generateAffidavitPdf(', start);
const marker = ts.transpileModule(page.slice(start, end) + '\nthis.mark = markPackageGenerated;', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const patches = [];
const context = { outcome: 'no_access', form: { firstAttempt: '12/03/2026', secondAttempt: '12/08/2026', phone1Date: '12/03/2026', phone2Date: '12/08/2026' }, saveLocalPackageOverride: (id, patch) => patches.push(patch), HPD_STATUS_WORKER_URL: 'https://test.invalid', fetch: async () => ({ok:true}), lastChargeRef: { current: null }, flushOverrideOutbox: async () => ({ waiting: 0 }), clearDraft: () => {} };
new Function(`with(this) { ${marker} }`).call(context);
(async () => {
  await context.mark('TEST');
  assert.equal(patches[0].ArchivedFromMap, undefined);
  assert.equal(patches[0].PackageReviewStatus, 'Pending review');
  await context.mark('TEST', true);
  assert.equal(patches[1].ArchivedFromMap, undefined, 'approval keeps the job on the map; archiving is a separate step');
  assert.ok(patches[1].PackageApprovedAt);
  assert.equal(patches[1].PackageReviewStatus, 'Approved');
  assert.equal(JSON.parse(patches[1].AffidavitDates).attempt2, '12/08/2026', 'the affidavit dates go on the job (17 Dec)');
  // The invoice charge built for this job is saved with the package (field stats count it); not for another job.
  assert.equal(patches[1].PackageChargeAmount, undefined);
  context.lastChargeRef.current = { jobId: 'TEST', amount: 125 };
  await context.mark('TEST', true);
  assert.equal(patches[2].PackageChargeAmount, '125.00');
  await context.mark('OTHER', true);
  assert.equal(patches[3].PackageChargeAmount, undefined);
  assert.ok(!page.includes('else if (shouldAutoGeneratePackage) nextOutcome = "work_completed"'));
  console.log('PASS: signed outcome package flow; approval does not archive');
})().catch(error => { console.error(error); process.exitCode=1; });

// No access: the 2nd try waits 3 calendar days (72 hours) after the 1st, then readies the affidavit.
{
  const { secondTryState } = mod.exports;
  const first = fieldOutcomePatch({}, 'NO_ACCESS_1_WAITING_72H', '', '2026-10-05T14:00:00Z');
  assert.equal(first.status, 'No Access 1st - Waiting 72h');
  const job = { ...first };
  const waiting = secondTryState(job, new Date('2026-10-07T20:00:00Z'));
  assert.equal(waiting.dueDay, '2026-10-08');
  assert.equal(waiting.due, false);
  assert.equal(waiting.dueLabel, 'Thu 10/08');
  assert.throws(() => fieldOutcomePatch(job, 'NO_ACCESS_1_WAITING_72H', '', '2026-10-07T20:00:00Z'), /2nd no-access try counts from Thu 10\/08/);
  assert.equal(secondTryState(job, new Date('2026-10-08T13:00:00Z')).due, true);
  const second = fieldOutcomePatch(job, 'NO_ACCESS_1_WAITING_72H', '', '2026-10-08T13:00:00Z');
  assert.equal(second.NoAccessSecondAttemptAt, '2026-10-08T13:00:00Z');
  assert.equal(second.NoAccessFirstAttemptAt, undefined, 'the 1st try is kept');
  assert.equal(second.status, 'No Access 2nd - Ready for affidavit');
  assert.equal(secondTryState({ ...job, ...second }), null, 'no longer waiting');
  assert.equal(secondTryState({ FieldOutcome: 'WORK_COMPLETED', NoAccessFirstAttemptAt: '2026-10-05T14:00:00Z' }), null);
}
console.log('no-access 2nd try rules ok');
