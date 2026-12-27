import {Bravia,Probe,privateIP} from './api.mjs';
import {makeProfile,loadProfile,saveProfile,eraseProfile,inventoryFrom,restoreInventory} from './storage.mjs';
import {visibleChannels,channelNumber,normalized} from './channels.mjs';
const $=id=>document.getElementById(id);
let probe=null, controller=null, busy=false, band='', installEvent=null, operationEpoch=0;
let stored=null, storageUnavailable=false, mainOnly=true, limit=18, view='probe';
const storageStatus=s=>$('storage-status').textContent=s;
const sameIP=() => stored?.ip===$('ip').value.trim();
const fmt={ 'tv:isdbt':'地上波','tv:isdbbs':'BS','tv:isdbcs':'CS'};
const keys=[['戻る','Return'],['ホーム','Home'],['番組表','GGuide'],['CH −','ChannelDown'],['入力切替','Input'],['CH ＋','ChannelUp']];
const status=s=>$('status').textContent=s;
function button(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.operation='';b.addEventListener('click',fn);return b;}
function available(name){return probe?.r.ircc_codes.some(k=>k.name.toLowerCase()===name.toLowerCase());}
const canPower=()=>privateIP($('ip').value)&&/^[\x20-\x7e]+$/.test($('psk').value);
function setEnabled(){
 const connection=$('connection-state');if(busy){connection.dataset.state='busy';connection.textContent='処理中';}
 const connected=!!probe&&!probe.c.signal?.aborted&&(probe.r.mode==='cached_inventory'||probe.r.requests.some(r=>r.ok));
 $('enable').disabled=!canPower()||busy;if(!canPower())$('enable').checked=false;
 for(const b of document.querySelectorAll('[data-power]'))b.disabled=busy||!canPower()||!$('enable').checked;
 $('power-check').disabled=busy||!canPower();
 const active=connected&&!busy&&$('enable').checked;
 for(const b of document.querySelectorAll('[data-operation]'))b.disabled=!active||b.dataset.unavailable==='true';
 $('quick').disabled=busy;$('connect').querySelector('[type=submit]').disabled=busy;$('cancel').hidden=!controller||!busy;$('cancel').disabled=!controller||!busy;
 $('ip').disabled=busy;$('psk').disabled=busy;$('remember').disabled=busy||storageUnavailable;
 $('save').disabled=busy||storageUnavailable;$('erase').disabled=busy||storageUnavailable;
 $('use-cache').disabled=busy||!sameIP()||!stored?.inventory||!$('psk').value;
 $('export').disabled=!probe||busy;
}
function invalidate(){operationEpoch++;probe=null;$('enable').checked=false;render();status('接続設定が変更されました。再度接続してください。');}
$('ip').addEventListener('input',invalidate);$('psk').addEventListener('input',invalidate);
async function persist(report=null){
 if(storageUnavailable)return;
 try {
   const previous=sameIP()?stored?.inventory:null;
   const inventory=inventoryFrom(report)??previous;
   const profile=makeProfile({ip:$('ip').value,psk:$('psk').value,rememberPSK:$('remember').checked,inventory});
   stored=await saveProfile(profile);storageStatus('この端末に設定'+(stored.inventory?'・一覧':'')+'を保存しました。'+(stored.rememberPSK?'PSK保存済み。':'PSKは保存していません。'));
 }catch(e){storageStatus('設定を保存できませんでした。'+e.message);}
}
function show(which){
 if(view!==which)window.scrollTo(0,0);view=which;$('common-controls').hidden=which==='probe';
 for(const t of ['channel','remote','probe']){$('tab-'+t).setAttribute('aria-selected',String(t===which));$('panel-'+t).hidden=t!==which;}
}
$('tab-channel').onclick=()=>show('channel');$('tab-remote').onclick=()=>show('remote');$('tab-probe').onclick=()=>show('probe');
function log(r){
 const line=(r.ok?'OK ':'NG ')+r.service+'/'+(r.request?.method??r.key)+' '+(r.http_status??r.error??'')+' '+r.elapsed_ms+'ms'+(r.error_detail?'\n  '+r.error_detail:'');
 $('log').textContent=($('log').textContent==='まだ通信していません。'?'':$('log').textContent+'\n')+line;
}
async function connect(full){
 if(busy||!$('connect').reportValidity())return;
 $('enable').checked=false;probe=null;controller=new AbortController();busy=true;band='';limit=18;$('channel-search').value='';$('log').textContent='';render();
 try{
   const c=new Bravia($('ip').value,$('psk').value,{signal:controller.signal,onRequest:log});
   probe=new Probe(c,{onProgress:status});await persist();const r=await probe.run({full});
   await persist(r);
   status(r.warnings.length?r.warnings.join(' / '):'取得完了。操作を許可して選局できます。');
   if(!full&&r.requests.some(x=>x.ok))show('channel');
 }catch(e){status(e.message);}
 finally{busy=false;controller=null;render();}
}
$('save').onclick=async()=>{if(busy||!privateIP($('ip').value)) {storageStatus('テレビの有効なIPアドレスを入力してください。');return;}busy=true;setEnabled();try{await persist(probe?.r);}finally{busy=false;render();}};
$('remember').onchange=async()=>{
 if($('remember').checked||busy||!stored?.rememberPSK)return;
 // Revoking consent removes the saved PSK even when the user is editing IP.
 busy=true;setEnabled();try{stored=await saveProfile({...stored,rememberPSK:false,psk:''});storageStatus('保存したPSKを消去しました。');}catch(e){storageStatus('PSKを消去できませんでした。保存データ消去を再試行してください。');}
 finally{busy=false;render();}
};
$('erase').onclick=async()=>{
 if(busy||!confirm('この端末に保存したIP・PSK・放送局・アプリ・IRCC一覧を消去しますか？'))return;
 busy=true;setEnabled();try{await eraseProfile();stored=null;probe=null;$('ip').value='';$('psk').value='';$('remember').checked=false;$('enable').checked=false;status('保存データを消去しました。');storageStatus('保存されていません。');show('probe');}catch(e){storageStatus('消去できませんでした。'+e.message);}finally{busy=false;render();}
};
function useCache(){
 if(!sameIP()||!stored?.inventory||!$('psk').value)return false;
 try{const c=new Bravia($('ip').value,$('psk').value,{onRequest:log});const p=new Probe(c);if(!restoreInventory(p,stored.inventory))return false;probe=p;$('enable').checked=false;status('保存済み一覧を表示中（接続未確認）');show('channel');return true;}catch(e){status(e.message);return false;}
}
$('use-cache').onclick=async()=>{if(busy||!useCache())return;busy=true;setEnabled();try{await persist();}finally{busy=false;render();}};
$('connect').addEventListener('submit',e=>{e.preventDefault();connect(true);});
$('quick').onclick=()=>connect(false);$('cancel').onclick=()=>controller?.abort();$('enable').onchange=setEnabled;
async function operate(fn,label){
 if(busy||!probe||!$('enable').checked)return;
 const epoch=++operationEpoch;busy=true;setEnabled();status(label+'：送信中');
 try{const r=await fn();if(epoch===operationEpoch)status(r.ok?label+'：受理されました（画面を確認）':label+'：応答確認できません。再操作前にテレビを確認してください。');}
 catch(e){status(e.message);}
 finally{busy=false;render();}
}
function ensurePowerProbe(){
 if(!canPower())throw Error('テレビのIPとPSKを入力してください。');
 if(!probe||probe.c.signal?.aborted){
   probe=new Probe(new Bravia($('ip').value,$('psk').value,{onRequest:log}));
   if(sameIP()&&stored?.inventory)restoreInventory(probe,stored.inventory);
 }
 return probe;
}
function powerState(){
 const p=probe?.r.device?.getPowerStatus;
 const state=p?.ok&&Array.isArray(p.result)?p.result.find(x=>x&&typeof x.status==='string')?.status:null;
 return state==='active'?'ON（稼働中）':state==='standby'?'OFF（待機中）':'未確認';
}
async function changePower(on){
 if(busy||!canPower()||!$('enable').checked)return;
 try{const p=ensurePowerProbe();await operate(()=>p.power(on),on?'電源ON':'電源OFF');}
 catch(e){status(e.message);render();}
}
$('power-on').onclick=()=>changePower(true);
$('power-off').onclick=()=>changePower(false);
$('power-check').onclick=async()=>{
 if(busy||!canPower())return;
 busy=true;setEnabled();status('電源状態を取得中');
 try{const p=ensurePowerProbe();const reply=await p.getPowerState();status(reply.ok?'電源状態：'+powerState():'電源状態を取得できませんでした。通信や待機設定を確認してください。');}
 catch(e){status(e.message);}finally{busy=false;render();}
};
function renderChannels(){
 const r=probe?.r, chs=$('channels'), entries=r?.channels[band]?.entries??[];
 const query=$('channel-search').value;
 const visible=visibleChannels(entries,band,{mainOnly,query});
 const grouped=band==='tv:isdbt'&&mainOnly&&!normalized(query);
 $('channel-mode').hidden=band!=='tv:isdbt';
 $('main-channels').setAttribute('aria-pressed',String(mainOnly));
 $('all-channels').setAttribute('aria-pressed',String(!mainOnly));
 $('channel-count').textContent=entries.length?visible.length+' / '+entries.length+'局':'';
 chs.replaceChildren();
 for(const ch of visible.slice(0,limit)){
   const b=button('',()=>operate(()=>probe.tune(ch.uri),ch.title??ch.uri));
   const n=document.createElement('strong');n.textContent=channelNumber(ch,band,grouped);
   const t=document.createElement('span');t.className='channel-title';t.textContent=normalized(ch.title??ch.uri);
   if(grouped&&normalized(ch.dispNum)!==n.textContent){const code=document.createElement('span');code.className='channel-code';code.textContent=normalized(ch.dispNum);b.append(code);}
   b.append(n,t);chs.append(b);
 }
 if(!visible.length){const p=document.createElement('p');p.className='hint';p.textContent=entries.length?'一致する放送局がありません。':'設定から放送局一覧を取得してください。';chs.append(p);}
 $('more-channels').hidden=visible.length<=limit;
 setEnabled();
}
$('main-channels').onclick=()=>{mainOnly=true;limit=18;renderChannels();};
$('all-channels').onclick=()=>{mainOnly=false;limit=18;renderChannels();};
$('channel-search').oninput=()=>{limit=18;renderChannels();};
$('more-channels').onclick=()=>{limit+=18;renderChannels();};
for(const b of document.querySelectorAll('[data-key]'))b.onclick=()=>operate(()=>probe.key(b.dataset.key),b.getAttribute('aria-label')??b.textContent.trim());
function render(){
 $('power-state').textContent=powerState();
 const r=probe?.r;const m=$('summary');m.replaceChildren();
 const cached=r?.mode==='cached_inventory', connected=r?.requests.some(x=>x.ok);
 const connection=$('connection-state');connection.dataset.state=busy?'busy':connected?'connected':cached?'cached':'idle';connection.textContent=busy?'処理中':connected?'通信成功':cached?'保存済み':'未接続';
 for(const [label,n] of [['放送局',r?.summary?.channels??0],['アプリ',r?.applications.length??0],['IRCC',r?.ircc_codes.length??0],['サービス',cached?'—':r?.summary?.services??0],['API',cached?'—':r?.summary?.methods??0],['通信成功',cached&&!connected?'—':r?.requests.filter(x=>x.ok).length??0]]){
   const d=document.createElement('div');d.className='metric';const strong=document.createElement('strong');strong.textContent=n;const span=document.createElement('span');span.textContent=label;d.append(strong,span);m.append(d);
 }
 $('diagnostic').textContent=r?.warnings.length?r.warnings.join(' / '):r?'調査結果をJSON形式で保存できます。':'取得結果がここに表示されます。';
 const bands=$('bands');bands.replaceChildren();
 const sources=Object.keys(fmt), entries=Object.entries(r?.channels??{}).filter(([,b])=>b.entries.length);
 if(!entries.some(([s])=>s===band))band=sources.find(s=>entries.some(([id])=>s===id))??entries[0]?.[0]??'';
 for(const s of [...sources,...entries.map(([s])=>s).filter(s=>!sources.includes(s))]){
   const b=button(fmt[s]??s,()=>{band=s;limit=18;$('channel-search').value='';render();});delete b.dataset.operation;b.setAttribute('aria-pressed',String(s===band));b.disabled=!entries.some(([id])=>s===id);bands.append(b);
 }
 renderChannels();
 for(const b of document.querySelectorAll('[data-key]'))b.dataset.unavailable=String(!available(b.dataset.key));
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
$('export').onclick=()=>{if(!probe)return;const r={...probe.r,mode:probe.r.requests.some(x=>x.mutation)?'explicit_control_test':probe.r.mode};const url=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='bravia_api_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;$('install').hidden=false;});
$('install').onclick=async()=>{if(installEvent){await installEvent.prompt();installEvent=null;$('install').hidden=true;}};
async function initialize(){
 busy=true;render();
 try{stored=await loadProfile();if(stored){$('ip').value=stored.ip;$('psk').value=stored.psk;$('remember').checked=stored.rememberPSK;storageStatus(stored.rememberPSK?'保存した設定・PSKを読み込みました。':'保存した設定を読み込みました。PSKを入力してください。');if(stored.rememberPSK){if(stored.inventory)useCache();else{status('保存した設定を使用できます。電源操作または接続・一覧取得を行ってください。');show('channel');}}}else storageStatus('設定はまだ保存されていません。');}
 catch(e){storageUnavailable=true;storageStatus('ブラウザの保存機能を使用できません。通信は引き続き利用できます。');}
 finally{busy=false;render();}
}
initialize();
