import {Bravia,Probe} from './api.mjs';
const $=id=>document.getElementById(id);
let probe=null, controller=null, busy=false, band='', installEvent=null, operationEpoch=0;
const fmt={ 'tv:isdbt':'地上波','tv:isdbbs':'BS','tv:isdbcs':'CS'};
const keys=[['音量＋','VolumeUp'],['消音','Mute'],['音量－','VolumeDown'],['チャンネル＋','ChannelUp'],['上','Up'],['チャンネル－','ChannelDown'],['左','Left'],['決定','Confirm'],['右','Right'],['戻る','Return'],['下','Down'],['ホーム','Home'],['番組表','GGuide'],['地上波','Tv'],['入力切替','Input']];
const status=s=>$('status').textContent=s;
function button(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.operation='';b.addEventListener('click',fn);return b;}
function available(name){return probe?.r.ircc_codes.some(k=>k.name.toLowerCase()===name.toLowerCase());}
function setEnabled(){
 const connected=!!probe&&!probe.c.signal?.aborted&&probe.r.requests.some(r=>r.ok);
 $('enable').disabled=!connected||busy;if(!connected)$('enable').checked=false;
 const active=connected&&!busy&&$('enable').checked;
 for(const b of document.querySelectorAll('[data-operation]'))b.disabled=!active||b.dataset.unavailable==='true';
 $('quick').disabled=busy;$('connect').querySelector('[type=submit]').disabled=busy;$('cancel').disabled=!controller||!busy;
 $('ip').disabled=busy;$('psk').disabled=busy;
 $('export').disabled=!probe||busy;
}
function invalidate(){operationEpoch++;probe=null;$('enable').checked=false;render();status('接続設定が変更されました。再度接続してください。');}
$('ip').addEventListener('input',invalidate);$('psk').addEventListener('input',invalidate);
function show(which){
 for(const t of ['remote','probe']){$('tab-'+t).setAttribute('aria-selected',String(t===which));$('panel-'+t).hidden=t!==which;}
}
$('tab-remote').onclick=()=>show('remote');$('tab-probe').onclick=()=>show('probe');
function log(r){
 const line=(r.ok?'OK ':'NG ')+r.service+'/'+(r.request?.method??r.key)+' '+(r.http_status??r.error??'')+' '+r.elapsed_ms+'ms'+(r.error_detail?'\n  '+r.error_detail:'');
 $('log').textContent=($('log').textContent==='まだ通信していません。'?'':$('log').textContent+'\n')+line;
}
async function connect(full){
 if(busy||!$('connect').reportValidity())return;
 $('enable').checked=false;probe=null;controller=new AbortController();busy=true;band='';$('log').textContent='';render();
 try{
   const c=new Bravia($('ip').value,$('psk').value,{signal:controller.signal,onRequest:log});
   probe=new Probe(c,{onProgress:status});const r=await probe.run({full});
   status(r.warnings.length?r.warnings.join(' / '):'調査完了：操作モードを有効にするとリモコンを使えます。');
 }catch(e){status(e.message);}
 finally{busy=false;controller=null;render();}
}
$('connect').addEventListener('submit',e=>{e.preventDefault();connect(true);});
$('quick').onclick=()=>connect(false);$('cancel').onclick=()=>controller?.abort();$('enable').onchange=setEnabled;
async function operate(fn,label){
 if(busy||!probe||!$('enable').checked)return;
 const epoch=++operationEpoch;busy=true;setEnabled();status(label+'：送信中');
 try{const r=await fn();if(epoch===operationEpoch)status(r.ok?label+'：受理されました（画面を確認）':label+'：応答確認できません。再操作前にテレビを確認してください。');}
 catch(e){status(e.message);}
 finally{busy=false;render();}
}
function render(){
 const r=probe?.r;const m=$('summary');m.replaceChildren();
 for(const [label,n] of [['サービス',r?.summary?.services??0],['API',r?.summary?.methods??0],['IRCC',r?.ircc_codes.length??0],['アプリ',r?.applications.length??0],['放送局',r?.summary?.channels??0],['通信成功',r?.summary?.requests_ok??0]]){
   const d=document.createElement('div');d.className='metric';const strong=document.createElement('strong');strong.textContent=n;const span=document.createElement('span');span.textContent=label;d.append(strong,span);m.append(d);
 }
 $('diagnostic').textContent=r?.warnings.length?r.warnings.join(' / '):r?'調査結果をJSON形式で保存できます。':'取得結果がここに表示されます。';
 const bands=$('bands'),chs=$('channels');bands.replaceChildren();chs.replaceChildren();
 const entries=Object.entries(r?.channels??{}).filter(([,b])=>b.entries.length);
 if(!entries.some(([s])=>s===band))band=entries[0]?.[0]??'';
 for(const [s] of entries){const b=button(fmt[s]??s,()=>{band=s;render();});delete b.dataset.operation;b.setAttribute('aria-pressed',String(s===band));bands.append(b);}
 for(const ch of r?.channels[band]?.entries??[]){const b=button('',()=>operate(()=>probe.tune(ch.uri),ch.title??ch.uri));const n=document.createElement('strong');n.textContent=ch.dispNum??'TV';const t=document.createElement('span');t.textContent=ch.title??ch.uri;b.append(n,t);chs.append(b);}
 if(!chs.childNodes.length){const p=document.createElement('p');p.className='hint';p.textContent='取得した放送局がありません。';chs.append(p);}
 const kb=$('keys');kb.replaceChildren();
 for(const [label,name] of keys){const b=button(label,()=>operate(()=>probe.key(name),label));b.dataset.unavailable=String(!available(name));kb.append(b);}
 const youtube=r?.applications.find(x=>x.title.toLowerCase()==='youtube');
 $('youtube').dataset.unavailable=String(!youtube);$('youtube').onclick=()=>operate(()=>probe.launch(youtube.uri),'YouTube');
 $('tv').dataset.unavailable=String(!available('Tv')&&!r?.channels['tv:isdbt']?.entries.length);
 $('tv').onclick=()=>operate(()=>available('Tv')?probe.key('Tv'):probe.tune(r.channels['tv:isdbt'].entries[0].uri),'地上波');
 for(const [id,list,value,text] of [['apps',r?.applications??[],'uri','title'],['ircc',r?.ircc_codes??[],'name','name']]){
   const sel=$(id),old=sel.value;sel.replaceChildren();for(const x of list){const opt=document.createElement('option');opt.value=x[value];opt.textContent=x[text];sel.append(opt);}if([...sel.options].some(x=>x.value===old))sel.value=old;
 }
 $('launch').dataset.unavailable=String(!$('apps').options.length);$('send').dataset.unavailable=String(!$('ircc').options.length);
 setEnabled();
}
$('launch').onclick=()=>operate(()=>probe.launch($('apps').value),'アプリ起動');$('send').onclick=()=>operate(()=>probe.key($('ircc').value),'IRCC操作');
$('export').onclick=()=>{if(!probe)return;const r={...probe.r,mode:probe.r.requests.some(x=>x.mutation)?'explicit_control_test':'read_only'};const url=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='bravia_api_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;$('install').hidden=false;});
$('install').onclick=async()=>{if(installEvent){await installEvent.prompt();installEvent=null;$('install').hidden=true;}};
render();
