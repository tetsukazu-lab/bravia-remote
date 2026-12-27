// Program titles must be explicit, never infer them from a station name.
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;
export function programRows(rows,channels,now=Date.now()){
 const known=new Map(Object.values(channels??{}).flatMap(b=>b.entries??[]).map(x=>[x.uri,x]));
 const out=new Map();
 for(const x of rows??[]){
   if(!x||!known.has(x.uri)||!iso.test(x.startDateTime??'')||typeof x.programTitle!=='string'||!x.programTitle.trim())continue;
   const start=Date.parse(x.startDateTime),duration=x.durationSec;
   if(!Number.isFinite(start)||!Number.isInteger(duration)||duration<=0||duration>86400||start+duration*1000<=now)continue;
   const p={uri:x.uri,title:x.programTitle.trim(),station:known.get(x.uri).title||x.uri,startDateTime:x.startDateTime,start,durationSec:duration,end:start+duration*1000};
   out.set(p.uri+'|'+p.start,p);
 }
 return [...out.values()].sort((a,b)=>a.start-b.start||a.station.localeCompare(b.station,'ja'));
}
export function recordingKey(codes){
 const aliases=['OneTouchView','RecordedTitleList','RecList','RecordedList'];
 return aliases.find(n=>new Set((codes??[]).filter(k=>k.name.toLowerCase()===n.toLowerCase()).map(k=>k.value)).size===1);
}
const oneTime=v=>typeof v==='string'&&/^(once|oneTime|single|none|noRepeat|off|no)$/i.test(v);
export function recordingTemplates(schedules){
 const unique=new Map();
 for(const x of schedules??[]){
   if(typeof x?.type!=='string'||!/^(record|recording|rec|timerRecording)$/i.test(x.type)||!oneTime(x.repeatType)||typeof x.quality!=='string')continue;
   const t={type:x.type,repeatType:x.repeatType,quality:x.quality};
   unique.set(JSON.stringify(t),t);
 }
 return [...unique.values()];
}
export function reservationParams(p,t,now=Date.now()){
 if(!p||!t||!oneTime(t.repeatType)||p.start<=now||!Number.isInteger(p.durationSec)||p.durationSec<=0||p.durationSec>86400||!iso.test(p.startDateTime)||Date.parse(p.startDateTime)!==p.start)throw Error('将来の番組と単発予約の設定が必要です。');
 return {type:t.type,uri:p.uri,title:p.title,startDateTime:p.startDateTime,durationSec:p.durationSec,repeatType:t.repeatType,quality:t.quality};
}
export function sameReservation(row,p){
 return row?.uri===p.uri&&Date.parse(row.startDateTime)===Date.parse(p.startDateTime)&&row.durationSec===p.durationSec;
}
export const formatTime=ms=>new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(ms);
