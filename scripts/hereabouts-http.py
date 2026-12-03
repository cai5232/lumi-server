"""Private, read-only collector bridge. Credentials never leave the host."""
import os,sys,json,hmac
from pathlib import Path
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
sys.path.insert(0,'/opt/hereabouts')
import context as ctx
TOKEN=os.environ['LUMI_HEREABOUTS_TOKEN']
mod=ctx.load_formatter()
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  token=self.headers.get('Authorization','')
  if not hmac.compare_digest(token,'Bearer '+TOKEN):return self.send(401,{'error':'unauthorized'})
  if self.path=='/status':
   config=mod._load(mod.CONFIG)
   return self.send(200,{'enabled':config.get('enabled') is True,'deviceSelected':bool(config.get('device_id')),'calibrated':config.get('source_crs') in ('gcj02','wgs84'),'reveal':mod.reveal_level(config)})
  if self.path=='/context':
   result=ctx.build(mod)
   return self.send(200,result['context'],plain=True)
  return self.send(404,{'error':'not_found'})
 def send(self,status,result,plain=False):
  body=(result if plain else json.dumps(result)).encode('utf-8')
  self.send_response(status);self.send_header('Content-Type','text/plain; charset=utf-8' if plain else 'application/json');self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
ThreadingHTTPServer((os.environ.get('LUMI_HEREABOUTS_HOST','10.0.1.1'),18765),Handler).serve_forever()
