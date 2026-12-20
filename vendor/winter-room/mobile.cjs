// Run in a trusted, private copy of Winter Room. No packages required.
const fs=require('node:fs'),path=require('node:path');
process.chdir(__dirname);
const read=name=>fs.readFileSync(name,'utf8');
global.window=global;
require('./plan.js');
require('./catalog.js');
const plan=window.roomPlan;
const art={};
function embed(name){
 if(!/^[\w. -]+\.(webp|jpe?g|png)$/i.test(name))throw Error('请使用简单的图片文件名 '+name);
 const type=path.extname(name).slice(1).toLowerCase().replace(/^jpg$/,'jpeg');
 art[name]='data:image/'+type+';base64,'+fs.readFileSync('assets/'+name,'base64');
}
if(plan.background)embed(plan.background);
for(const item of plan.items)if(item.file)embed(item.file);
const data=JSON.stringify({plan,art});
if(Buffer.byteLength(data)>16*1024*1024)throw Error('请压缩自制图片至 16 MB 以内');
fs.mkdirSync('private-output',{recursive:true});
fs.writeFileSync('private-output/winter-room.json',data);
if(process.argv.includes('--build-reader')){
 const html=read('index.html').replace('catalog.js','catalog.js?v=9').replace('<script src="plan.js"></script><script>localizeEmpty()</script>','<script src="examples.js?v=9"></script><script>localizeSamples()</script><script src="mobile.js?v=12"></script>');
 fs.writeFileSync('mobile.html',html);
}
