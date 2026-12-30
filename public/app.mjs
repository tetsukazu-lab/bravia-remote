import {Bravia,Probe,privateIP,primeUri} from './api.mjs';
import {makeProfile,loadProfile,saveProfile,eraseProfile,inventoryFrom,restoreInventory} from './storage.mjs';
import {visibleChannels,channelNumber,normalized} from './channels.mjs';
import {recordingKey,recordingTemplates,formatTime} from './guide.mjs';
const $=id=>document.getElementById(id);
let probe=null, controller=null, busy=false, band='', installEvent=null, operationEpoch=0;
let stored=null, storageUnavailable=false, mainOnly=true, limit=18, view='probe', programLimit=20, guideNotice='', scheduleNotice='';
const storageStatus=s=>$('storage-status').textContent=s;
const sameIP=() => stored?.ip===$('ip').value.trim();
const fmt={ 'tv:isdbt':'地上波','tv:isdbbs':'BS','tv:isdbcs':'CS'};
const keys=[['戻る','Return'],['ホーム','Home'],['番組表','GGuide'],['CH −','ChannelDown'],['入力切替','Input'],['CH ＋','ChannelUp']];
const status=s=>$('status').textContent=s;
function button(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.operation='';b.addEventListener('click',fn);return b;}
function available(name){return new Set(probe?.r.ircc_codes.filter(k=>k.name.toLowerCase()===name.toLowerCase()).map(k=>k.value)).size===1;}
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
 $('guide-refresh').disabled=busy||!canPower();$('schedule-refresh').disabled=busy||!canPower();$('guide-file').disabled=busy||!probe;$('schedule-template').disabled=busy;
}
function invalidate(){$('query').value='';operationEpoch++;probe=null;guideNotice='';scheduleNotice='';$('enable').checked=false;render();status('接続設定が変更されました。再度接続してください。');}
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
 for(const t of ['channel','guide','remote','probe']){$('tab-'+t).setAttribute('aria-selected',String(t===which));$('panel-'+t).hidden=t!==which;}
}
$('tab-guide').onclick=()=>show('guide');$('tab-channel').onclick=()=>show('channel');$('tab-remote').onclick=()=>show('remote');$('tab-probe').onclick=()=>show('probe');
function log(r){
 const line=(r.ok?'OK ':'NG ')+r.service+'/'+(r.request?.method??r.key)+' '+(r.http_status??r.error??'')+' '+r.elapsed_ms+'ms'+(r.error_detail?'\n  '+r.error_detail:'');
 $('log').textContent=($('log').textContent==='まだ通信していません。'?'':$('log').textContent+'\n')+line;
}
async function connect(full){
 if(busy||!$('connect').reportValidity())return;
 guideNotice='';scheduleNotice='';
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
 busy=true;setEnabled();try{await eraseProfile();$('query').value='';stored=null;probe=null;guideNotice='';scheduleNotice='';$('ip').value='';$('psk').value='';$('remember').checked=false;$('enable').checked=false;status('保存データを消去しました。');storageStatus('保存されていません。');show('probe');}catch(e){storageStatus('消去できませんでした。'+e.message);}finally{busy=false;render();}
};
function useCache(){
 if(!sameIP()||!stored?.inventory||!$('psk').value)return false;
 try{const c=new Bravia($('ip').value,$('psk').value,{onRequest:log});const p=new Probe(c);if(!restoreInventory(p,stored.inventory))return false;probe=p;guideNotice='';scheduleNotice='';$('enable').checked=false;status('保存済み一覧を表示中（接続未確認）');show('channel');return true;}catch(e){status(e.message);return false;}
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
$('text-form').onsubmit=e=>{
 e.preventDefault();
 const input=$('query'),text=input.value.trim(),notice=$('text-result');
 if(!text){notice.textContent='検索語を入力してください。';return;}
 operate(async()=>{
   notice.textContent='送信中…';
   try{
     const result=await probe.c.sendSearch(text,true);
     if(input.value.trim()===text)input.value='';
     notice.textContent='テレビが受理しました。入力内容を確認し、テレビで検索を確定してください。';
     return result;
   }catch(err){notice.textContent=err.message;throw err;}
 },'検索語');
};
function renderGuide(){
 const p=probe, now=Date.now(), q=normalized($('guide-search').value).toLowerCase();
 const rows=(p?.programs??[]).filter(x=>x.end>now&&(!q||normalized(x.station+' '+x.title).toLowerCase().includes(q)));
 const list=$('programs');list.replaceChildren();
 const templates=recordingTemplates(p?.reservations), select=$('schedule-template'), old=select.value;
 select.replaceChildren();
 for(const [i,t] of templates.entries()){const opt=document.createElement('option');opt.value=String(i);opt.textContent=t.type+' / '+(t.quality||'標準')+' / '+t.repeatType;select.append(opt);}
 if([...select.options].some(x=>x.value===old))select.value=old;
 $('schedule-options').hidden=!p?.recordingReady||!templates.length;
 for(const x of rows.slice(0,programLimit)){
   const card=document.createElement('article');card.className='program';
   const info=document.createElement('p');info.className='hint';info.textContent=x.station+' · '+formatTime(x.start)+' – '+formatTime(x.end);
   const title=document.createElement('h3');title.textContent=x.title;card.append(info,title);
   const actions=document.createElement('div');actions.className='actions';
   if(x.start<=now){const watch=button('視聴する',()=>operate(()=>p.tune(x.uri),x.station));actions.append(watch);}
   else {
     const rec=button('録画予約',()=>reserveProgram(x));rec.classList.add('reserve');
     rec.dataset.unavailable=String(!p.recordingReady||!templates.length);actions.append(rec);
   }
   card.append(actions);list.append(card);
 }
 $('guide-more').hidden=rows.length<=programLimit;
 $('guide-status').textContent=(guideNotice||'「TVから取得」で番組情報を取得します。全局・将来の番組は機種によって取得できません。')+' '+(rows.length?rows.length+'件表示対象':'');
 const schedules=$('schedules');schedules.replaceChildren();
 for(const x of p?.reservations??[]){
   const card=document.createElement('article');card.className='program';
   const title=document.createElement('h3');title.textContent=x.title||'名称なし';
   const t=document.createElement('p');t.className='hint';const date=Date.parse(x.startDateTime);t.textContent=(x.channelName||'')+' '+(Number.isFinite(date)?formatTime(date):'日時不明')+' '+(x.recordingStatus||'');card.append(title,t);schedules.append(card);
 }
 $('schedule-status').textContent=scheduleNotice||'「取得・確認」で録画予約一覧と対応APIを確認します。';
}
$('guide-search').oninput=()=>{programLimit=20;renderGuide();setEnabled();};
$('guide-more').onclick=()=>{programLimit+=20;renderGuide();setEnabled();};
$('guide-refresh').onclick=async()=>{
 if(busy||!canPower())return;
 busy=true;setEnabled();status('番組情報を読み取り中');
 try{const p=ensurePowerProbe();const r=await p.getGuide();programLimit=20;guideNotice=r.programs.length?'テレビから取得した番組のみ表示（全局・将来番組の保証なし）。':'テレビから番組情報を取得できませんでした。TV番組表、または番組表JSONを利用してください。';status(guideNotice);}
 catch(e){guideNotice=e.message;status(e.message);}finally{busy=false;render();}
};
$('guide-file').onchange=async()=>{
 if(busy||!probe)return;
 const file=$('guide-file').files[0];if(!file)return;
 busy=true;setEnabled();
 try{if(file.size>10*1024*1024)throw Error('JSONは10MB以内にしてください。');const data=JSON.parse(await file.text());if(!Array.isArray(data))throw Error('番組データの配列が必要です。');const rows=probe.importGuide(data);programLimit=20;guideNotice=rows.length?'JSONから実際の放送局URIに一致する番組を読み込みました。':'放送局URIと日時が一致する有効な番組がありません。';}
 catch(e){guideNotice=e.message;}finally{$('guide-file').value='';busy=false;render();}
};
$('schedule-refresh').onclick=async()=>{
 if(busy||!canPower())return;
 busy=true;setEnabled();status('録画予約を読み取り中');
 try{const r=await ensurePowerProbe().getReservations();scheduleNotice=!r.complete?'予約一覧を完全に取得できませんでした。':!r.ready?'この機種の直接予約APIを確認できません。TV番組表を使用してください。':!r.templates.length?'単発録画予約の設定値が確認できません。テレビで単発予約を1件作成し、再取得してください。':'予約APIを確認しました。番組表から時間指定予約が可能です（実機動作未検証）。';status(scheduleNotice);}
 catch(e){scheduleNotice=e.message;status(e.message);}finally{busy=false;render();}
};
async function reserveProgram(x){
 if(busy||!probe||!$('enable').checked)return;
 const t=recordingTemplates(probe.reservations)[Number($('schedule-template').value)];
 if(!t||!probe.recordingReady||x.start<=Date.now())return;
 if(!confirm(x.station+'\n'+x.title+'\n'+formatTime(x.start)+' – '+formatTime(x.end)+'\n単発・時間指定で録画予約しますか？ 放送時間変更には追従しません。'))return;
 busy=true;setEnabled();status('予約重複を確認中');
 try{const r=await probe.reserve(x,t);scheduleNotice=r.ok?'予約一覧で登録を確認しました。':'登録を確認できません。再送信せずテレビの予約一覧を確認してください。';status(scheduleNotice);}
 catch(e){scheduleNotice=e.message;status(e.message);}finally{busy=false;render();}
}
function render(){
 renderGuide();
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
 const recKey=recordingKey(r?.ircc_codes);$('record-list').dataset.unavailable=String(!recKey);$('record-list').onclick=()=>operate(()=>probe.key(recKey),'録画リスト');
 $('open-guide').dataset.unavailable=String(!available('GGuide'));$('open-guide').onclick=()=>operate(()=>probe.key('GGuide'),'TV番組表');
 const prime=primeUri(r?.applications);
 $('prime').dataset.unavailable=String(!prime);
 $('prime-help').hidden=!(connected||cached)||!!prime;
 $('prime').onclick=()=>operate(()=>probe.launch(prime),'Prime Video');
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
