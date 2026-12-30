import test from 'node:test';
import assert from 'node:assert/strict';
import {Bravia,Probe,privateIP} from '../public/api.mjs';
const PSK='mock-test-secret', URI='tv:isdbt?service=1';
function fake(){
 const calls=[];
 const fetcher=async(url,opt)=>{
   assert.ok(url.startsWith('http://192.168.1.10/sony/'));assert.equal(opt.headers['X-Auth-PSK'],PSK);assert.equal(opt.credentials,'omit');assert.equal(opt.redirect,'error');
   const service=url.split('/').at(-1);
   if(service==='ircc'){calls.push({service,opt});return new Response('<Envelope/>');}
   const p=JSON.parse(opt.body);calls.push({service,...p});let r;
   switch(p.method){
     case 'getSystemInformation':r=[{model:'KJ-65X8500E',psk:PSK}];break;
     case 'getSupportedApiInfo':r=[[{service:'custom',apis:[{name:'getCustom',versions:[{version:'2.0'}]}]}]];break;
     case 'getVersions':r=[['1.0','2.0']];break;
     case 'getMethodTypes':r=[['getSystemInformation',[],[],'1.0'],['setPlayContent',[],[],'1.0']];break;
     case 'getRemoteControllerInfo':r=[{},[{name:'Tv',value:'AAAA=='}]];break;
     case 'getApplicationList':r=[[{title:'YouTube',uri:'mock:youtube'}]];break;
     case 'getSchemeList':r=[[{scheme:'tv'}]];break;
     case 'getSourceList':r=[[{source:'tv:isdbt'}]];break;
     case 'getContentList':if(p.params[0].source==='tv:isdbt')r=[p.params[0].stIdx===0?[{uri:URI,title:'NHK総合',dispNum:'1',index:0}]:[]];break;
     case 'getPowerStatus':r=[{status:'standby'}];break;
     case 'setPlayContent':case 'setActiveApp':case 'setPowerStatus':r=[];break;
   }
   return Response.json(r===undefined?{error:[12,'unsupported']}:{result:r});
 };
 const client=new Bravia('192.168.1.10',PSK,{fetcher});
 return {client,calls,probe:new Probe(client)};
}
test('private IPv4 only',()=>{for(const ip of ['192.168.1.1','10.1.2.3','172.31.1.1'])assert.ok(privateIP(ip));for(const ip of ['8.8.8.8','172.32.1.1','https://192.168.1.1','192.168.1.1:80','192.168.1.01','127.0.0.1'])assert.equal(privateIP(ip),false);});
test('read-only full inventory, pagination, no PSK',async()=>{const {probe,calls}=fake();const r=await probe.run();assert.equal(r.channels['tv:isdbt'].status,'complete');assert.equal(r.channels['tv:isdbt'].entries[0].title,'NHK総合');assert.equal(r.channels['tv:isdbbs'].status,'failed');assert.equal(r.services.custom.advertised,true);assert.equal(r.ircc_codes.length,1);assert.equal(r.applications.length,1);assert.ok(!calls.some(x=>x.method?.startsWith('set')||x.service==='ircc'));assert.ok(!JSON.stringify(r).includes(PSK));});
test('quick list does not enumerate method types',async()=>{const {probe,calls}=fake();await probe.run({full:false});assert.ok(!calls.some(x=>x.method==='getMethodTypes'));});
test('write guard and explicit single control',async()=>{const {client,probe,calls}=fake();await assert.rejects(client.rpc('system','setPowerStatus'));await assert.rejects(client.rpc('avContent','setPlayContent'));await assert.rejects(client.ircc('Tv','AAAA=='));await probe.run({full:false});await assert.rejects(probe.tune('tv:unknown'));await probe.tune(URI);await probe.launch('mock:youtube');await probe.key('Tv');assert.equal(calls.filter(x=>x.method==='setPlayContent').length,1);assert.equal(calls.filter(x=>x.method==='setActiveApp').length,1);assert.equal(calls.filter(x=>x.service==='ircc').length,1);});
test('network/CORS failure stops early and retains diagnostic',async()=>{const c=new Bravia('192.168.1.10',PSK,{fetcher:async()=>{throw new TypeError('Failed to fetch');}});const r=await new Probe(c).run();assert.equal(r.requests.length,1);assert.equal(r.requests[0].error,'network_or_cors_or_permission');assert.ok(r.warnings.length);});
test('cancel retains report',async()=>{const controller=new AbortController();controller.abort();const c=new Bravia('192.168.1.10',PSK,{signal:controller.signal,fetcher:async()=>{throw Error('should not call');}});const r=await new Probe(c).run();assert.equal(r.requests.length,0);assert.ok(r.warnings.length);});
test('page limit is partial',async()=>{const {client}=fake();const r=await new Probe(client,{maxPages:1}).run({full:false});assert.equal(r.channels['tv:isdbt'].status,'partial');assert.equal(r.channels['tv:isdbt'].reason,'page_limit');});

test('default browser fetch is invoked with the global receiver',async()=>{
 const original=globalThis.fetch;
 try{
   globalThis.fetch=function(url,options){if(this!==globalThis)throw new TypeError('Illegal invocation');return Promise.resolve(Response.json({result:[{model:'KJ-65X8500E'}]}));};
   const client=new Bravia('192.168.1.10',PSK);
   const r=await client.rpc('system','getSystemInformation');
   assert.equal(r.ok,true);
 }finally{globalThis.fetch=original;}
});
test('diagnostic captures browser failure while masking PSK',async()=>{
 const c=new Bravia('192.168.1.10',PSK,{fetcher:async()=>{throw new TypeError('Failed to fetch '+PSK);}});
 const r=await c.rpc('system','getSystemInformation');
 assert.equal(r.error_detail,'Failed to fetch [REDACTED]');
});

import {makeProfile,normalizeProfile,inventoryFrom,restoreInventory,loadProfile,saveProfile,eraseProfile} from '../public/storage.mjs';
test('profile saves only opt-in PSK and approved inventory fields',()=>{
 const report={finished_at:'2026-12-27T00:00:00Z',requests:[{secret:'never store'}],device:{mac:'never store'},services:{avContent:{methods:[{name:'setPlayContent',version:'1.2',signature:['private data']},{name:'getContentList',version:'1.0'}]}},ircc_codes:[{name:'Tv',value:'AAAA==',extra:'discard'}],applications:[{title:'YouTube',uri:'mock:youtube',secret:'discard'}],channels:{'tv:isdbt':{status:'complete',entries:[{uri:URI,title:'NHK',dispNum:1,programTitle:'private viewing history'}]}}};
 const inv=inventoryFrom(report);
 assert.equal(inv.channels['tv:isdbt'].entries[0].dispNum,'1');
 assert.equal(inv.services.avContent.methods.length,1);
 assert.equal(inv.applications.length,1);
 assert.equal(inv.ircc_codes.length,1);
 assert.equal(JSON.stringify(inv).includes('private'),false);
 assert.equal(JSON.stringify(inv).includes('discard'),false);
 const p=makeProfile({ip:'192.168.1.10',psk:PSK,rememberPSK:false,inventory:inv});
 assert.equal(p.psk,'');assert.equal(p.rememberPSK,false);assert.ok(!JSON.stringify(p).includes(PSK));
 assert.equal(makeProfile({...p,psk:PSK,rememberPSK:true}).psk,PSK);
 assert.equal(normalizeProfile({...p,version:999}),null);
 assert.throws(()=>makeProfile({ip:'8.8.8.8',psk:PSK,rememberPSK:true}));
});
test('restore cached inventory permits explicit operation without automatic calls', async()=>{
 const {probe,calls}=fake();
 const inv=inventoryFrom({applications:[{title:'YouTube',uri:'mock:youtube'}],channels:{'tv:isdbt':{entries:[{uri:URI,title:'NHK',dispNum:'1'}],status:'complete'}},ircc_codes:[{name:'Tv',value:'AAAA=='}]});
 assert.equal(restoreInventory(probe,inv),true);assert.equal(probe.r.mode,'cached_inventory');
 assert.equal(probe.r.summary.requests_ok,0);assert.equal(calls.length,0);
 await probe.tune(URI);assert.equal(calls.filter(x=>x.method==='setPlayContent').length,1);
});
// Small IndexedDB-shaped test double exercising each transaction lifecycle.
function mockIndexedDB(){
 let value;
 return {open(){const request={result:{objectStoreNames:{contains:()=>true},close(){},transaction(){const tx={objectStore(){return {put(v){return complete(structuredClone(value=v));},get(){return complete(structuredClone(value));},delete(){value=undefined;return complete(undefined);}};}};function complete(output){const r={result:output};queueMicrotask(()=>{r.onsuccess?.();tx.oncomplete?.();});return r;}return tx;}}};queueMicrotask(()=>request.onsuccess?.());return request;}};
}
test('save, load, revoke PSK and erase profile through DB transactions',async()=>{
 const db=mockIndexedDB();
 assert.equal(await loadProfile(db),null);
 const p=makeProfile({ip:'192.168.1.10',psk:PSK,rememberPSK:true,inventory:null});
 await saveProfile(p,db);assert.deepEqual(await loadProfile(db),p);
 await saveProfile({...p,rememberPSK:false},db);const restored=await loadProfile(db);
 assert.equal(restored.psk,'');assert.equal(restored.ip,p.ip);
 await eraseProfile(db);assert.equal(await loadProfile(db),null);
});

test('power state is readable and explicit ON/OFF is sent exactly once each even without inventory',async()=>{
 const {probe,calls,client}=fake();
 assert.equal(calls.length,0);
 await assert.rejects(client.rpc('system','setPowerStatus',[{status:true}]));
 await assert.rejects(client.rpc('system','setPowerStatus',[{status:'true'}],'1.0',true));
 await assert.rejects(probe.power('on'));
 assert.equal(calls.length,0);
 const state=await probe.getPowerState();
 assert.equal(state.ok,true);assert.equal(probe.r.device.getPowerStatus.result[0].status,'standby');
 await probe.power(true);assert.equal(probe.r.device.getPowerStatus.ok,false);
 await probe.power(false);
 const writes=calls.filter(x=>x.method==='setPowerStatus');
 assert.deepEqual(writes.map(w=>w.params),[[{status:true}],[{status:false}]]);
 assert.equal(client.requests.filter(x=>x.mutation).length,2);
});
test('power uses the advertised API version and persists it with inventory',async()=>{
 const {probe,calls}=fake();
 probe.service('system').methods.push({name:'setPowerStatus',version:'1.2'});
 await probe.run({full:false});
 const inv=inventoryFrom(probe.r);
 assert.equal(inv.services.system.methods[0].version,'1.2');
 await probe.power(true);
 assert.equal(calls.find(x=>x.method==='setPowerStatus').version,'1.2');
});

import {visibleChannels,channelNumber} from '../public/channels.mjs';
test('terrestrial main list prefers primary services and preserves actual URIs',()=>{
 const ch=(dispNum,title)=>({dispNum,title,uri:'tv:isdbt?service='+dispNum});
 const entries=[ch('032','RCC2'),ch('011','NHK総合1'),ch('012','NHK総合2'),ch('０２１','Ｅテレ1'),ch('022','Eテレ2'),ch('101','10局'),ch('不明','局')];
 const main=visibleChannels(entries,'tv:isdbt');
 assert.deepEqual(main.map(x=>x.dispNum),['011','０２１','032','101','不明']);
 assert.deepEqual(main.map(x=>channelNumber(x,'tv:isdbt',true)),['1','2','3','10','不明']);
 assert.equal(main[0],entries[1]);
 assert.equal(visibleChannels(entries,'tv:isdbt',{mainOnly:false}).length,entries.length);
 assert.deepEqual(visibleChannels(entries,'tv:isdbt',{query:'０１２'}).map(x=>x.dispNum),['012']);
 assert.deepEqual(visibleChannels(entries,'tv:isdbt',{query:'eテレ'}).map(x=>x.dispNum),['０２１','022']);
 assert.equal(visibleChannels(entries,'tv:isdbbs').length,entries.length);
 assert.equal(channelNumber(entries[0],'tv:isdbbs',true),'032');
});

import {programRows,recordingKey,recordingTemplates,reservationParams} from '../public/guide.mjs';
test('guide excludes station-only rows, unknown URIs, expired programs and unzoned dates',()=>{
 const ch={uri:URI,title:'局名'};
 const channels={'tv:isdbt':{entries:[ch]}};
 const start='2099-01-01T12:00:00+09:00';
 const good={uri:URI,programTitle:'番組',startDateTime:start,durationSec:1800};
 assert.deepEqual(programRows([ch,good,{...good,uri:'tv:isdbt?other=1'},{...good,startDateTime:'2099-01-01T12:00:00'},{...good,startDateTime:'2000-01-01T00:00:00Z'}],channels).map(x=>x.title),['番組']);
 assert.equal(recordingKey([{name:'OneTouchView',value:'AAAA'}]),'OneTouchView');
 assert.equal(recordingKey([{name:'OneTouchView',value:'AAAA'},{name:'OneTouchView',value:'BBBB'}]),undefined);
 assert.equal(recordingTemplates([{type:'view',repeatType:'once',quality:''},{type:'record',repeatType:'daily',quality:'DR'}]).length,0);
 assert.throws(()=>reservationParams(programRows([good],channels)[0],{repeatType:'daily'}));
});
test('reservation discovery is read-only, conflict blocks write, accepted write verified with TV list',async()=>{
 const calls=[];let conflict=false,registered=false;
 const old={id:'old',type:'recording',uri:URI,title:'別番組',startDateTime:'2098-01-01T00:00:00+09:00',durationSec:1800,repeatType:'once',quality:'DR'};
 const raw={uri:URI,programTitle:'未来番組',startDateTime:'2099-01-01T12:00:00+09:00',durationSec:1800};
 let actual;
 const fetcher=async(url,opt)=>{
   const p=JSON.parse(opt.body);calls.push(p);
   if(p.method==='getMethodTypes')return Response.json({results:[['addSchedule',[],[],'1.0'],['getConflictScheduleList',[],[],'1.0']]});
   if(p.method==='getScheduleList')return Response.json({result:[p.params[0].stIdx?[]:[old,...(registered?[{id:'new',...actual}]:[])]]});
   if(p.method==='getConflictScheduleList')return Response.json({result:[conflict?[old]:[]]});
   if(p.method==='addSchedule'){actual=p.params[0];registered=true;return Response.json({result:[{annotation:0}]});}
   throw Error('unexpected method');
 };
 const p=new Probe(new Bravia('192.168.1.10',PSK,{fetcher}));
 p.r.channels['tv:isdbt']={entries:[{uri:URI,title:'局'}]};
 const r=await p.getReservations();assert.equal(r.ready,true);assert.ok(p.r.requests.every(x=>!x.mutation));
 const [program]=p.importGuide([raw]),[template]=r.templates;
 conflict=true;await assert.rejects(()=>p.reserve(program,template),/重複/);assert.equal(calls.filter(x=>x.method==='addSchedule').length,0);
 conflict=false;assert.equal((await p.reserve(program,template)).ok,true);
 assert.equal(calls.filter(x=>x.method==='addSchedule').length,1);assert.equal(actual.uri,URI);
 await assert.rejects(()=>p.reserve(program,template),/すでに/);
 assert.equal(calls.filter(x=>x.method==='addSchedule').length,1);
});

import {primeUri} from '../public/api.mjs';
test('Prime Video matches known names and package, never ambiguous entries',()=>{
  for(const title of ['Prime Video','Amazon ビデオ','Amazon Prime Video','プライム・ビデオ']){
    assert.equal(primeUri([{title,uri:'app:tv'}]),'app:tv');
  }
  assert.equal(primeUri([{title:'Amazon',uri:'app:com.amazon.amazonvideo.livingroom/Main'}]),'app:com.amazon.amazonvideo.livingroom/Main');
  assert.equal(primeUri([{title:'Amazon Music',uri:'music'}]),null);
  assert.equal(primeUri(['a','b'].map(uri=>({title:'Prime Video',uri}))),null);
});
test('Japanese search requires explicit action, sends once and omits text from diagnostics',async()=>{
  const query='アラバマ物語 第１話',calls=[],logs=[];
  const c=new Bravia('192.168.1.2',PSK,{onRequest:r=>logs.push(r),fetcher:async(url,opt)=>{
    assert.ok(url.endsWith('/sony/appControl'));
    calls.push(JSON.parse(opt.body));
    return Response.json(calls.length===1?{result:[0]}:{error:[7,query]});
  }});
  await assert.rejects(c.sendSearch(query));
  await assert.rejects(c.sendSearch(' ',true));
  assert.ok((await c.sendSearch(query,true)).ok);
  assert.deepEqual(calls[0],{method:'setTextForm',version:'1.0',id:1,params:[query]});
  await assert.rejects(c.sendSearch(query,true),/キーボード/);
  assert.equal(calls.length,2);
  assert.ok(!JSON.stringify([c.requests,logs]).includes(query));
});
