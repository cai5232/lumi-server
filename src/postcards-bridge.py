import sys,json,os,hashlib,secrets,time,base64
from pathlib import Path
os.umask(0o077)
sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'vendor/postcards-out-of-time/server'))
from settings import Settings
from post import Post
import writer

def main(q):
 root=Path(q['root']);root.mkdir(parents=True,exist_ok=True,mode=0o700)
 s=Settings(file=root/'unused.env',LANGUAGE='zh',DATA=str(root),PICTURES='off',MUSIC='free' if q.get('music',True) else 'off',DELAY=str(q.get('delayMinutes',360))+'m',TZ='Asia/Shanghai',DAILY_AT='',WANDER='')
 post=Post(root,s);a=q['action']
 if a=='schema':return {'schema':writer.SCHEMA,'minimumChineseCharacters':writer.least(s),'delayMinutes':q.get('delayMinutes',360)}
 if a=='box':return post.box()
 if a=='read':return {'letter':post.full(q['id'])}
 if a=='open':
  d,first=post.open(q['id']);return {'letter':d,'first':first}
 if a=='asset':
  f=post.asset(q['path']);return {'path':str(f) if f else None}
 if a=='sanitize':return {'svg':writer.clean_svg(q['svg'])}
 if a=='deliver':return {'delivered':post.deliver_now(q.get('id'))}
 if a=='due':return {'letters':[{'id':r['id'],'hint':r['data'].get('hint','')} for r in post.due()]}
 if a=='notified':post.save(q['id'],notified=time.time());return {'ok':True}
 if a=='context':
  letters=[{'id':r['id'],**{k:r['data'].get(k) for k in ['place','era','year','body','back']}} for r in post.rows("opened>0 AND told=0")]
  return {'openedLetters':letters[:3]}
 if a=='ack':
  for i in q['ids']:post.save(i,told=1)
  return {'ok':True}
 if a=='send':
  d=q['draft'];operation=q['operation_id'];digest=hashlib.sha256(json.dumps(d,sort_keys=True,ensure_ascii=False).encode()).hexdigest();i='l'+hashlib.sha256(operation.encode()).hexdigest()[:12]
  old=post.row(i)
  if old:
   if post.get('operation:'+i)!=digest:raise ValueError('postcards_operation_conflict')
   if old['status']!='sent':writer.accept(s,post,i,d);old=post.row(i)
   return {'id':i,'deduplicated':True,'status':old['status'],'arrive':int(old['arrive']*1000)}
  bad=writer.check(s,post,d)
  if bad:return {'error':'；'.join(bad),'statusCode':422}
  with post.db() as c:
   c.execute("INSERT INTO letters (id,created,by,status) VALUES (?,?,?,'posting')",(i,time.time(),'self'))
   c.execute('INSERT INTO kv VALUES (?,?)',('operation:'+i,digest))
  # The existing chat model supplies the entire draft. No writer/model request.
  try:writer.accept(s,post,i,d)
  except Exception:
   post.save(i,status='lost');raise
  r=post.row(i);return {'id':i,'status':r['status'],'arrive':int(r['arrive']*1000)}
 raise ValueError('unknown_postcards_action')
try:
 print(json.dumps(main(json.load(sys.stdin)),ensure_ascii=False))
except Exception as e:
 print(json.dumps({'error':str(e)[:1000],'statusCode':409 if str(e)=='postcards_operation_conflict' else 400},ensure_ascii=False))
