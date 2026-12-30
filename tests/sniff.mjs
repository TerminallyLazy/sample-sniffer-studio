import { makeDemo } from './fixture.js'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'
const read=n=>readFileSync(new URL('../src/'+n,import.meta.url),'utf8')
function fixture(){
  const state={}
  const load=Function('window','document','makeDemo',[
    ...['dsp.js','forensics.js'].map(read),
    ...['state.ts','sniff.ts'].map(f=>stripTypeScriptTypes(read(f))),
    `const page='rack',device='sniff'
     let reduced={matches:true}
     p=makeDemo()
     p.slices=[];p.clips=[]
     return {p,forensics,subtractPassage,compareSignal,secondSignal,
       use(start,duration,result,remaining=false){
          sniffStart=start;sniffSpan=duration;sniffRank=result;sniffLive=null;sniffChoice=0;sniffResidual=remaining
       }}`
  ].join('\n'))
  return load({addEventListener(type,f){state[type]=f}},{getElementById(){}},makeDemo)
}
test('Remainder removes the aligned recovered phrase while preserving percussion, source audio and polarity',async()=>{
  const f=fixture(),{p,forensics}=f,original=p.target.pcm.slice()
  const ranked=await forensics.rank(p,{start:1.5,duration:.5})
  assert.ok(ranked.results[0].reverse)
  f.use(1.5,.5,ranked,true)
  const target=original.subarray(66150,88200)
  const check=f.compareSignal(),rest=f.secondSignal()
  assert.equal(rest.length,target.length)
  for(let i=0;i<rest.length;i++)assert.ok(Math.abs(rest[i]+check[i]-target[i])<1e-6)
  assert.ok(forensics.inspect(rest).rmsDbfs<forensics.inspect(target).rmsDbfs-5)
  assert.deepEqual(p.target.pcm,original)
  const other=await forensics.rank({target:{id:'r',pcm:rest},refs:p.refs.filter(a=>a.id!==ranked.results[0].asset)},{duration:.5})
  assert.equal(other.results.length,2)
  assert.ok(other.results.every(r=>r.scoreLabel!=='Aligned'))
})
test('A second independent phrase survives subtraction and can be tested against remaining references',async()=>{
  const f=fixture(),{p,forensics}=f
  const [a,b,c]=p.refs
  const clip=a.pcm.slice(0,22050),second=b.pcm.subarray(44100,66150)
  const pair=clip.map((v,i)=>v+.27*second[i])
  const rest=f.subtractPassage(pair,clip)
  const x=await forensics.rank({target:{id:'passage',pcm:rest},refs:[b,c]},{duration:.5})
  assert.equal(x.results[0].asset,b.id)
  assert.ok(x.results[0].correlation>.98)
})

