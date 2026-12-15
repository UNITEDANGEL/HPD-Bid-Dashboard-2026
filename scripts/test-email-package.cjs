const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const source = fs.readFileSync('lib/email-package.ts', 'utf8');
let compact = 'data:image/jpeg;base64,small';
const context = { exports: {}, require: () => ({ compactImageDataUrl: async (url, side) => typeof compact === 'function' ? compact(side) : compact,
  dataUrlByteLength: value => (/size:(\d+)/.test(value) ? Number(value.match(/size:(\d+)/)[1]) : value.includes('small') ? 10 : 100) }) };
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, context);
const { assertEmailPackageSize, emailMediaCopies, fitEmailVideos, emailPhotoBudget } = context.exports;
(async () => {
  assertEmailPackageSize(18000000);
  for (const size of [18000001, 25000000, NaN, 0, -1]) assert.throws(() => assertEmailPackageSize(size));
  const rows = [{ name: 'before.png', mediaType: 'image', dataUrl: 'original', type: 'image/png' }, { name: 'after.mp4', mediaType: 'video', dataUrl: 'original-video' }];
  const result = await emailMediaCopies(rows);
  assert.equal(result[0].name, 'before.jpg');
  assert.equal(result[0].size, 10);
  assert.equal(result[1].dataUrl, 'original-video');
  assert.equal(rows[0].dataUrl, 'original');
  compact = 'original';
  assert.equal((await emailMediaCopies(rows))[0].dataUrl, 'original');
  // Photos use the best quality that fits the email: few photos stay sharp, many step down.
  compact = side => `data:image/jpeg;size:${side * 1000}`;
  const big = [{ name: 'b1.jpg', mediaType: 'image', dataUrl: 'size:99999999' }];
  assert.equal((await emailMediaCopies(big, 10000000))[0].dataUrl, 'data:image/jpeg;size:4032000', 'one photo goes at full quality');
  assert.equal((await emailMediaCopies(big, 2000000))[0].dataUrl, 'data:image/jpeg;size:1800000', 'steps down until it fits');
  assert.equal(emailPhotoBudget(big), 16000000);
  assert.equal(emailPhotoBudget([...big, { mediaType: 'video' }]), 8000000, 'photos leave room for videos');
  // 📧 15 Dec (owner: "if the worker takes 4 before and 4 after images and 2 before videos and 2 after videos, they should
  // all fit, automatically"): photos are now saved sharper (3000 px), so the email steps them down by itself and the
  // videos share what is left; all 12 go, and the package stays under the 18 MB (= 25 MB email) limit.
  compact = side => `data:image/jpeg;size:${Math.round(3000000 * (side / 4032) ** 2)}`;
  const eightPhotos = Array.from({ length: 8 }, (_, i) => ({ name: `p${i}.jpg`, mediaType: 'image', dataUrl: 'size:3200000' }));
  const fourVideos = Array.from({ length: 4 }, (_, i) => ({ name: `v${i}.mp4`, mediaType: 'video', dataUrl: 'size:25000000' }));
  const mix = [...eightPhotos, ...fourVideos];
  const photoCopies = await emailMediaCopies(mix);
  const photoBytes = photoCopies.filter(r => r.mediaType === 'image').reduce((n, r) => n + Number(r.dataUrl.match(/size:(\d+)/)[1]), 0);
  assert.ok(photoBytes <= emailPhotoBudget(mix), `8 photos stepped down to fit (${photoBytes})`);
  const docs = 1500000; // affidavit, invoice, before/after PDF
  const fitted = await fitEmailVideos(photoCopies, docs, () => {}, async (row, budget) => ({ ...row, dataUrl: `size:${budget}` }));
  const total = fitted.reduce((n, r) => n + Number(r.dataUrl.match(/size:(\d+)/)[1]), docs);
  assert.equal(fitted.length, 12, 'all 8 photos and 4 videos are in the email');
  assert.ok(!fitted.leftOut, 'no video left out');
  assert.ok(total <= 18000000, `whole package fits: ${total}`);
  assertEmailPackageSize(total);
  compact = 'original';
  let calls = 0;
  await fitEmailVideos(rows, 0, () => {}, async () => { calls++; });
  assert.equal(calls, 0, 'No compression when it already fits');
  const large = [{ name: 'before.mp4', mediaType: 'video', dataUrl: 'size:20000000' }, { name: 'after.mp4', mediaType: 'video', dataUrl: 'size:10000000' }];
  const reduced = await fitEmailVideos(large, 1000000, () => {}, async (row, budget) => ({ ...row, dataUrl: `size:${budget}` }));
  assert.equal(reduced.length, 2);
  assert.equal(large[0].dataUrl, 'size:20000000');
  // 1 Dec (ER09330): a video that stays too big or can't be shrunk is left out of the email copy, the package still goes.
  const tooBig = await fitEmailVideos(large, 1000000, () => {}, async row => row);
  assert.equal(tooBig.filter(r => r.mediaType === 'video').length, 0); assert.ok(tooBig.leftOut && tooBig.leftOut.length > 0); assert.equal(tooBig.leftOutRows.length, tooBig.leftOut.length); assert.ok(tooBig.leftOutRows.every((r) => r.mediaType === 'video'), 'the left-out videos come back whole, so the page can link their Drive copy');
  // 2 Dec ("it worked but took a lot of time"): a video already in Google Drive is not shrunk at all (it goes as a link).
  let shrunk = 0;
  const linked = await fitEmailVideos(large, 1000000, () => {}, async (row, budget) => { shrunk++; return { ...row, dataUrl: `size:${budget}` }; }, async (row) => row.name === 'before.mp4');
  assert.equal(shrunk, 1, 'only the video not in Drive is shrunk');
  assert.equal(JSON.stringify(linked.leftOut), JSON.stringify(['before.mp4']));
  assert.equal(linked.filter(r => r.mediaType === 'video').length, 1);
  const odd = await fitEmailVideos(large, 1000000, () => {}, async () => { throw new Error('Unsupported codec'); });
  assert.equal(odd.filter(r => r.mediaType === 'video').length, 0); assert.equal(odd.leftOut.length, tooBig.leftOut.length);
  // 2 Dec: a left-out video not in Drive yet is put there during packaging, and its link goes in the email.
  const paper = fs.readFileSync('app/paperwork/page.tsx', 'utf8');
  assert.match(paper, /for \(const row of fitted\.leftOutRows[\s\S]{0,600}backupVideoNow\(row\.id\)[\s\S]{0,300}driveVideoLinks\.push/, 'left-out video: Drive upload, then its link');
  assert.match(fs.readFileSync('lib/video-backup.ts', 'utf8'), /export async function backupVideoNow\(id: string, maxMs = 240000/);
  const card = fs.readFileSync('app/field-command/FieldCommandClient.tsx', 'utf8');
  // Upload entries: the Before/After tiles in Media & Documents, plus the guided steps'
  // "Start work" (before) and "Finish work" (after) buttons, plus "+ More before/after", plus "Got in" on a
  // no-access 2nd try -- all open the same picker.
  // + the work order's "Start the work" at the job (6 Nov).
  // + the photo checklist's tiles (one call for all four, 8 Nov).
  // + Before you leave's "Take it now" (24 Nov).
  // + the job card's big next-step button (📷 Before / After photos, 14 Dec).
  assert.equal((card.match(/requestMediaUpload\(/g) || []).length, 11, 'definition + tile handler + 2 guided steps + 2 more-media buttons + got in + work order start + photo checklist + before you leave + next-step button');
  assert.ok(card.includes('{(["before", "after"] as const).map((kind) => {') && card.includes('onClick={() => requestMediaUpload(kind)}'));
  assert.ok(!card.includes('fc-quick-action is-photos'));
  const mediaSource = fs.readFileSync('lib/field-photo-store.ts', 'utf8');
  const mediaAst = ts.createSourceFile('media.ts', mediaSource, ts.ScriptTarget.Latest, true);
  const decodeNode = mediaAst.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'dataUrlToBytes');
  const decodeContext = { exports: {}, window: { atob }, Uint8Array };
  vm.runInNewContext(ts.transpileModule(decodeNode.getText(mediaAst), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, decodeContext);
  assert.deepEqual([...decodeContext.exports.dataUrlToBytes('data:video/webm;codecs=vp8,opus;base64,AQID')], [1,2,3]);
  assert.throws(() => decodeContext.exports.dataUrlToBytes('invalid'));
  const page = fs.readFileSync('app/paperwork/page.tsx', 'utf8');
  const guard = page.indexOf('assertEmailPackageSize(zipBytes.byteLength)');
  assert.ok(guard > 0 && guard < page.indexOf('await saveFieldPacket({', guard));
  console.log('PASS email package boundary, smaller-copy selection, video retention, originals unchanged and pre-save guard');
})().catch(error => { console.error(error); process.exitCode = 1; });
