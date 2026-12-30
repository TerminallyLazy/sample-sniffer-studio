import fs from 'node:fs'
import {makeDemo} from '../tests/fixture.js'
const code = ['analysis','dsp'].map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n')
const {analyze, renderMix, encodeWav}=new Function(code+'\nreturn {analyze,renderMix,encodeWav}')()
fs.mkdirSync('examples',{recursive:true})
for(const v of [0,2]){
 const {target,refs}=makeDemo(v)
 const {slices,clips}=analyze(target,refs)
 const write=(name,pcm)=>fs.writeFileSync('examples/'+name+'.wav',new Uint8Array(encodeWav(pcm)))
 write(target.name,target.pcm)
 write(target.name+' - Rebuild',renderMix(refs,slices,clips,0,4))
 if(!v)for (const a of refs)write(a.name,a.pcm)
}
