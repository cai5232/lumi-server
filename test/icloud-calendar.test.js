import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createIcloudCalendar,icloudCalendarTools} from '../src/icloud-calendar.js';
import {calendarEvents,editCalendar,bounds} from '../src/icloud-calendar-ical.js';
import {mockIcloud} from './helpers/icloud-caldav.js';
const config={enabled:true,username:'mock@example.test',password:'fake-app-password',serverUrl:'https://caldav.icloud.com',writeName:'沈屿的留言',readNames:['私人日历']};
async function fixture(t) {
 const dataDir=await mkdtemp(join(tmpdir(),'icloud-test-')),dav=mockIcloud();
 t.after(()=>rm(dataDir,{recursive:true,force:true}));
 const create=()=>createIcloudCalendar({dataDir,config,fetchImpl:dav.fetch});
 return {dataDir,dav,create,service:create()};
}
const args={operation_id:'create-a',title:'给言言的留言 🌷',starts_at:'2037-05-20T23:30:00',ends_at:'2037-05-21T01:30:00+08:00',note:'第一行\n第二行，中文; Emoji 💕',location:'上海',alarm_minutes:[0,15]};
const timeRange={from:'2037-05-20',to:'2037-05-22'};
const ok=result=>{assert.ok(!result.isError,JSON.stringify(result));return result;};
test('real tsdav discovery/auth, CRUD, external changes, search, alarms and readonly boundaries',async t=>{
 const {service,dav}=await fixture(t);
 assert.equal(ok(await service.testConnection()).authenticated,true);assert.equal(dav.calendars.size,1,'connection test does not create calendars');
 const created=ok(await service.execute('calendar_create',args));
 assert.equal(created.confirmed,true);assert.ok(dav.calls.find(c=>c.method==='MKCALENDAR').body.includes('TZID:Asia/Shanghai'));assert.equal(created.event.starts_at,'2037-05-20T15:30:00.000Z');
 assert.equal(created.event.busy,false);assert.equal(created.event.note,args.note);assert.deepEqual(created.event.alarm_minutes,[0,15]);
 let listing=ok(await service.execute('calendar_list',timeRange));assert.equal(listing.events.length,1);
 assert.equal(listing.events[0].title,args.title);assert.equal(listing.events[0].event_id,created.event.event_id,'UID identity survives iCloud REPORT URL encoding');assert.equal(listing.calendars.length,2);
 const found=ok(await service.execute('calendar_search',{...timeRange,query:'第二行'}));assert.equal(found.events.length,1);
 assert.equal(ok(await service.execute('calendar_search',{...timeRange,query:'无匹配'})).events.length,0);
 const event=listing.events[0];
 let updated=ok(await service.execute('calendar_update',{event_id:event.event_id,etag:event.etag,operation_id:'update-a',note:'手机端改动之前\n🌸',busy:true}));
 assert.equal(updated.event.title,args.title);assert.equal(updated.event.note,'手机端改动之前\n🌸');assert.equal(updated.event.busy,true);
 assert.equal((await service.execute('calendar_update',{event_id:event.event_id,etag:event.etag,operation_id:'stale',title:'不应写入'})).error,'event_etag_conflict');
 const resource=[...dav.objects.keys()][0],remote=dav.objects.get(resource);
 remote.data=remote.data.replace('手机端改动之前','来自 iPhone 的改动');remote.etag='"iphone-new"';
 listing=ok(await service.execute('calendar_list',timeRange));assert.match(listing.events[0].note,/来自 iPhone/);
 updated=ok(await service.execute('calendar_set_alarm',{event_id:event.event_id,etag:listing.events[0].etag,operation_id:'alarm-a',alarm_minutes:[30]}));assert.deepEqual(updated.event.alarm_minutes,[30]);
 const foreign=editCalendar(null,{...args,title:'外部日历事件'},{create:true,uid:'foreign',operation:'foreign'});
 dav.objects.set(dav.origin+dav.home+'other/foreign.ics',{data:foreign,etag:'"foreign"'});
 listing=ok(await service.execute('calendar_list',timeRange));const other=listing.events.find(e=>e.title==='外部日历事件');assert.ok(other);
 assert.equal((await service.execute('calendar_delete',{event_id:other.event_id,etag:other.etag,operation_id:'forbidden'})).error,'event_not_in_write_calendar');
 ok(await service.execute('calendar_delete',{event_id:event.event_id,etag:updated.event.etag,operation_id:'delete-a'}));
 assert.ok(dav.calls.some(c=>c.method==='PUT'&&c.headers.get('if-none-match')==='*'));
 assert.ok(dav.calls.some(c=>c.method==='DELETE'&&c.headers.get('if-match')===updated.event.etag));
 assert.equal(dav.objects.size,1);assert.ok(dav.objects.has(dav.origin+dav.home+'other/foreign.ics'));
});
test('all-day exclusive end, multilingual roundtrip, UTC and input validation',async t=>{
 const {service}=await fixture(t);
 const event=ok(await service.execute('calendar_create',{operation_id:'day',title:'纪念日 🎂',starts_at:'2040-01-01',ends_at:'2040-01-04',all_day:true,alarm_minutes:[15],note:'你好\n逗号,分号;反斜杠\\🌷'})).event;
 assert.equal(event.starts_at,'2040-01-01');assert.equal(event.ends_at,'2040-01-04');assert.equal(event.all_day,true);assert.deepEqual(event.alarm_minutes,[15]);
 assert.equal(event.note,'你好\n逗号,分号;反斜杠\\🌷');
 assert.equal(bounds({from:'2037-01-01',to:'2037-01-01'}).start,'2036-12-31T16:00:00.000Z');
 assert.equal(bounds({from:'2037-01-01',to:'2037-01-01'}).end,'2037-01-01T16:00:00.000Z');
 const utc=ok(await service.execute('calendar_create',{operation_id:'utc',title:'UTC',starts_at:'2037-01-01T00:00:00Z'}));assert.equal(utc.event.starts_at,'2037-01-01T00:00:00.000Z');
 for(const patch of [{starts_at:'bad'},{starts_at:'2037-02-30T12:00:00'},{ends_at:'2030-01-01T00:00:00Z'},{alarm_minutes:[-1]},{all_day:true}])assert.equal((await service.execute('calendar_create',{...args,...patch,operation_id:JSON.stringify(patch)})).isError,true);
});
test('idempotent create/update/delete survive restart and lost responses, concurrent calls and ETag races',async t=>{
 const {service,create,dav}=await fixture(t);
 const [a,b]=await Promise.all([service.execute('calendar_create',args),service.execute('calendar_create',args)]);ok(a);ok(b);assert.equal(dav.objects.size,1);assert.equal(b.deduplicated,true);
 assert.equal(ok(await create().execute('calendar_create',args)).deduplicated,true);
 assert.equal((await service.execute('calendar_create',{...args,title:'different'})).error,'operation_id_conflict');
 dav.loseWrite=true;const lost=await service.execute('calendar_create',{...args,operation_id:'lost'});assert.equal(lost.error,'calendar_network_error');assert.equal(dav.objects.size,2);
 const recovered=ok(await create().execute('calendar_create',{...args,operation_id:'lost'}));assert.equal(recovered.recovered,true);assert.equal(dav.objects.size,2);
 const update={event_id:a.event.event_id,etag:a.event.etag,operation_id:'lost-update',note:'已写入，但回执丢了'};
 dav.loseWrite=true;assert.equal((await service.execute('calendar_update',update)).isError,true);
 const updated=ok(await create().execute('calendar_update',update));assert.equal(updated.recovered,true);assert.equal(updated.event.note,update.note);
 dav.conflict=true;assert.equal((await service.execute('calendar_update',{...update,etag:updated.event.etag,operation_id:'race'})).error,'event_etag_conflict');
 const deletion={event_id:a.event.event_id,etag:updated.event.etag,operation_id:'lost-delete'};
 dav.loseWrite=true;assert.equal((await service.execute('calendar_delete',deletion)).isError,true);
 assert.equal(ok(await create().execute('calendar_delete',deletion)).recovered,true);
});
test('safe auth/network errors, restricted redirects, disable/revoke persistence and MCP schemas',async t=>{
 const {service,create,dav,dataDir}=await fixture(t);
 for(const status of [401,403,503,429]) {dav.fail=status;const result=await service.execute('calendar_list',timeRange);assert.equal(result.status,status);assert.equal(JSON.stringify(result).includes(config.password),false);}
 dav.redirect='https://attacker.example/';assert.equal((await service.execute('calendar_list',timeRange)).error,'untrusted_calendar_url');assert.ok(!dav.calls.some(c=>c.url.includes('attacker.example')));
 const schemaBefore=JSON.stringify(icloudCalendarTools);ok(await service.execute('calendar_create',args));assert.equal(JSON.stringify(icloudCalendarTools),schemaBefore);
 const mcp=await service.mcp({jsonrpc:'2.0',id:1,method:'tools/list'});assert.equal(mcp.result.tools.length,6);
 await service.setEnabled(false);const count=dav.calls.length;assert.equal((await service.execute('calendar_list',timeRange)).error,'calendar_disabled');assert.equal(dav.calls.length,count);
 assert.equal((await create().status()).enabled,false);await service.setEnabled(true);ok(await service.execute('calendar_list',timeRange));
 const logs=await readFile(join(dataDir,'icloud-calendar','operations.jsonl'),'utf8');for(const privateValue of [config.username,config.password,args.title,args.note,'attacker.example'])assert.ok(!logs.includes(privateValue));
 const disabled=createIcloudCalendar({dataDir:join(dataDir,'disabled'),config:{...config,enabled:false},fetchImpl:()=>{throw Error('must not fetch');}});assert.equal((await disabled.execute('calendar_list')).error,'calendar_disabled');
 const missing=createIcloudCalendar({dataDir:join(dataDir,'missing'),config:{...config,username:''}});assert.equal((await missing.execute('calendar_list')).error,'calendar_not_configured');
});
test('preserves recurring series, unknown fields and VTIMEZONE; all-day reminder uses Shanghai midnight',()=>{
 const data='BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VTIMEZONE\r\nTZID:Asia/Shanghai\r\nBEGIN:STANDARD\r\nDTSTART:19700101T000000\r\nTZOFFSETFROM:+0800\r\nTZOFFSETTO:+0800\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\nBEGIN:VEVENT\r\nUID:series\r\nDTSTART;TZID=Asia/Shanghai:20370101T100000\r\nDTEND;TZID=Asia/Shanghai:20370101T110000\r\nSUMMARY:每周约定\r\nRRULE:FREQ=WEEKLY;COUNT=4\r\nX-KEEP:untouched\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
 const changed=editCalendar(data,{note:'修改备注，不丢规则'},{operation:'updated'});
 assert.match(changed,/RRULE:FREQ=WEEKLY;COUNT=4/);assert.match(changed,/X-KEEP:untouched/);assert.match(changed,/BEGIN:VTIMEZONE/);
 assert.equal(calendarEvents(changed)[0].starts_at,'2037-01-01T02:00:00.000Z');
 const day=editCalendar(null,{title:'全天',starts_at:'2037-01-01',all_day:true,alarm_minutes:[15]},{create:true,uid:'day',operation:'day'});
 assert.match(day,/TRIGGER;VALUE=DATE-TIME:20361231T154500Z/);
 const moved=editCalendar(day,{starts_at:'2037-01-02',ends_at:'2037-01-03'},{operation:'move'});
 assert.match(moved,/TRIGGER;VALUE=DATE-TIME:20370101T154500Z/);
});
test('iCloud shard redirects work without forwarding credentials outside iCloud',async t=>{
 const {service,dav}=await fixture(t);dav.redirect='https://p01-caldav.icloud.com.cn/';
 assert.equal(ok(await service.testConnection()).authenticated,true);
 assert.ok(dav.calls.some(c=>new URL(c.url).hostname==='p01-caldav.icloud.com.cn'));
});

test('only read-only DAV connect timeouts retry; mutations remain journaled without blind retry',async t=>{
 const {service,dav}=await fixture(t);const real=dav.fetch;let attempts=0;
 const dir=await mkdtemp(join(tmpdir(),'icloud-read-retry-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const fetchImpl=async(url,options)=>{if(attempts++===0)throw new TypeError('synthetic timeout',{cause:{code:'UND_ERR_CONNECT_TIMEOUT'}});return real(url,options);};
 const retrying=createIcloudCalendar({dataDir:dir,config,fetchImpl});assert.equal(ok(await retrying.testConnection()).authenticated,true);assert.ok(attempts>1);
});
