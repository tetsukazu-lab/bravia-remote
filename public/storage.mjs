import {privateIP} from './api.mjs';

const DB='bravia-remote-settings';
const STORE='profiles';
const KEY='active';
const VERSION=1;
const text=x=>typeof x==='string'?x:'';
const pskValid=x=>typeof x==='string'&&/^[\x20-\x7e]+$/.test(x);

// Persist only the data needed to operate the remote. Never keep raw responses,
// request logs, device identifiers, current viewing history or browser errors.
export function inventoryFrom(report) {
  if(!report||typeof report!=='object')return null;
  const services=Object.create(null);
  for(const [service,method] of [['system','setPowerStatus'],['avContent','setPlayContent'],['appControl','setActiveApp']]){
    const methods=(Array.isArray(report.services?.[service]?.methods)?report.services[service].methods:[])
      .filter(x=>x?.name===method&&typeof x.version==='string'&&/^\d+\.\d+$/.test(x.version))
      .map(x=>({name:x.name,version:x.version}));
    services[service]={advertised:false,reachable:false,versions:[...new Set(methods.map(x=>x.version))],methods,protocols:[]};
  }
  const ircc_codes=(Array.isArray(report.ircc_codes)?report.ircc_codes:[])
    .filter(x=>typeof x?.name==='string'&&typeof x.value==='string'&&/^[A-Za-z0-9+/=]+$/.test(x.value))
    .map(x=>({name:x.name,value:x.value}));
  const applications=(Array.isArray(report.applications)?report.applications:[])
    .filter(x=>typeof x?.title==='string'&&typeof x.uri==='string')
    .map(x=>({title:x.title,uri:x.uri}));
  const channels=Object.create(null);
  for(const [source,b] of Object.entries(report.channels??{})){
    if(!source.startsWith('tv:')||!Array.isArray(b?.entries))continue;
    const entries=b.entries.filter(x=>typeof x?.uri==='string'&&x.uri.startsWith('tv:'))
      .map(x=>({uri:x.uri,title:text(x.title),dispNum:typeof x.dispNum==='number'?String(x.dispNum):text(x.dispNum)}));
    channels[source]={entries,count:entries.length,status:['complete','partial','failed'].includes(b.status)?b.status:'partial',pages:0};
  }
  if(!ircc_codes.length&&!applications.length&&!Object.values(channels).some(b=>b.count))return null;
  return {saved_at:text(report.saved_at)||text(report.finished_at)||new Date().toISOString(),services,ircc_codes,applications,channels};
}

export function normalizeProfile(value) {
  if(!value||value.version!==VERSION||typeof value.ip!=='string'||!privateIP(value.ip))return null;
  const rememberPSK=value.rememberPSK===true&&pskValid(value.psk);
  return {version:VERSION,ip:value.ip.trim(),rememberPSK,psk:rememberPSK?value.psk:'',inventory:inventoryFrom(value.inventory)};
}

export function makeProfile({ip,psk,rememberPSK,inventory}) {
  if(typeof ip!=='string'||!privateIP(ip))throw Error('家庭内LANのIPv4アドレスを入力してください。');
  if(rememberPSK&&!pskValid(psk))throw Error('PSKを入力してください（ASCII文字）。');
  return normalizeProfile({version:VERSION,ip,psk,rememberPSK,inventory});
}

function openDB(factory=globalThis.indexedDB){
  return new Promise((resolve,reject)=>{
    if(!factory){reject(Error('このブラウザでは保存できません。'));return;}
    const r=factory.open(DB,VERSION);
    r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(STORE))r.result.createObjectStore(STORE);};
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??Error('保存先を開けません。'));
    r.onblocked=()=>reject(Error('他のタブを閉じてから再試行してください。'));
  });
}
async function transaction(mode,action,factory){
  const db=await openDB(factory);
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,mode);
    let output;
    tx.oncomplete=()=>resolve(output);
    tx.onabort=()=>reject(tx.error??Error('保存処理が中断されました。'));
    tx.onerror=()=>reject(tx.error??Error('保存処理に失敗しました。'));
    const r=action(tx.objectStore(STORE));
    r.onsuccess=()=>{output=r.result;};
  });}finally{db.close();}
}
export async function loadProfile(factory){return normalizeProfile(await transaction('readonly',s=>s.get(KEY),factory));}
export async function saveProfile(value,factory){const profile=normalizeProfile(value);if(!profile)throw Error('保存する接続設定が不正です。');await transaction('readwrite',s=>s.put(profile,KEY),factory);return profile;}
export async function eraseProfile(factory){await transaction('readwrite',s=>s.delete(KEY),factory);}

export function restoreInventory(probe,inventory) {
  const i=inventoryFrom(inventory);if(!i)return false;
  const r=probe.r;
  Object.assign(r,i,{mode:'cached_inventory',warnings:['保存済み一覧です。現在の接続状態は未確認です。']});
  r.summary={requests_ok:0,requests_failed:0,services:0,methods:0,ircc_codes:i.ircc_codes.length,applications:i.applications.length,channels:Object.values(i.channels).reduce((n,b)=>n+b.count,0)};
  return true;
}
