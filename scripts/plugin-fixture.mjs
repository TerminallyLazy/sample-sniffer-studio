// SPDX-License-Identifier: MIT
// A self-contained calibration session. Only the four sound waves are saved.
import {readFileSync} from 'node:fs'

const hz=44100
const frame=seconds=>Math.round(seconds*hz)

function texture(id,name,seed,shape){
 function noise(){
  seed^=seed<<13
  seed^=seed>>>17
  seed^=seed<<5
  return seed/2147483648
 }
 const pcm=new Float32Array(3*hz)
 let peak=0
 for(let i=0;i<pcm.length;i++){
  const fade=Math.min(1,i/882,(pcm.length-1-i)/882)
  pcm[i]=shape(noise,i/hz)*fade
  peak=Math.max(peak,Math.abs(pcm[i]))
 }
 for(let i=0;i<pcm.length;i++)pcm[i]*=.74/peak
 return {id,name,pcm}
}

function shoreline(){
 // Breaking water, scattered pebbles and receding water use independent
 // streams of noise. No oscillators, external recordings or rhythmic grid.
 let spray=0,foam=0,drop=0,stone=0,swell=0,deep=0
 const surf=texture('surf','Surf',723437,(noise,t)=>{
  const wave=1-((t-1.5)/1.5)**2
  spray+=(.09+.23*wave)*(noise()-spray)
  foam+=.14*(spray-foam)
  return (.56+.44*wave)*(spray-.65*foam)
 })
 const shingle=texture('shingle','Shingle',155977,noise=>{
  drop*=.997
  if(noise()>.998)drop=.5+.5*Math.abs(noise())
  stone+=.55*(noise()-stone)
  return (.16+drop)*stone
 })
 const undertow=texture('undertow','Undertow',826891,(noise,t)=>{
  swell+=(.09-.02*t)*(noise()-swell)
  deep+=.035*(swell-deep)
  return (1-.16*t)*(deep+.15*swell)
 })
 return [surf,shingle,undertow]
}

export function calibrationProject(){
 const refs=shoreline()
 const target={id:'tidepool',name:'Tide Pool',pcm:new Float32Array(14*hz)}
 // Fade the edges of each two-second cut to keep the joins click-free.
 function cut(ref,at,start,reverse,gain){
  const from=frame(start),to=frame(at),n=2*hz
  for(let i=0;i<n;i++){
   const fade=Math.min(1,i/441,(n-1-i)/441)
   target.pcm[to+i]+=gain*fade*ref.pcm[from+(reverse?n-1-i:i)]
  }
 }
 const [surf,shingle,undertow]=refs
 cut(surf,.5,.5,false,.72)
 cut(shingle,3,.5,true,.72)
 cut(undertow,5.5,.5,false,.72)
 cut(surf,8,0,true,.72)
 cut(shingle,9,.8,false,.56)
 cut(undertow,11.5,1,true,.72)
 return {target,refs,slices:[],clips:[],baseline:[],events:[],bpm:120,range:null,demo:false}
}
export async function pluginFixture(){
 const source=readFileSync(new URL('../src/project.ts',import.meta.url),'utf8')
 const serialize=Function(source+'\nreturn serializeProject')()
 const file=serialize(calibrationProject())
 return Buffer.from(await file.arrayBuffer())
}
