const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const file = ts.createSourceFile('map.tsx', fs.readFileSync('app/field-command/FieldCommandClient.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = new Set(['groupByLocation', 'jobPinHtml', 'shortClock', 'individualPinOffset', 'reservePinLabel']);
const functions = file.statements.filter(s => ts.isFunctionDeclaration(s) && names.has(s.name?.text)).map(s => s.getText(file)).join('\n');
const code = ts.transpileModule(functions, {compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
const reservePinLabel = new Function(code + '\nreturn reservePinLabel;')();
const occupied = [];
assert.equal(reservePinLabel(0,0,occupied),true);
assert.equal(reservePinLabel(20,10,occupied),false);
assert.equal(reservePinLabel(58,0,occupied),false); // 22 Nov: a chip reaches ~66 px right, so 58 px apart still overlaps
assert.equal(reservePinLabel(86,0,occupied),false); // 1 Dec: chips in words ("12 days late") need 112 px
assert.equal(reservePinLabel(112,0,occupied),true);
assert.equal(reservePinLabel(0,44,occupied),false);
assert.equal(reservePinLabel(0,54,occupied),false); // 25 Dec: the tile pin is about 65 px tall
assert.equal(reservePinLabel(0,66,occupied),true);
assert.equal(reservePinLabel(0,0,occupied),false);
assert.equal(occupied.length,3);
const tight = [];
assert.equal(reservePinLabel(0,0,tight,50),true);
assert.equal(reservePinLabel(52,0,tight,50),true, '22 Dec: number pins need only their own width');
assert.equal(reservePinLabel(90,0,tight,50),false);
console.log('PASS: collision-free label reservation, exact duplicates and adjacent labels');
// Stand-ins for the appointment / 2nd-try helpers the pin reads (tested in their own files).
let timing = null, second = null;
const appt = { date: '2026-10-06', start: '14:30', end: '15:30', state: 'confirmed' };
const pinLib = { exports: {} };
new Function('module', 'exports', 'require', ts.transpileModule(fs.readFileSync('lib/map-pins.ts', 'utf8'), {compilerOptions:{target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS}}).outputText)(pinLib, pinLib.exports, () => ({ tradeOf: () => 'Doors & locks' }));
const {groupByLocation, jobPinHtml, individualPinOffset} = new Function('NUMBER_PINS','PIN_WORDS','pinNumber','pinTone','TONE_COLOR','fieldStatusLabel','jobStatus','HARDHAT_ICON_PATH','FLASK_ICON_PATH','STATUS_ICON_PATHS','activeAppointment','appointmentTiming','appointmentLabel','secondTryState',
  code + '\nreturn {groupByLocation, jobPinHtml, individualPinOffset};')(new Set(['awarded','open','pending','partial']), {done:['','DONE'],refused:['','REFUSED'],noaccess:['NO','ACCESS']}, pinLib.exports.pinNumber, pinLib.exports.pinTone, pinLib.exports.TONE_COLOR, () => null, () => '', 'hat', 'flask', {done:'check',refused:'cross',noaccess:'lock',appointment:'cal'},
  (job) => job.Appointment || null, () => timing, () => 'Wed 10/07 · 2:30–3:30 PM', () => second);
assert.deepEqual(individualPinOffset(0,1), {x:0,y:0});
for (const count of [2,3,4,10,30]) {
  const offsets = Array.from({length:count}, (_,i)=>individualPinOffset(i,count));
  assert.equal(new Set(offsets.map(p=>`${p.x}|${p.y}`)).size,count);
  for (let i=0;i<count;i++) for(let j=i+1;j<count;j++) {
    assert.ok(Math.abs(offsets[i].x-offsets[j].x)>=54 || Math.abs(offsets[i].y-offsets[j].y)>=40);
  }
}
const a = {job:{OMO:'A'}, lat:40.7, lng:-73.9};
const b = {job:{OMO:'B'}, lat:40.700001, lng:-73.9};
const c = {...a, job:{OMO:'C'}};
const grouped = groupByLocation([a,b,c]);
assert.equal(grouped.length,2);
assert.deepEqual(grouped[0].jobs.map(j=>j.OMO), ['A','C']);
assert.equal(grouped[0].lat,a.lat);
const open = (days) => jobPinHtml({}, { key: 'awarded', color: '#2563eb' }, { days, pending: true }, 0);
assert.match(open(150), /fc-pin is-awarded is-tone-late is-late/);
assert.match(open(150), /data-days="-150">150<i>LATE<\/i>/, 'the days late are the pin');
assert.doesNotMatch(open(150), /fc-pin-chip/, 'no words beside it');
assert.match(open(150), /--pin:#dc2626/, 'red over 30 days late');
assert.match(open(8), /--pin:#ea580c/, 'orange late');
assert.match(open(-4), /is-tone-soon is-upcoming" style="--pin:#facc15"[^]*>4<i>LEFT</, 'yellow due within a week');
assert.match(open(-21), /--pin:#2563eb[^]*>21<i>LEFT</, 'blue on time');
assert.match(jobPinHtml({}, { key: 'awarded', color: '#2563eb' }, { days: null, pending: false }, 0), />hat</, 'no date yet: the toolbox');
assert.match(jobPinHtml({}, { key: 'awarded', color: '#2563eb' }, { days: null, pending: false }, 0, 'sent'), />check<[^]*<i>SENT</, 'finished: a check and SENT');
assert.match(jobPinHtml({}, { key: 'refused', color: '#111827' }, { days: 20, pending: true }, 0), /--pin:#111827[^]*>cross<[^]*>20<i>LATE</, 'refused keeps its X and color and says its days');
assert.match(jobPinHtml({}, { key: 'awarded', color: '#2563eb' }, { days: 3, pending: true }, 0, '', 'door'), /<svg[^>]*>door<[^]*>3<i>LATE</);
assert.match(jobPinHtml({}, { key: 'refused', color: '#111827' }, { days: null, pending: false }, 0), /<i>REFUSED</, 'every pin has a word');
assert.match(open(12), /is-overdue/);
assert.match(open(0), />DUE<i>TODAY</);
assert.match(open(-7), />7<i>LEFT</);
assert.doesNotMatch(jobPinHtml({}, { key: 'done', color: '#16a34a' }, { days: null, pending: false }, 2), /fc-pin-chip/, 'finished work has no chip');
assert.match(jobPinHtml({}, { key: 'done', color: '#16a34a' }, { days: null, pending: false }, 2), /fc-pin-visits">2</);
// Appointments: the time today; a countdown and a glow within 2 hours; nothing once it's over.
const booked = { Appointment: appt };
timing = { today: true, soon: false, past: false, startsIn: 300, days: 0 };
assert.match(jobPinHtml(booked, { key: 'appointment', color: '#d97706' }, { days: 3, pending: true }, 0), /is-appointment is-today[^]*>2:30p<i>TODAY</);
timing = { today: true, soon: true, past: false, startsIn: 45, days: 0 };
assert.match(jobPinHtml(booked, { key: 'appointment', color: '#d97706' }, { days: 3, pending: true }, 0), /is-soon[^]*>45m<i>SOON</);
timing = { today: true, soon: true, past: false, startsIn: -10, days: 0 };
assert.match(jobPinHtml(booked, { key: 'appointment', color: '#d97706' }, { days: 3, pending: true }, 0), />NOW<i>APPT</);
timing = { today: false, soon: false, past: false, startsIn: 1500, days: 1 };
assert.match(jobPinHtml(booked, { key: 'appointment', color: '#d97706' }, { days: 3, pending: true }, 0), />2:30p<i>TMRW</);
timing = { today: false, soon: false, past: true, startsIn: -200, days: 0 };
assert.doesNotMatch(jobPinHtml(booked, { key: 'appointment', color: '#d97706' }, { days: null, pending: false }, 0), /is-soon|is-today/);
// No access: "2nd try" once the 2nd try is due.
second = { due: true };
// The test job: purple flask pin tagged TEST, whatever its status.
assert.match(jobPinHtml({ IsTestJob: true }, { key: 'done', color: '#16a34a' }, { days: 3, pending: true }, 1), /is-test" style="--pin:#7c3aed"><span class="fc-pin-head"><svg[^>]*>flask<[^]*<i>TEST</);
assert.doesNotMatch(jobPinHtml({}, { key: 'awarded', color: '#2563eb' }, { days: 3, pending: true }, 0), /is-test|TEST/);
assert.match(jobPinHtml({}, { key: 'noaccess', color: '#6b7280' }, { days: 20, pending: true }, 1), /is-due[^]*>2nd<i>TRY</);
second = { due: false };
assert.doesNotMatch(jobPinHtml({}, { key: 'noaccess', color: '#6b7280' }, { days: null, pending: false }, 1), /2nd<i>TRY/);
console.log('PASS: exact-location grouping, distinct nearby jobs, big-number pins colored by how late, appointment times and countdowns, 2nd-try and visit badges');
