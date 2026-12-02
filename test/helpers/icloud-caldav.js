import {calendarEvents} from '../../src/icloud-calendar-ical.js';
const esc = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export function mockIcloud() {
 const origin='https://caldav.icloud.com',home='/calendars/test/';
 const calendars=new Map([[home+'other/','私人日历']]);
 const objects=new Map(),calls=[];let revision=0;
 const dav={origin,home,calendars,objects,calls,fail:null,redirect:null,conflict:false,loseWrite:false};
 const prop=(href,body)=>`<d:response><d:href>${esc(href)}</d:href><d:propstat><d:prop>${body}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
 const multi=body=>new Response(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">${body}</d:multistatus>`,{status:207,headers:{'content-type':'application/xml'}});
 dav.fetch=async(url,options={})=>{
  const method=options.method||'GET',path=new URL(url).pathname,headers=new Headers(options.headers),body=String(options.body||'');
  calls.push({url,method,headers,body});
  if(dav.redirect) {const location=dav.redirect;dav.redirect=null;return new Response(null,{status:307,headers:{location}});}
  if(headers.get('authorization')!=='Basic '+Buffer.from('mock@example.test:fake-app-password').toString('base64'))return new Response(null,{status:401});
  if(dav.fail) {const fail=dav.fail;dav.fail=null;return new Response('private upstream body mock@example.test fake-app-password',{status:fail});}
  if(method==='PROPFIND') {
   if(path===home)return multi([...calendars].map(([url,name])=>prop(url,`<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>${esc(name)}</d:displayname><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>`)).join(''));
   return multi(prop(path,'<d:current-user-principal><d:href>/principals/test/</d:href></d:current-user-principal><c:calendar-home-set><d:href>'+home+'</d:href></c:calendar-home-set>'));
  }
  if(method==='MKCALENDAR') {
   if(calendars.has(path))return new Response(null,{status:405});
   const name=body.match(/<(?:d:)?displayname[^>]*>([^<]*)</)?.[1];
   calendars.set(path,name||'沈屿的留言');return new Response(null,{status:201});
  }
  if(method==='REPORT') {
   let entries=[...objects].filter(([url])=>new URL(url).pathname.startsWith(path));
   const range=body.match(/time-range[^>]*start="([^"]+)"[^>]*end="([^"]+)"/);
   const parse=s=>Date.parse(s.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,'$1-$2-$3T$4:$5:$6Z'));
   if(range)entries=entries.filter(([,obj])=>calendarEvents(obj.data).some(e=>Date.parse(e.starts_at)<parse(range[2])&&Date.parse(e.ends_at)>parse(range[1])));
   return multi(entries.map(([url,obj])=>prop(new URL(url).pathname.replaceAll('@','%40'),`<d:getetag>${esc(obj.etag)}</d:getetag><c:calendar-data>${esc(obj.data)}</c:calendar-data>`)).join(''));
  }
  if(method==='GET'&&path==='/.well-known/caldav')return new Response(null,{status:400});
  const objectURL=String(url).replace(/%40/ig,'@');
  const existing=objects.get(objectURL);
  if(method==='GET')return existing?new Response(existing.data,{headers:{etag:existing.etag,'content-type':'text/calendar'}}):new Response(null,{status:404});
  if(method==='PUT'||method==='DELETE') {
   if(dav.conflict) {dav.conflict=false;return new Response(null,{status:412});}
   if(headers.get('if-none-match')==='*'&&existing)return new Response(null,{status:412});
   if(headers.has('if-match')&&headers.get('if-match')!==existing?.etag)return new Response(null,{status:412});
   if(method==='DELETE')objects.delete(objectURL);else objects.set(objectURL,{data:body,etag:`"e${++revision}"`});
   if(dav.loseWrite) {dav.loseWrite=false;throw new Error('synthetic dropped response with fake-app-password');}
   return new Response(null,{status:method==='PUT'?201:204});
  }
  return new Response(null,{status:405});
 };
 return dav;
}
