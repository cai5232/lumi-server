import sys,json,io,contextlib,os
os.umask(0o077)
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'vendor/meme-radar'))
import common

def main(q):
 a=q['action'];c=common.db()
 try:
  if a in ('search','list'):
   term=str(q.get('query',''))[:160];rows=c.execute('SELECT * FROM memes WHERE name LIKE ? OR aliases LIKE ? OR meaning LIKE ? ORDER BY id LIMIT 40',tuple('%'+term+'%' for _ in range(3))).fetchall();return {'memes':[dict(r) for r in rows],'count':c.execute('SELECT count(*) FROM memes').fetchone()[0]}
  if a=='candidates':return {'candidates':[dict(r) for r in c.execute('SELECT * FROM candidates ORDER BY last_seen DESC,hits DESC LIMIT 40')]}
  if a=='add':
   d=q['meme']
   for k in ['name','meaning','origin']:
    if not isinstance(d.get(k),str) or not d[k].strip() or len(d[k])>4000:raise ValueError('invalid_meme_'+k)
   return {'id':common.save_meme(c,d,'lumi-verified')}
  if a=='lookup':
   info,usage=common.lookup(q['query'],q.get('hint',''));mid=common.save_meme(c,info,'lumi-lookup') if info and info.get('is_meme') and info.get('name') else None
   return {'meme':info,'id':mid,'usage':usage}
  if a=='refresh':
   import fetch
   out=io.StringIO()
   with contextlib.redirect_stdout(out):fetch.main()
   return {'result':out.getvalue()[:2000]}
  raise ValueError('invalid_meme_action')
 finally:c.close()
try:print(json.dumps(main(json.load(sys.stdin)),ensure_ascii=False))
except Exception as e:print(json.dumps({'error':str(e)[:600],'statusCode':400},ensure_ascii=False))
