import {programRows,recordingTemplates,reservationParams,sameReservation} from './guide.mjs';
export const SERVICES = ['guide','system','avContent','appControl','audio','video','cec','accessControl','recording','browser','encryption','notification'];
export const READ = new Set(['getSupportedApiInfo','getServiceProtocols','getVersions','getMethodTypes','getSystemInformation','getInterfaceInformation','getPowerStatus','getRemoteControllerInfo','getApplicationList','getSchemeList','getSourceList','getContentList','getPlayingContentInfo','getVolumeInformation','getScheduleList','getConflictScheduleList','getSupportedRepeatType']);
const writes = new Set(['avContent/setPlayContent','appControl/setActiveApp','system/setPowerStatus','recording/addSchedule']);
const versionRE = /^\d+\.\d+$/;
const serviceRE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const uniq = values => [...new Set(values)];
function* walk(o) {
  yield o;
  if (o && typeof o === 'object') for (const v of Object.values(o)) yield* walk(v);
}
const objects = o => [...walk(o)].filter(x=>x && typeof x==='object' && !Array.isArray(x));
const result = r => r.ok ? (r.response.result??r.response.results) : [];
function clean(o, psk) {
  if (Array.isArray(o)) return o.map(x=>clean(x,psk));
  if (o && typeof o==='object') return Object.fromEntries(Object.entries(o).map(([k,v])=>[k,/^(x[-_]auth[-_]psk|psk|pre[-_]?shared[-_]?key|authorization|cookie|set-cookie)$/i.test(k)?'[REDACTED]':clean(v,psk)]));
  if (typeof o === 'string') return o === psk ? '[REDACTED]' : psk.length>=6 ? o.split(psk).join('[REDACTED]') : o;
  return o;
}
export function privateIP(ip) {
  const p=ip.trim().split('.');
  if(p.length!==4 || p.some(x=>!(/^(0|[1-9]\d{0,2})$/.test(x))||+x>255)) return false;
  const [a,b]=p.map(Number);
  return a===10||a===172&&b>=16&&b<=31||a===192&&b===168||a===169&&b===254;
}
export function primeUri(apps=[]){
  const matches=apps.filter(a=>/^(?:(?:amazon|アマゾン)?(?:primevideo|プライムビデオ)|amazonvideo|amazonビデオ|amazoninstantvideo|アマゾンビデオ)$/i.test(a.title.normalize('NFKC').replace(/[\s・-]/g,'')) ||
    /(?:^|[:/=])com\.amazon\.amazonvideo\.livingroom(?:[/?&#]|$)/i.test(a.uri));
  const ids=uniq(matches.map(a=>a.uri).filter(Boolean));
  return ids.length===1?ids[0]:null;
}
export class Bravia {
  #psk; #fetch; #seq=0;
  constructor(ip,psk,{timeout=4000,fetcher=globalThis.fetch.bind(globalThis),signal,onRequest=()=>{}}={}) {
    if(!privateIP(ip)) throw Error('家庭内LANのIPv4アドレスを入力してください。');
    if(!psk||!/^[\x20-\x7e]+$/.test(psk)) throw Error('PSKを入力してください（ASCII文字）。');
    this.ip=ip.trim(); this.#psk=psk; this.#fetch=fetcher; this.timeout=timeout; this.signal=signal; this.onRequest=onRequest; this.requests=[];
  }
  async exchange(path,body,headers,meta,soap=false) {
    if(this.signal?.aborted) throw new DOMException('Cancelled','AbortError');
    const c=new AbortController();
    const abort=()=>c.abort();
    this.signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(()=>c.abort(),this.timeout);
    const started=performance.now(), item={...meta,at:new Date().toISOString(),ok:false};
    try {
      const resp=await this.#fetch('http://'+this.ip+path,{method:'POST',headers:{...headers,'X-Auth-PSK':this.#psk},body,mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',targetAddressSpace:'local',signal:c.signal});
      item.http_status=resp.status;
      const raw=await resp.text();
      if(soap) {
        item.ok=resp.ok&&!/<(?:[\w.-]+:)?Fault(?:\s|>)/i.test(raw);
        if(!item.ok)item.error='soap_or_http_error';
      } else {
        try {item.response=clean(JSON.parse(raw),this.#psk);} catch {item.error='non_json_response';}
        if(!resp.ok)item.error='http_error';
        else if(item.response?.error)item.error='api_error';
        else if(item.response && (Object.hasOwn(item.response,'result')||meta.request?.method==='getMethodTypes'&&Object.hasOwn(item.response,'results')))item.ok=true;
        else item.error??='unexpected_response';
      }
    } catch(e) {
      item.error=c.signal.aborted?'timeout_or_abort':'network_or_cors_or_permission';
      // Preserve browser error detail (without the credential) for diagnosis.
      item.error_detail=String(e?.message??e?.name??'Unknown error').split(this.#psk).join('[REDACTED]').slice(0,300);
    } finally {
      clearTimeout(timer); this.signal?.removeEventListener('abort',abort);
      item.elapsed_ms=Math.round(performance.now()-started);
      if(meta.request?.method==='setTextForm'){
        // A TV may echo user input even in an error response.
        item.keyboardInactive=Number(item.response?.error?.[0])===7;
        item.ok=item.ok&&item.response?.result?.[0]===0;
        delete item.response;delete item.error_detail;
      }
      this.requests.push(item); this.onRequest(item);
    }
    if(this.signal?.aborted) throw new DOMException('Cancelled','AbortError');
    return item;
  }
  async rpc(service,method,params=[],version='1.0',explicit=false) {
    if(!serviceRE.test(service)||!(READ.has(method)&&!explicit||explicit&&writes.has(service+'/'+method)))throw Error('許可されていないAPIです。');
    if(service==='system'&&method==='setPowerStatus'&&(!Array.isArray(params)||params.length!==1||typeof params[0]?.status!=='boolean'))throw Error('電源状態はONまたはOFFで指定してください。');
    const p={method,params,id:++this.#seq}; if(version!==null)p.version=version;
    return this.exchange('/sony/'+service,JSON.stringify(p),{'Content-Type':'application/json'},{service,request:p,mutation:explicit});
  }
  async sendSearch(text,explicit=false){
    if(!explicit||typeof text!=='string'||!text.trim()||text.length>120||/[\x00-\x1f]/.test(text))throw Error('検索語を1〜120文字で入力してください。');
    const request={method:'setTextForm',version:'1.0',id:++this.#seq};
    const call=await this.exchange('/sony/appControl',JSON.stringify({...request,params:[text]}),{'Content-Type':'application/json'},{service:'appControl',request,mutation:true});
    if(call.keyboardInactive)throw Error('テレビの検索欄を選んでキーボードを開いてください。アプリ独自のキーボードには送れない場合があります。');
    if(!call.ok)throw Error('文字送信を確認できません。テレビの検索欄をご確認ください。機種やアプリによっては非対応です。');
    return call;
  }
  async ircc(key,code,explicit=false) {
    if(!explicit||!code||!/^[A-Za-z0-9+/=]+$/.test(code))throw Error('明示的な操作と取得済みIRCCコードが必要です。');
    const body='<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:X_SendIRCC xmlns:u="urn:schemas-sony-com:service:IRCC:1"><IRCCCode>'+code+'</IRCCCode></u:X_SendIRCC></s:Body></s:Envelope>';
    return this.exchange('/sony/ircc',body,{'Content-Type':'text/xml; charset=UTF-8','SOAPACTION':'"urn:schemas-sony-com:service:IRCC:1#X_SendIRCC"'},{service:'ircc',key,mutation:true},true);
  }
}
export class Probe {
  constructor(client,{maxPages=30,onProgress=()=>{}}={}) {
    this.c=client;this.maxPages=maxPages;this.progress=onProgress;this.programs=[];this.reservations=[];this.recordingReady=false;
    this.r={schema_version:1,started_at:new Date().toISOString(),target:{ip:client.ip,expected_model:'KJ-65X8500E'},mode:'read_only',services:Object.create(null),device:{},ircc_codes:[],applications:[],broadcast_sources:[],channels:Object.create(null),collection:{},requests:client.requests,warnings:[]};
  }
  service(name){return this.r.services[name]??={advertised:false,reachable:false,versions:[],methods:[],protocols:[]};}
  method(info,name,version,extra={}){
    if(typeof name!=='string'||!versionRE.test(version))return;
    const row=info.methods.find(x=>x.name===name&&x.version===version);
    if(row)Object.assign(row,extra);else info.methods.push({name,version,...extra});
  }
  versions(service,method){return uniq(['1.0',...this.service(service).methods.filter(m=>m.name===method).map(m=>m.version)]);}
  async read(s,m,p=[]){
    let call;for(const v of this.versions(s,m)){call=await this.c.rpc(s,m,p,v);if(call.ok){this.service(s).reachable=true;break;}}return call;
  }
  async introspect(){
    const services=new Set(SERVICES);
    let guide=await this.c.rpc('guide','getSupportedApiInfo',[{services:[]}]);
    if(!guide.ok)guide=await this.c.rpc('guide','getSupportedApiInfo');
    const protocols=await this.c.rpc('guide','getServiceProtocols');
    for(const e of objects([result(guide),result(protocols)])){
      const n=e.service??e.serviceName;
      if(typeof n!=='string'||!serviceRE.test(n)||services.size>=40&&!services.has(n))continue;
      services.add(n);const info=this.service(n);info.advertised=true;
      if(Array.isArray(e.protocols))info.protocols=e.protocols;
      for(const a of Array.isArray(e.apis)?e.apis:[])for(const v of Array.isArray(a?.versions)?a.versions:[])this.method(info,a.name,typeof v==='string'?v:v?.version,{metadata:v});
    }
    const readMeta=async(s,m,p)=>{let a=await this.c.rpc(s,m,p);if(!a.ok)a=await this.c.rpc(s,m,p,null);return a;};
    for(const s of services){
      this.progress('サービス: '+s);
      const info=this.service(s), v=await readMeta(s,'getVersions',[]), all=await readMeta(s,'getMethodTypes',['']);
      const ingest=a=>{for(const row of walk(result(a)))if(Array.isArray(row)&&row.length>=4&&typeof row[0]==='string'&&typeof row[3]==='string'&&versionRE.test(row[3]))this.method(info,row[0],row[3],{signature:row});};
      ingest(all);
      const versions=uniq([...walk(result(v))].filter(x=>typeof x==='string'&&versionRE.test(x)).concat(info.methods.map(m=>m.version)));
      for(const ver of (versions.length?versions:['1.0']).slice(0,20))ingest(await readMeta(s,'getMethodTypes',[ver]));
      info.versions=uniq([...versions,...info.methods.map(m=>m.version)]);info.reachable=this.c.requests.some(x=>x.service===s&&x.ok);
      info.methods.sort((a,b)=>a.name.localeCompare(b.name)||a.version.localeCompare(b.version));
    }
  }
  async channels(source){
    const b=this.r.channels[source]={entries:[],status:'partial',pages:0,count:0};let start=0;const seen=new Set();
    for(let i=0;i<this.maxPages;i++){
      let a=await this.read('avContent','getContentList',[{source,stIdx:start,cnt:50}]);
      if(!a.ok)a=await this.read('avContent','getContentList',[{uri:source,stIdx:start,cnt:50}]);
      if(!a.ok){b.status=i?'partial':'failed';b.reason='request_failed';break;}
      let rows=result(a);if(Array.isArray(rows)&&rows.length===1&&Array.isArray(rows[0]))rows=rows[0];
      if(!Array.isArray(rows)||rows.some(x=>!x||typeof x.uri!=='string')){b.reason='unexpected_content_shape';break;}
      b.pages++;if(!rows.length){b.status='complete';break;}
      let added=0;for(const x of rows)if(!seen.has(x.uri)){seen.add(x.uri);b.entries.push(x);added++;}
      b.count=b.entries.length;if(!added){b.reason='repeated_page';break;}
      start=Math.max(start+rows.length,...rows.map(x=>Number.isInteger(x.index)&&x.index>=start?x.index+1:0));
      if(i===this.maxPages-1)b.reason='page_limit';
    }
  }
  async run({full=true}={}){
    try {
      this.progress('接続確認');
      const first=await this.read('system','getSystemInformation');
      this.r.device.getSystemInformation={ok:first.ok,result:result(first)};
      if(!first.ok&&['network_or_cors_or_permission','timeout_or_abort'].includes(first.error)){
        this.r.warnings.push('最初の接続に失敗。IP・Wi-Fi・PSK・ローカルネットワーク権限・CORSを確認。');return this.r;
      }
      if(full)await this.introspect();
      for(const [s,m] of [['system','getInterfaceInformation'],['system','getPowerStatus'],['avContent','getPlayingContentInfo'],['audio','getVolumeInformation']]){
        this.progress(m);const a=await this.read(s,m);this.r.device[m]={ok:a.ok,result:result(a)};
      }
      for(const [s,m,k,fields] of [['system','getRemoteControllerInfo','ircc_codes',['name','value']],['appControl','getApplicationList','applications',['title','uri']]]){
        this.progress(m);const a=await this.read(s,m);this.r[k]=objects(result(a)).filter(x=>fields.every(f=>typeof x[f]==='string'));this.r.collection[k]={ok:a.ok,count:this.r[k].length};
      }
      const scheme=await this.read('avContent','getSchemeList'), src=await this.read('avContent','getSourceList',[{scheme:'tv'}]);
      this.r.collection.schemes={ok:scheme.ok,result:result(scheme)};this.r.collection.source_list={ok:src.ok,result:result(src)};
      const found=uniq(objects(result(src)).map(x=>x.source).filter(x=>typeof x==='string'&&x.startsWith('tv:')));
      for(const source of uniq([...found,'tv:isdbt','tv:isdbbs','tv:isdbcs'])){
        this.progress('放送局: '+source);this.r.broadcast_sources.push({source,origin:found.includes(source)?'reported':'fallback_candidate'});await this.channels(source);
      }
      return this.r;
    } catch(e) {this.r.warnings.push(e.name==='AbortError'?'調査を中断しました。':'調査が途中で終了しました。');return this.r;}
    finally {
      this.r.finished_at=new Date().toISOString();this.r.summary={requests_ok:this.c.requests.filter(x=>x.ok).length,requests_failed:this.c.requests.filter(x=>!x.ok).length,services:Object.values(this.r.services).filter(x=>x.reachable).length,methods:Object.values(this.r.services).reduce((n,x)=>n+x.methods.length,0),ircc_codes:this.r.ircc_codes.length,applications:this.r.applications.length,channels:Object.values(this.r.channels).reduce((n,x)=>n+x.count,0)};
    }
  }
  async getGuide(){
    // Read the current service without changing channel. Other program rows are
    // included only when the TV returns an explicit program title and time.
    const call=await this.read('avContent','getPlayingContentInfo');
    if(call.ok)this.r.device.getPlayingContentInfo={ok:true,result:result(call)};
    const rows=[...objects(result(call))];
    for(const source of Object.keys(this.r.channels)){
      // A station list is not an EPG. Inspect returned fields only; never
      // tune through stations or infer a title from the channel label.
      const count=this.r.channels[source].entries.length;
      for(let start=0;start<count&&start<500;start+=50){
        let a=await this.read('avContent','getContentList',[{source,stIdx:start,cnt:50}]);
        if(!a.ok)a=await this.read('avContent','getContentList',[{uri:source,stIdx:start,cnt:50}]);
        if(!a.ok)break;
        rows.push(...objects(result(a)));
      }
    }
    this.programs=programRows(rows,this.r.channels);
    return {ok:call.ok,programs:this.programs};
  }
  importGuide(rows){
    this.programs=programRows(rows,this.r.channels);
    return this.programs;
  }
  async getReservations(){
    this.recordingReady=false;this.reservations=[];
    // Only advertised 1.0 time-based reservation is supported, never guess
    // newer signatures or send a speculative mutation.
    const meta=await this.c.rpc('recording','getMethodTypes',['1.0']);
    if(meta.ok)for(const row of walk(result(meta)))if(Array.isArray(row)&&row.length>=4&&typeof row[0]==='string')this.method(this.service('recording'),row[0],row[3],{signature:row});
    let complete=false;
    for(let start=0;start<500;){
      const call=await this.read('recording','getScheduleList',[{stIdx:start,cnt:50}]);
      if(!call.ok)break;
      let rows=result(call);if(Array.isArray(rows)&&rows.length===1&&Array.isArray(rows[0]))rows=rows[0];
      if(!Array.isArray(rows)||rows.some(x=>!x||typeof x.id!=='string'))break;
      if(!rows.length){complete=true;break;}
      if(rows.some(x=>this.reservations.some(y=>y.id===x.id)))break;
      this.reservations.push(...rows);start+=rows.length;

    }
    const methods=this.service('recording').methods;
    this.recordingReady=complete&&meta.ok&&methods.some(x=>x.name==='addSchedule'&&x.version==='1.0')&&methods.some(x=>x.name==='getConflictScheduleList'&&x.version==='1.0');
    return {complete,ready:this.recordingReady,templates:recordingTemplates(this.reservations),reservations:this.reservations};
  }
  async reserve(program,template){
    if(!this.recordingReady||!this.programs.includes(program)||!recordingTemplates(this.reservations).some(t=>JSON.stringify(t)===JSON.stringify(template)))throw Error('取得済み番組とテレビの単発予約設定を選択してください。');
    const p=reservationParams(program,template);
    if(this.reservations.some(x=>sameReservation(x,p)))throw Error('同じ時間帯の予約がすでにあります。');
    const existing=await this.getReservations();
    if(!existing.complete||!existing.ready||!existing.templates.some(t=>JSON.stringify(t)===JSON.stringify(template)))throw Error('予約状況または単発設定を確認できません。');
    if(existing.reservations.some(x=>sameReservation(x,p)))throw Error('同じ予約がすでにあります。');
    const {type,quality,...conflictParams}=p;
    const conflict=await this.c.rpc('recording','getConflictScheduleList',[conflictParams],'1.0');
    if(!conflict.ok||!(Array.isArray(result(conflict))&&(result(conflict).length===0||result(conflict).length===1&&Array.isArray(result(conflict)[0])&&result(conflict)[0].length===0)))throw Error('予約の重複があるか、確認できません。テレビの番組表で確認してください。');
    // Exactly one explicit write; no retry even if response is lost.
    const call=await this.c.rpc('recording','addSchedule',[p],'1.0',true);
    this.recordingReady=false;
    if(!call.ok)return {ok:false};
    // API acceptance/annotation does not by itself prove registration.
    const updated=await this.getReservations();
    return {ok:updated.complete&&updated.reservations.some(x=>sameReservation(x,p))};
  }
  async getPowerState(){
    const call=await this.read('system','getPowerStatus');
    this.r.device.getPowerStatus={ok:call.ok,result:result(call)};
    return call;
  }
  async power(on){
    if(typeof on!=='boolean')throw Error('電源状態はONまたはOFFで指定してください。');
    const call=await this.c.rpc('system','setPowerStatus',[{status:on}],this.controlVersion('system','setPowerStatus'),true);
    // API acceptance is not proof of the physical state. A fresh read is required.
    this.r.device.getPowerStatus={ok:false,result:[]};
    return call;
  }
  async tune(uri){if(!Object.values(this.r.channels).some(b=>b.entries.some(x=>x.uri===uri)))throw Error('取得済み放送局を選択してください。');return this.c.rpc('avContent','setPlayContent',[{uri}],this.controlVersion('avContent','setPlayContent'),true);}
  async launch(uri){if(!this.r.applications.some(a=>a.uri===uri))throw Error('取得済みアプリを選択してください。');return this.c.rpc('appControl','setActiveApp',[{uri}],this.controlVersion('appControl','setActiveApp'),true);}
  controlVersion(s,m){const vs=this.service(s).methods.filter(x=>x.name===m).map(x=>x.version);return !vs.length||vs.includes('1.0')?'1.0':vs[0];}
  async key(name){const codes=uniq(this.r.ircc_codes.filter(x=>x.name.toLowerCase()===name.toLowerCase()).map(x=>x.value));if(codes.length!==1)throw Error('対象IRCCキーが未取得、または一意ではありません。');return this.c.ircc(name,codes[0],true);}
}
