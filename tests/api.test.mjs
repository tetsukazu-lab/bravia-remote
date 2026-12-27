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
     case 'setPlayContent':case 'setActiveApp':r=[];break;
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
