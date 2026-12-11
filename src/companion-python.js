import {spawn} from 'node:child_process';
export function companionPython(script,input,{env={},timeout=15000}={}) {
 return new Promise((resolve,reject)=>{
  const child=spawn(process.env.PYTHON_EXECUTABLE||'python3',[script],{env:{PATH:process.env.PATH,LANG:'en_US.UTF-8',PYTHONUNBUFFERED:'1',...env},stdio:['pipe','pipe','pipe']});
  let stdout='',stderr='',settled=false;
  const timer=setTimeout(()=>{child.kill();finish(Error('companion_process_timeout'));},timeout);timer.unref?.();
  function finish(error,value){if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);}
  child.on('error',e=>finish(e));child.stdout.on('data',b=>{stdout+=b;if(stdout.length>4_000_000){child.kill();finish(Error('companion_output_too_large'));}});
  child.stderr.on('data',b=>{stderr=(stderr+b).slice(-2000);});
  child.on('close',code=>{try{const result=JSON.parse(stdout);if(code||result.error)throw Object.assign(Error(result.error||'companion_process_failed'),{statusCode:result.statusCode||500});finish(null,result);}catch(e){finish(code?Object.assign(Error('companion_process_failed'),{statusCode:500}):e);}});
  child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(input));
 });
}
