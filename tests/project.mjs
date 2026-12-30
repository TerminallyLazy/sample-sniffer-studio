import { makeDemo } from './fixture.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const files = ['project.ts','dsp.js','analysis.js'];
const source = files.map(name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8')).join('\n;\n');
const {serializeProject, deserializeProject, analyze, renderMix, encodeWav} =
  Function(source + '\nreturn {serializeProject, deserializeProject, analyze, renderMix, encodeWav}')();

function fixture() {
  const pcm = Float32Array.from({length:44555}, (_,i) => Math.cos(i * 0.094) * 0.4);
  pcm.set([0,-0,1e-39,-1e-32],50);
  const target = {id:'beat',name:'Fête nº 2 · "B-side" & Friends',pcm:pcm.subarray(4,31025)};
  const refs = [{id:'keys',name:'Keys',pcm:pcm.subarray(17,44177)}];
  const slices = [{id:'C',asset:'keys',start:0.1,end:0.55}];
  const cut = {slice:'C',at:0,rate:1,reverse:false,pitch:0,gain:0.85,score:0.94};
  const baseline = [{...cut,id:'c1',alternatives:[{...cut,score:0.90}]}];
  const clips = [{...baseline[0],trimStart:0.01,trimEnd:0.025,solo:true,mute:false,
    confirmed:true,edited:true,status:'edited',reverse:true,pitch:3,fade:0.004}];
  return {target,refs,slices,baseline,clips,events:['c1'],bpm:110.75,range:[0.02,0.6],demo:false};
}

test('Reopening a project preserves the distinction between pinned and discovered recordings', async () => {
  const p = fixture();
  p.refs.push({...p.refs[0],id:'discovered',autoCrate:true});
  const q = await deserializeProject(serializeProject(p));
  assert.deepEqual(q.refs.map(a=>a.autoCrate),[undefined,true]);
});

test('Saved comparison coordinates are frame-bounded and do not retain supplied confidence or scores',async()=>{
 const p=fixture()
 const probe={asset:'keys',from:100,frames:3528,pos:316,size:4410,rate:1.25,pitch:0,reverse:false}
 const raw=JSON.parse(await serializeProject(p).text())
 const load=q=>deserializeProject(new Blob([JSON.stringify({...raw,probes:[q]})]))
 const q=await load({...probe,score:1,scoreLabel:'Aligned',correlation:1})
 assert.deepEqual(q.probes,[probe])
 for(const change of [{asset:'beat'},{asset:'gone'},{pos:-1},{from:30000},{from:1.25},{size:3107},{rate:0},{pitch:30},{reverse:1},{frames:3},{pos:44000}]){
  await assert.rejects(load({...probe,...change}),/Invalid passage comparison/)
 }
})

test('A .sniff save restores exact float samples, including subarrays, and the edited arrangement', async () => {
  const p = fixture();
  const blob = serializeProject(p);
  assert.ok(blob instanceof Blob);
  const q = await deserializeProject(blob);
  assert.deepEqual(q,p);
  assert.notEqual(q.target.pcm.buffer, p.target.pcm.buffer);
  assert.deepEqual(new Uint8Array(q.target.pcm.buffer),
    new Uint8Array(p.target.pcm.buffer,p.target.pcm.byteOffset,p.target.pcm.byteLength));
  const output = x => encodeWav(renderMix(x.refs,x.slices,x.clips,...x.range));
  assert.deepEqual(output(q),output(p));
});

test('Edited real demo reopens without analysis and exports identical audio', async () => {
  const {target,refs} = makeDemo();
  const {clips,slices,events,bpm} = analyze(target,refs);
  const p = {target,refs,clips,slices,events,bpm,baseline:structuredClone(clips),range:null,demo:true};
  p.clips[2].reverse = true;
  p.clips[2].edited = true;
  const q = await deserializeProject(serializeProject(p));
  assert.deepEqual(q,p);
  assert.equal(q.baseline[2].reverse,false);
  assert.equal(q.clips[2].reverse,true);
  const wav = x => encodeWav(renderMix(x.refs,x.slices,x.clips,0,4));
  assert.deepEqual(wav(q),wav(p));
  assert.notDeepEqual(wav(q),wav({...p,clips:p.baseline}));
});

test('No matching recording required for a mix-only, silent, or cleared project', async () => {
  const p = fixture();
  p.slices[0].asset = p.target.id;
  p.refs = [];
  assert.deepEqual(await deserializeProject(serializeProject(p)),p);
  p.clips = [];
  assert.deepEqual(await deserializeProject(serializeProject(p)),p);
  p.slices = []; p.baseline = []; p.events = [];
  p.target.pcm.fill(0);
  assert.deepEqual(await deserializeProject(serializeProject(p)),p);
});

test('Reject damaged audio, implausible values, duplicate IDs, invalid references and injected IDs', async () => {
  const raw = await serializeProject(fixture()).text();
  for (const modify of [
    d => d.version++, d => d.sampleRate = 1, d => d.refs[0].frames--,
    d => d.target.pcm = '!' + d.target.pcm.slice(1),
    d => d.refs[0].pcm = 'AADAfwAA' + d.refs[0].pcm.slice(8), // NaN
    d => d.clips[0].id = '"><img src=x>', d => d.refs[0].id = '__proto__',
    d => d.clips[0].rate = 0, d => d.bpm = 1e30, d => d.clips[0].pitch = 9000,
    d => d.clips[0].at = 1e10, d => d.clips[0].trimEnd = 0.8, d => d.slices[0].end = 12,
    d => d.refs.pop(), d => d.clips.push(d.clips[0]), d => d.events.push('c1'),
    d => d.range = [1,0], d => d.clips[0].alternatives[0].slice = 'missing'
  ]) {
    const d = JSON.parse(raw);
    modify(d);
    await assert.rejects(deserializeProject(new Blob([JSON.stringify(d)])), Error, modify.toString());
  }
  await assert.rejects(deserializeProject(new Blob(['{incomplete'])), /valid .sniff/);
  await assert.rejects(deserializeProject({size:2**30, text(){throw new Error('should not read');}}), /256 MiB/);
});

test('Unknown document fields are dropped before restoring live state', async () => {
  const original = fixture();
  const raw = JSON.parse(await serializeProject(original).text());
  raw.custom = 'ignored';
  raw.clips[0].markup = '<b>ignored</b>';
  assert.deepEqual(await deserializeProject(new Blob([JSON.stringify(raw)])),original);
});

test('Master EQ survives project round-trip and rejects out-of-range gains',async()=>{
  const p=fixture()
  p.tone={low:-2,high:4.5}
  assert.deepEqual((await deserializeProject(serializeProject(p))).tone,p.tone)
  p.tone.high=13
  assert.throws(()=>serializeProject(p))
})

test('Catalog license and attribution survive saving while untrusted page links cannot enter a project', async () => {
 const p=fixture()
 p.refs[0].source={page:'https://archive.org/details/sample',license:'CC BY-SA 3.0'}
 const saved=serializeProject(p)
 const reopened=await deserializeProject(saved)
 assert.deepEqual(reopened.refs[0].source,p.refs[0].source)
 for(const page of ['https://unknown.example/page','javascript:alert(1)','https://archive.org.fake/page']){
  const data=JSON.parse(await saved.text())
  data.refs[0].source.page=page
  await assert.rejects(deserializeProject(new Blob([JSON.stringify(data)])),/Invalid source credit/)
 }
})

test('YouTube takes retain cues, unknown external offsets and exact audio after reopening',async()=>{
 const p=fixture()
 p.target.youtube={id:'a_B-1234567',start:285,offset:null}
 p.refs[0].youtube={id:'b01-1234567',start:21,offset:0}
 assert.deepEqual(await deserializeProject(serializeProject(p)),p)
 for(const invalid of [{id:'http://test'},{start:-1},{offset:-1},{offset:86401},{start:1.2}]){
  const x=JSON.parse(await serializeProject(p).text())
  Object.assign(x.target.youtube,invalid)
  await assert.rejects(deserializeProject(new Blob([JSON.stringify(x)])),/Invalid YouTube cue/)
 }
})

test('Six complete recordings beyond 18 minutes save and reopen with exact PCM and documented sources',async()=>{
 const p=fixture()
 // 6 x 3:06 is larger than the old combined limit. Sparse test signals
 // avoid encoding or comparing actual music.
 const channel=i=>{
  const pcm=new Float32Array(186*44100)
  pcm[0]=i;pcm[7555]=i/7;pcm[pcm.length-1]=-(i+.25)
  return pcm
 }
 p.target.pcm=channel(0);p.refs[0].pcm=channel(1)
 for(let i=2;i<=5;i++)p.refs.push({id:'ref-'+i,name:'Signal '+i,pcm:channel(i)})
 p.credits=[{artist:'Unit',title:'Signal',urls:['https://example.test/credit'],confidence:'published credit',asset:'keys'}]
 p.probes=[{asset:'keys',from:200,frames:7350,pos:32000,size:7350,rate:1,pitch:0,reverse:true}]
 const blob=serializeProject(p)
 assert.equal(await blob.slice(0,8).text(),'SSNIFF2\n')
 const q=await deserializeProject(blob)
 assert.deepEqual(q.credits,p.credits)
 assert.deepEqual(q.probes,p.probes)
 assert.deepEqual(q.clips,p.clips)
 assert.equal(q.refs.length,5)
 for(const [i,a] of [q.target,...q.refs].entries()){
  const original=[p.target,...p.refs][i]
  assert.equal(a.id,original.id)
  assert.equal(a.pcm.length,original.pcm.length)
  assert.equal(Buffer.compare(Buffer.from(a.pcm.buffer),Buffer.from(original.pcm.buffer)),0)
 }
 await assert.rejects(deserializeProject(blob.slice(0,blob.size-1)),/incomplete/)
 await assert.rejects(deserializeProject(new Blob([blob,'tail'])),/incomplete/)
 await assert.rejects(deserializeProject(new Blob(['SSNIFF2\n',new Uint8Array([255,255,255,255]),'{}'])),/incomplete/)
})
test('Credit-only references remain separate from audio, reject bad links and preserve legacy saves',async()=>{
 const p=fixture()
 const entry={artist:'Original',title:'Recording',confidence:'web lead',urls:['https://example.test/notes']}
 p.credits=[entry]
 assert.deepEqual(await deserializeProject(serializeProject(p)),p)
 for(const urls of [[],['http://example.test/'],['data:audio/mpeg,abc'],['https://name@example.test/']]){
  assert.throws(()=>serializeProject({...p,credits:[{...entry,urls}]}),/Invalid source reference/)
 }
 const without=await deserializeProject(serializeProject({...p,refs:[],slices:[],clips:[],baseline:[],events:[],credits:[{...entry,asset:'keys'}]}))
 assert.deepEqual(without.credits,[entry])
 assert.deepEqual(without.refs,[])
})

test('A research page survives a project round trip without a recording or an arbitrary URL',async()=>{
 const song=fixture()
 const page={id:'CIifBCvMemc',title:'Research lead',channel:'Soulhawk',seconds:203,start:6}
 song.sourceVideos=[{...page,page:'file:///tmp/unused',score:.99}]
 const reopened=await deserializeProject(serializeProject(song))
 assert.deepEqual(reopened.sourceVideos,[page])
 assert.deepEqual(reopened.refs.map(r=>r.id),['keys'])
 for(const value of [[page,page],[{...page,title:'\u0000'}],[{...page,id:'bad'}],[{...page,start:-2}]]){
  assert.throws(()=>serializeProject({...song,sourceVideos:value}),/Invalid research video/)
 }
})
