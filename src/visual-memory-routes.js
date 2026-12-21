export function createVisualMemoryRoutes(vm,{authorized,send,sendBinary,readJSON}) {
  return async(req,res,url)=>{
    if(!url.pathname.startsWith('/v1/visual-memory/'))return false;
    res.setHeader('cache-control','no-store');
    if(!authorized(req)){send(res,401,{error:'unauthorized'});return true;}
    const op=url.pathname.slice('/v1/visual-memory/'.length);
    try {
      if(op==='settings'&&req.method==='GET')send(res,200,await vm.settings());
      else if(op==='settings'&&req.method==='PUT')send(res,200,await vm.save(await readJSON(req,16384)));
      else if(op==='status'&&req.method==='GET')send(res,200,await vm.status());
      else if(op==='verify-cached'&&req.method==='POST'){const body=await readJSON(req,16384);if(body.allowPaid!==false)throw Error('验证必须明确禁止付费请求');send(res,200,await vm.verifyCached(body));}
      else if(op==='repair-cached'&&req.method==='POST'){const body=await readJSON(req,16384);if(body.allowPaid!==false)throw Error('修复必须明确禁止付费请求');send(res,200,await vm.repairCached(body.messageIDs));}
      else if(op==='test'&&req.method==='POST')send(res,200,await vm.test());
      else if(op==='capability-test'&&req.method==='POST')send(res,200,await vm.testImages());
      else if(op==='album'&&req.method==='GET')send(res,200,await vm.album());
      else if(op==='album'&&req.method==='PUT')send(res,200,await vm.saveAlbum(await readJSON(req,65536)));
      else if(op==='upload'&&req.method==='POST')send(res,200,await vm.upload((await readJSON(req,12000000)).image));
      else if(op.startsWith('media/')&&req.method==='GET'){
        const id=op.slice(6);if(!/^[A-Za-z0-9_-]{1,180}$/.test(id))throw Error('无效图片编号');
        const item=await vm.media(id);sendBinary(res,200,Buffer.from(item.data,'base64'),item.mime);
      } else send(res,405,{error:'method_not_allowed'});
    }catch(error){send(res,/RevisionConflict/.test(error.message)?409:400,{error:String(error.message||'照片记忆操作失败').slice(0,500)});}
    return true;
  };
}
