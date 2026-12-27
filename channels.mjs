// Preserve every TV-provided URI. Group only terrestrial three-digit services.
export const normalized=value=>String(value??'').normalize('NFKC').trim();
const number=ch=>normalized(ch.dispNum);
const compare=(a,b)=>number(a).localeCompare(number(b),'ja',{numeric:true})||normalized(a.title).localeCompare(normalized(b.title),'ja');
const terrestrialGroup=ch=>/^\d{3}$/.test(number(ch))?number(ch).slice(0,2):null;
export function channelNumber(ch,source,mainOnly){
 const group=source==='tv:isdbt'&&mainOnly?terrestrialGroup(ch):null;
 return group===null?number(ch)||'TV':String(Number(group));
}
export function visibleChannels(entries,source,{mainOnly=true,query=''}={}){
 const q=normalized(query).toLowerCase();
 const sorted=[...entries].sort(compare);
 // Explicit search includes subchannels even when "主要局" is selected.
 if(q)return sorted.filter(ch=>[ch.title,ch.dispNum,channelNumber(ch,source,true)].some(v=>normalized(v).toLowerCase().includes(q)));
 if(source!=='tv:isdbt'||!mainOnly)return sorted;
 const groups=new Map(), result=[];
 for(const ch of sorted){
   const group=terrestrialGroup(ch);
   if(group===null){result.push(ch);continue;}
   if(!groups.has(group)||number(ch).endsWith('1'))groups.set(group,ch);
 }
 return [...groups.values(),...result].sort(compare);
}
