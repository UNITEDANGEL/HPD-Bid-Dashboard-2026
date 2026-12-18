const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const pdf = require('pdf-lib');
const root = path.resolve(__dirname, '..');
const text = fs.readFileSync(path.join(root, 'app/paperwork/page.tsx'), 'utf8');
const ast = ts.createSourceFile('page.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const declarations = ast.statements.filter(n => (ts.isFunctionDeclaration(n) && n.name?.text !== 'renderPdfFirstPageImage' && !n.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) || ts.isVariableStatement(n)).map(n => n.getText(ast)).join('\n');
const start = text.indexOf('  async function generateAffidavitPdf(');
const end = text.indexOf('  function canSharePackageFiles(', start);
assert.ok(start > 0 && end > start);
const source = ts.transpileModule(declarations + '\n' + text.slice(start, end) + '\nthis.generate = generateCompletePackage;', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
function loadTs(file) {
  const context = { exports: {}, require: name => name.startsWith('.') ? loadTs(path.resolve(path.dirname(file), name + '.ts')) : require(name) };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, context);
  return context.exports;
}
const paperwork = loadTs(path.join(root, 'lib/paperwork.ts'));
const { calendarDay } = loadTs(path.join(root, 'lib/job-priority.ts'));
const noAccess = loadTs(path.join(root, 'lib/no-access.ts'));
const tenantContact = loadTs(path.join(root, 'lib/tenantContact.ts'));
const materials = loadTs(path.join(root, 'lib/invoice-materials.ts'));
const descriptionQuality = loadTs(path.join(root, 'lib/description-quality.ts'));
const oldJobDates = loadTs(path.join(root, 'lib/old-job-dates.ts')); // the old-job date check (20 Oct)
// pdf-lib rejects objects created inside a vm context, so the invoice drawer loads in this realm.
require.extensions['.ts'] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, file);
const { drawInvoicePage } = require(path.join(root, 'lib/invoice-pdf.ts'));
const { signatureBytes } = require(path.join(root, 'lib/signature.ts'));
const { visitRecordText } = require(path.join(root, 'lib/visit-record.ts'));
const { checkPaperwork } = require(path.join(root, 'lib/paperwork-check.ts'));
const bestPhotoLib = require(path.join(root, 'lib/best-photos.ts')); // 📄 30 Nov: room by room, 👍 first
const pairLib = require(path.join(root, 'lib/before-after-pdf.ts')); // 🖼 1 Dec: before / after side by side
const workerOutcomeLib = loadTs(path.join(root, 'lib/worker-outcome.ts')); // 📷 16 Dec: Can't do places
const photoDateLib = require(path.join(root, 'lib/photo-date-match.ts')); // 📅 3 Dec: photos print the affidavit date
const output = path.join(root, 'output/pdf/complete-package-test');
fs.mkdirSync(output, { recursive: true });
// Synthetic packaging fixture only, never uploaded to a real job or Drive.
const imageBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64');
async function run(outcome, awardDate, broken = false, typed = '100') {
  const saved = [], statuses = [], requested = [], forms = [];
  const media = ['before', 'after', 'general'].map((kind, i) => ({ id: `TEST-${i}`, jobId: 'TEST-PACKAGE', kind, mediaType: 'image', evidenceLabel: kind === 'general' ? 'Building exterior' : `${kind} TEST ONLY`, name: `TEST-ONLY-${kind}.png`, type: 'image/png', size: imageBytes.length, capturedAt: '2026-09-15T12:00:00Z', dataUrl: broken && i === 0 ? '' : `data:image/png;base64,${imageBytes.toString('base64')}`, stamped: false }));
  const context = { ...pdf, ...paperwork, ...noAccess, ...tenantContact, ...materials, ...descriptionQuality, drawInvoicePage, checkPaperwork, signatureBytes, visitRecordText, signatureRef: { current: `data:image/png;base64,${imageBytes.toString('base64')}` }, calendarDay, console, Uint8Array, ArrayBuffer, TextEncoder, Date, Buffer, Blob, File, URL,
    ...oldJobDates, correction: null, datesOkKey: '', measuredAll: {}, // 📏 sizes kept with the job (none here)
    emailMediaCopies: async rows => rows,
    affidavitPhotoDays: photoDateLib.affidavitPhotoDays, redatePhotoCopies: async rows => rows, // no canvas here
    photoDateQuestion: photoDateLib.photoDateQuestion, outcomeEvidence: photoDateLib.outcomeEvidence, shortDay: (d) => `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`, chosenPhotoDate: () => 'match', setPhotoDate() {}, // 📅 18 Dec: answered Yes
    bestPhotos: bestPhotoLib.bestPhotos, readGood: () => new Set(), readOnlyGood: () => false, packageLeftOutRef: { current: 0 },
    beforeAfterPairs: pairLib.beforeAfterPairs, readOrder: () => [], beforeAfterPdf: pairLib.beforeAfterPdf, compactImageDataUrl: async (d) => d, cantDoPhotos: pairLib.cantDoPhotos, cantDoLines: pairLib.cantDoLines, skipsFromNote: workerOutcomeLib.skipsFromNote, skipsOf: workerOutcomeLib.skipsOf, loadJobNotes: () => [], // 📷 16 Dec: no Can't do here
    fitEmailVideos: async rows => rows,
    packageBusyRef: { current: false }, setPackageBusy() {},
    assertEmailPackageSize: size => assert.ok(size > 0 && size <= 18000000),
    outcome, selectedId: 'TEST-PACKAGE', selectedJob: { OMO: 'TEST-PACKAGE', AwardDate: awardDate },
    form: { jobId: 'TEST-PACKAGE', address: '100 SAMPLE STREET', borough: 'Queens', location: 'APT 2A', amount: typed, bidAmount: '630', invoiceNo: 'TEST-INVOICE', signer: '', fieldDate: '2026-09-15', workStart: '2026-09-10', workComplete: '2026-09-15', firstAttempt: '2026-09-10', secondAttempt: '2026-09-15', description: 'TEST ONLY - SAMPLE REPAIR', notes: 'TEST ONLY', deniedName: 'SAMPLE PERSON', deniedRelationship: 'TENANT', deniedDescription: 'TEST ONLY', deniedPhone: '', tenantPhone: '', phone1Date: '', phone2Date: '', phoneNote: '', partialReason: 'TEST ONLY', partialWorkDone: 'TEST ONLY', materialsText: '', affidavitReason: 'TEST ONLY' },
    fetch: async url => { requested.push(url); return { ok: true, arrayBuffer: async () => fs.readFileSync(path.join(root, 'public', url)) }; },
    setPdfStatus: value => statuses.push(value), saveFieldPacket: async value => saved.push(value), listFieldEvidence: async () => media,
    bytesToDataUrl: (bytes, mime) => `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`,
    dataUrlToBytes: value => new Uint8Array(Buffer.from(value.split(',')[1], 'base64')),
    renderPdfFirstPageImage: async bytes => ({ imageUrl: '', pageCount: (await pdf.PDFDocument.load(bytes)).getPageCount(), error: 'Headless test: preview rendered separately' }),
    clearPackagePreview() {}, setFullScreenPdfOpen() {}, setIncludePackageMedia() {}, setIncludePackageSignature() {}, setForm(value) { forms.push(value); }, setPackagePreview() {}, setPackagePreviewOpen() {}, setPackageContents() {},
    notaryRef: { current: null }, setNotaryKey() {}, rememberNotary() {}, packageNotaryRef: { current: null }, lastIncludeMediaRef: { current: true },
    pendingCompletePackageRef: { current: null }, lastChargeRef: { current: null }, markPackageGenerated: async () => 'TEST ONLY - no job mutation',
  };
  context.formRef = { current: context.form }; // the form on screen (a build that waited re-reads it, 15 Nov)
  new Function(`with (this) { ${source} }`).call(context);
  await context.generate(true, false);
  // 💵 18 Dec (ER11031): the form still had the bid ($630) when Refused was picked: the invoice charges the $100 service charge.
  if (typed === '630') assert.equal(context.lastChargeRef.current?.amount, outcome === 'work_completed' ? 630 : 100, `charge for ${outcome}`);
  const pendingPackage = context.pendingCompletePackageRef.current;
  if (pendingPackage) {
    const record = pendingPackage.folderEntries.find(entry => entry.section === 'record');
    assert.ok(record && record.path === 'VISIT-RECORD.txt', 'the Drive folder gets the internal visit record');
    assert.match(Buffer.from(record.bytes).toString('utf8'), /^VISIT RECORD \(internal proof/);
    assert.ok(!pendingPackage.completeShareFiles.some(file => /VISIT-RECORD/.test(file.name)), 'the visit record stays out of the share sheet');
  }
  const packet = saved.find(row => row.packetType === 'full_evidence_zip');
  if (!broken && calendarDay(awardDate) === null) {
    assert.equal(packet, undefined);
    assert.ok(statuses.some(value => value.includes('Verify the job award date')));
    console.log(`PASS ${awardDate || 'missing award'}: unsafe affidavit version blocked`);
    return;
  }
  if (broken) {
    assert.equal(packet, undefined);
    assert.ok(statuses.some(value => value.includes('Package stopped')));
    return;
  }
  // Awarded before August 28, 2026: HPD's earlier form (12.2024 Rev. 01.21.2025); from then on, the current one.
  const earlier = calendarDay(awardDate) < calendarDay('2026-08-28');
  const affidavitUrl = requested.find(url => /affidavit/.test(url)) || '';
  assert.ok(earlier ? /-2025\.pdf$/.test(affidavitUrl) : /performed-affidavit\.pdf$/.test(affidavitUrl), `affidavit version for ${awardDate}: ${affidavitUrl}`);
  assert.ok(packet, statuses.join('; '));
  assert.equal(forms.at(-1).workStart, '2026-09-10', 'Photo date must not replace entered start');
  assert.equal(forms.at(-1).workComplete, '2026-09-15');
  const pending = context.pendingCompletePackageRef.current;
  assert.equal(pending.imageCount, 3);
  for (const folder of ['images/before/', 'images/after/', 'images/building/', 'invoice-affidavit-package/']) assert.ok(pending.folderEntries.some(entry => entry.path.startsWith(folder)), folder);
  // 🖼 1 Dec idea 4: one extra PDF with the before and after side by side, in the package and the HPD email files.
  const pairs = pending.folderEntries.find(entry => entry.section === 'pairs');
  assert.ok(pairs && pairs.mimeType === 'application/pdf' && pairs.path === 'BEFORE-AFTER-TEST-PACKAGE.pdf' && Buffer.from(pairs.bytes.slice(0, 5)).toString() === '%PDF-', 'before/after PDF in the package');
  assert.ok(pending.applicationEntries.includes(pairs), 'and in the application files');
  const pdfEntry = pending.folderEntries.find(entry => entry.section === 'pdf');
  const doc = await pdf.PDFDocument.load(pdfEntry.bytes);
  assert.equal(doc.getPageCount(), 3);
  for (const page of doc.getPages()) for (const ref of page.node.Annots()?.asArray() || []) assert.ok(doc.context.lookup(ref), 'No dangling PDF annotation');
  assert.deepEqual(Buffer.from(packet.dataUrl.split(',')[1], 'base64'), Buffer.from(pending.zipBytes));
  const name = `${awardDate}-${outcome}`;
  fs.writeFileSync(path.join(output, `${name}.zip`), pending.zipBytes);
  fs.writeFileSync(path.join(output, `${name}.pdf`), pdfEntry.bytes);
  console.log(`PASS ${name}: ${doc.getPageCount()} pages, 3 fixture media, full ZIP retained; templates: ${requested.join(', ')}`);
}
(async () => {
  for (const awardDate of ['2026-08-27', '2026-08-28']) for (const outcome of ['work_completed', 'partial_work_completed', 'no_access', 'refused_access', 'completed_by_others']) await run(outcome, awardDate);
  for (const o of ['refused_access', 'no_access', 'work_completed']) await run(o, '2026-08-28', false, '630');
  console.log('PASS: a no-work package charges the $100 service charge even when the bid was filled in (ER11031)');
  await run('work_completed', '2026-08-28', true);
  await run('work_completed', '');
  console.log('PASS: unreadable media blocks complete package');
})().catch(error => { console.error(error); process.exitCode = 1; });
