const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const tx=(s)=>ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText;
// lib/locate (3 Dec, iPhone): precise first, then the normal location; blocked = where to switch it on.
const lib=(nav)=>{const m={exports:{}};new Function('module','exports','navigator',tx(fs.readFileSync('lib/locate.ts','utf8')))(m,m.exports,nav);return m.exports;};
const source=fs.readFileSync('app/map/PlanMyDayDrawer.tsx','utf8');
const code=tx(source.slice(source.indexOf('async function getOrigin('),source.indexOf('function rankJobs(')).replace(/^export /gm,''));
const origin=nav=>{const L=lib(nav);return new Function('BASE_POINT','getLocation','locateHelp',code+';return getOrigin;')({lat:40.69,lng:-73.83},(o)=>L.getLocation(o,nav.geolocation),(k)=>L.locateHelp(k,nav.userAgent||''));};
const IPHONE='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/120 Mobile/15E148';
(async()=>{
assert.equal((await origin({})('office')).label,'Richmond Hill office');
await assert.rejects(origin({})('current_location'),/can't share its location/);
// Blocked on an iPhone in Chrome: says where in Settings, asked only once.
let asks=0;
await assert.rejects(origin({userAgent:IPHONE,geolocation:{getCurrentPosition(ok,fail){asks++;fail({code:1});}}})('current_location'),/Could not get your location\. Location is off.*Settings › Privacy & Security › Location Services.*Chrome › While Using the App/);
assert.equal(asks,1,'a no is not asked twice');
// GPS times out (iPhone indoors): the normal location is used.
const seen=[];
const r2=await origin({userAgent:IPHONE,geolocation:{getCurrentPosition(ok,fail,o){seen.push(o.enableHighAccuracy);if(o.enableHighAccuracy)fail({code:3});else ok({coords:{latitude:40.71,longitude:-73.95,accuracy:65}});}}})('current_location');
assert.deepEqual(seen,[true,false]);assert.deepEqual(r2.point,{lat:40.71,lng:-73.95});
const result=await origin({geolocation:{getCurrentPosition(ok,fail,options){assert.equal(options.maximumAge,30000);assert.equal(options.enableHighAccuracy,true);ok({coords:{latitude:40.7,longitude:-73.9}});}}})('current_location');
assert.deepEqual(result.point,{lat:40.7,lng:-73.9});assert.equal(result.label,'your current location');
// The help per phone.
const L=lib({});
assert.match(L.locateHelp('denied','Mozilla/5.0 (iPhone) Version/17 Safari/604.1'),/Safari Websites › While Using the App/);
assert.match(L.locateHelp('denied','Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile'),/lock next to the web address/);
// Opened from the Home Screen icon (added from Chrome): the iPhone's switch is Safari Websites.
assert.match(L.locateHelp('denied',IPHONE,true),/Safari Websites › While Using the App/);
assert.match(L.locateHelp('denied',IPHONE,false),/Chrome › While Using the App/);
assert.match(L.locateHelp('timeout',IPHONE),/near a window or outside/);
console.log('PASS: planner location: fresh fix, GPS timeout falls back to the normal location, blocked says where to switch it on (iPhone Chrome / Safari, Android), office only when explicit');
})().catch(error=>{console.error(error);process.exitCode=1;});
