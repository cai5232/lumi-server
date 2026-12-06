import {readableRequestSection} from './readable-request-section.js';
import {requestLogSections} from './request-log-sections.js';
import {readFile, writeFile, rename, mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash, randomUUID} from 'node:crypto';

// Logging must never retain inline image bytes; keep the actual model request intact.
export function modelRequestLogJSON(value) {
  return JSON.stringify(value, (_key, item) => {
    if (item && typeof item === 'object' && item.type === 'base64' && typeof item.data === 'string') {
      return {...item, data: '[image attachment omitted]'};
    }
    return typeof item === 'string'
      ? item.replace(/data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\r\n]+/gi, '[image attachment omitted]')
      : item;
  });
}

function logDetails(record) {
  const result = {...record};
  for (const key of ['requestJSON', 'responseJSON']) {
    if (typeof result[key] !== 'string') continue;
    try { result[key] = modelRequestLogJSON(JSON.parse(result[key])); }
    catch { result[key] = result[key].replace(/data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\r\n]+/gi, '[image attachment omitted]'); }
  }
  return result;
}
// Keep full requests separately so each chat no longer rereads and rewrites every historical prompt.
export function createModelRequestStore(directory) {
  const legacyPath = join(directory, 'model-request-logs.json');
  const indexPath = join(directory, 'model-request-index.json');
  const detailDirectory = join(directory, 'model-request-details');
  let entries, loading, queue = Promise.resolve();
  const recent = new Map();
  // Final SDK payloads can contain a full 1M-token transcript per tool round.
  // Keep large details on disk rather than retaining twenty copies in RAM.
  function remember(id,record){
    if(Buffer.byteLength(record.requestJSON||'')+Buffer.byteLength(record.responseJSON||'')<=2_000_000)recent.set(id,record);
    else recent.delete(id);
  }
  const detailPath = id => join(detailDirectory, createHash('sha256').update(String(id)).digest('hex') + '.json');
  async function sectionFiles(record){
    const sections=requestLogSections(record),base=detailPath(record.id)+'.sections';
    await mkdir(base,{recursive:true});
    for(const section of sections)await writeFile(join(base,section.id+'.txt'),section.content,{mode:0o600});
    const manifest={sections:sections.map(({content,...item})=>item)};
    const temporary=base+'.'+randomUUID()+'.tmp';await writeFile(temporary,JSON.stringify(manifest),{mode:0o600});await rename(temporary,base+'.json');
    return manifest;
  }
  const metadata = ({requestJSON,responseJSON,...record}) => record;
  async function load() {
    if (entries) return;
    if (!loading) loading = (async()=>{
      try { entries = JSON.parse(await readFile(indexPath,'utf8')).requests || []; }
      catch(error) {
        if(error.code !== 'ENOENT') throw error;
        try {
          const legacy = JSON.parse(await readFile(legacyPath,'utf8')).requests || [];
          entries = legacy.map(metadata);
          for(const item of legacy.slice(-20)) remember(item.id,logDetails(item));
        } catch(error) { if(error.code !== 'ENOENT') throw error; entries=[]; }
      }
    })();
    await loading;
  }
  return {
    append(record) {
      record = logDetails(record);
      queue = queue.catch(()=>{}).then(async()=>{
        await load(); await mkdir(detailDirectory,{recursive:true});
        const detail = detailPath(record.id), temporaryDetail = detail+'.'+randomUUID()+'.tmp';
        await writeFile(temporaryDetail,JSON.stringify(record),{mode:0o600}); await rename(temporaryDetail,detail);
        await sectionFiles(record);
        const cutoff = Date.now()-100*24*60*60*1000;
        const next=[...entries, {...metadata(record), detailStored:true}].filter(item=>Date.parse(item.createdAt)>=cutoff).slice(-20000);
        const temporaryIndex=indexPath+'.'+randomUUID()+'.tmp';
        await writeFile(temporaryIndex,JSON.stringify({requests:next}),{mode:0o600}); await rename(temporaryIndex,indexPath);
        entries=next;remember(record.id,record);if(recent.size>20)recent.delete(recent.keys().next().value);
      });
      return queue;
    },
    async read({includeDetails = true} = {}) {
      await queue.catch(()=>{}); await load();
      if (!includeDetails) return entries.map(metadata);
      const tail=entries.slice(-20), missingLegacy=tail.filter(item=>!item.detailStored&&!recent.has(item.id));
      const loaded=new Map(recent);
      if(missingLegacy.length){
        const wanted=new Set(missingLegacy.map(item=>item.id));
        const legacy=JSON.parse(await readFile(legacyPath,'utf8')).requests || [];
        for(const item of legacy)if(wanted.has(item.id)){const record=logDetails(item);loaded.set(item.id,record);remember(item.id,record);}
      }
      await Promise.all(tail.filter(item=>item.detailStored&&!loaded.has(item.id)).map(async item=>{
        try{const record=logDetails(JSON.parse(await readFile(detailPath(item.id),'utf8')));loaded.set(item.id,record);remember(item.id,record)}catch(error){if(error.code!=='ENOENT')throw error}
      }));
      const ids=new Set(tail.map(item=>item.id));
      for(const id of recent.keys())if(!ids.has(id))recent.delete(id);
      return entries.map(item=>ids.has(item.id)?{...item,...loaded.get(item.id)}:item);
    },
    async sections(id){
      await queue.catch(()=>{});await load();if(!entries.some(item=>item.id===id))return null;
      try{return JSON.parse(await readFile(detailPath(id)+'.sections.json','utf8'));}
      catch(error){if(error.code!=='ENOENT')throw error;const record=await this.detail(id);return record?sectionFiles(record):null;}
    },
    async section(id,sectionID){
      if(!/^(source|response|r[0-9]+-(system|native|history|current|tools|definitions|parameters))$/.test(sectionID))return null;
      const manifest=await this.sections(id);if(!manifest?.sections.some(item=>item.id===sectionID))return null;
      const raw=await readFile(join(detailPath(id)+'.sections',sectionID+'.txt'),'utf8');
      return {content:manifest.sections.find(item=>item.id===sectionID).structured===false?raw:readableRequestSection(raw)};
    },
    async detail(id) {
      await queue.catch(()=>{}); await load();
      const entry = entries.find(item => item.id === id);
      if (!entry) return null;
      if (recent.has(id)) return {...entry, ...recent.get(id)};
      if (entry.detailStored) {
        try { return {...entry, ...logDetails(JSON.parse(await readFile(detailPath(id), 'utf8')))}; }
        catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
      }
      const legacy = JSON.parse(await readFile(legacyPath, 'utf8')).requests || [];
      const record = legacy.find(item => item.id === id);
      return record ? logDetails(record) : null;
    }
  };
}
