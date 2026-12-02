import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createIcloudConnector} from '../src/icloud-calendar-transport.js';
test('China iCloud TLS race selects a verified healthy address and destroys stalled sockets without writing credentials',async()=>{
 const sockets=[],optionsSeen=[];
 const connector=createIcloudConnector({delayMs:1,timeoutMs:200,lookup:async()=>[{address:'192.0.2.1',family:4},{address:'192.0.2.2',family:4}],connectTls:options=>{
  optionsSeen.push(options);const socket=new EventEmitter();socket.authorized=true;socket.destroyed=false;socket.destroy=()=>{socket.destroyed=true;};sockets.push(socket);
  if(options.host==='192.0.2.2')setTimeout(()=>socket.emit('secureConnect'),5);
  return socket;
 }});
 const winner=await new Promise((resolve,reject)=>connector({hostname:'p220-caldav.icloud.com.cn',port:'443'},(e,s)=>e?reject(e):resolve(s)));
 assert.equal(winner,sockets[1]);assert.equal(sockets[0].destroyed,true);assert.equal(winner.destroyed,false);
 for(const options of optionsSeen){assert.equal(options.servername,'p220-caldav.icloud.com.cn');assert.equal(options.rejectUnauthorized,true);assert.deepEqual(options.ALPNProtocols,['http/1.1']);}
});
test('unverified TLS is rejected; deadline cleans up; global iCloud uses standard connector',async()=>{
 const base={delayMs:1,timeoutMs:25,lookup:async()=>[{address:'192.0.2.1',family:4}]};
 let socket;
 const rejected=createIcloudConnector({...base,connectTls:()=>{socket=new EventEmitter();socket.authorized=false;socket.destroy=()=>{};setTimeout(()=>socket.emit('secureConnect'),1);return socket;}});
 await assert.rejects(new Promise((resolve,reject)=>rejected({hostname:'p220-caldav.icloud.com.cn'},e=>e?reject(e):resolve())),{code:'CERT_UNTRUSTED'});
 const stalled=createIcloudConnector({...base,connectTls:()=>{socket=new EventEmitter();socket.destroy=()=>{socket.destroyed=true;};return socket;}});
 await assert.rejects(new Promise((resolve,reject)=>stalled({hostname:'p220-caldav.icloud.com.cn'},e=>e?reject(e):resolve())),{code:'UND_ERR_CONNECT_TIMEOUT'});assert.equal(socket.destroyed,true);
 let fallback=false;const normal=createIcloudConnector({fallback:(_options,cb)=>{fallback=true;cb(null,'normal');}});normal({hostname:'caldav.icloud.com'},()=>{});assert.equal(fallback,true);
});
