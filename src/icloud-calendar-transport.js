import { lookup as dnsLookup } from 'node:dns/promises';
import { connect as tlsConnect } from 'node:tls';
import { buildConnector } from 'undici';

// Some official China-region addresses accept TCP but stall before TLS completes.
// Race authenticated TLS handshakes, not HTTP requests. Only the winning, verified
// socket is returned to Undici; credentials are never sent on the losing sockets.
export function createIcloudConnector({lookup=dnsLookup,connectTls=tlsConnect,delayMs=200,timeoutMs=18000,fallback=buildConnector({timeout:15000})}={}) {
 return (options,callback)=>{
  const hostname=options.hostname;
  if(!hostname?.endsWith('.icloud.com.cn'))return fallback(options,callback);
  let finished=false,started=0,failed=0,total=0,lastError;
  const sockets=new Set(),timers=new Set();
  const finish=(error,winner)=>{
   if(finished)return;finished=true;
   for(const timer of timers)clearTimeout(timer);
   for(const socket of sockets)if(socket!==winner)socket.destroy();
   callback(error||null,winner||null);
  };
  const deadline=setTimeout(()=>finish(Object.assign(new Error('iCloud TLS connection timeout'),{code:'UND_ERR_CONNECT_TIMEOUT'})),timeoutMs);
  timers.add(deadline);
  Promise.resolve().then(()=>lookup(hostname,{all:true})).then(addresses=>{
   if(finished)return;
   const unique=[...new Map(addresses.map(a=>[a.address,a])).values()].slice(0,8);
   total=unique.length;
   if(!total)return finish(Object.assign(new Error('iCloud DNS returned no addresses'),{code:'EAI_AGAIN'}));
   const failedAttempt=error=>{
    lastError=error;failed++;
    if(!finished&&started===total&&failed===total)finish(lastError);
   };
   for(const [index,address] of unique.entries()) {
    const timer=setTimeout(()=>{
     if(finished)return;started++;
     let socket;
     try {
      socket=connectTls({host:address.address,family:address.family,port:Number(options.port)||443,servername:hostname,rejectUnauthorized:true,ALPNProtocols:['http/1.1']});
     } catch(error) {failedAttempt(error);return;}
     sockets.add(socket);
     socket.once('error',failedAttempt);
     socket.once('secureConnect',()=>{
      if(!socket.authorized) {socket.destroy();failedAttempt(Object.assign(new Error('iCloud TLS verification failed'),{code:'CERT_UNTRUSTED'}));return;}
      if(finished)socket.destroy();else finish(null,socket);
     });
    },index*delayMs);
    timers.add(timer);
   }
  }).catch(error=>finish(error));
 };
}
