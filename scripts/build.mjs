import {cpSync,readFileSync,writeFileSync,readdirSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
const files=readdirSync('public').sort();const hash=createHash('sha256');
for(const f of files){hash.update(f);hash.update(readFileSync('public/'+f));}
rmSync('dist',{recursive:true,force:true});cpSync('public','dist',{recursive:true});
writeFileSync('dist/sw.js',readFileSync('dist/sw.js','utf8').replace('__BUILD_HASH__',hash.digest('hex').slice(0,16)));
writeFileSync('dist/.nojekyll','');console.log('Built dist');
