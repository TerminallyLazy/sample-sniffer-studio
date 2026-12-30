import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {checkTool} from '../bridge/tools.mjs'

const src=name=>stripTypeScriptTypes(readFileSync(new URL('../src/'+name+'.ts',import.meta.url),'utf8'))
const {sourcePage,publicRecording,orderedOpenSources,matchesSourceName,publicSourceQuery,newSourceLookup,savedCatalogName}=Function(
 [src('credits'),src('discovery'),'return {sourcePage,publicRecording,orderedOpenSources,matchesSourceName,publicSourceQuery,newSourceLookup,savedCatalogName}'].join('\n')
)()
const check=(args,agent=true)=>checkTool('resolve_sources',{revision:'active',...args},agent)
test('The lookup is available only to investigations and accepts catalog pages, never stream URLs',()=>{
 const wav='https://commons.wikimedia.org/wiki/File%3AField_recording.wav'
 const item='https://archive.org/details/radio-1931'
 assert.deepEqual(sourcePage(wav),{provider:'commons',id:'File:Field recording.wav'})
 assert.deepEqual(sourcePage(item),{provider:'archive',id:'radio-1931'})
 assert.doesNotThrow(()=>check({pages:[wav,item],queries:['Field recording']}))
 assert.throws(()=>check({},false))
 for(const page of ['https://example.org/archive.org/details/item','https://archive.org/download/sample.wav','https://www.youtube.com/watch?v=xSdHina-fTk','http://archive.org/details/radio','https://commons.wikimedia.org/wiki/File:Scores.pdf']){
  assert.equal(sourcePage(page),null)
  assert.throws(()=>check({pages:[page]}))
 }
})
test('Lookups require public words and keep private paths and URLs out of queries',()=>{
 for(const q of ['https://example.org','file:///song','/Music/Artist','C:\\Music','a@b.com','../old','Audio\nname']){
  assert.throws(()=>check({queries:[q]}))
  assert.equal(publicSourceQuery(q),'')
 }
 assert.equal(publicSourceQuery('Béla — Rain (1929)'),'Béla Rain 1929')
})
test('A catalog lead needs an eligible recording and a relevant name, with lossless originals ahead of copies',()=>{
 for(const license of ['Public domain','Public domain 1.0','CC0','CC0 1.0','PD'])assert(publicRecording({license}))
 for(const license of ['','CC BY 3.0','CC BY-SA 4.0','Public domain composition','unknown'])assert(!publicRecording({license}))
 const list=['unrelated.wav','morning train.ogg','morning train reversed.ogg','morning train.wav'].map(page=>({page,title:page.split('.')[0],license:'Public domain'}))
 assert.deepEqual(orderedOpenSources(list,'Morning train').map(x=>x.page),['morning train.wav','morning train.ogg'])
})
test('Matching saved leads requires both artist and title with accents, punctuation and word boundaries normalized',()=>{
 const matches=name=>matchesSourceName('The Mélodies','Old Path',name)
 for(const label of ['old path — melodies','02 The Melodies – Old Path.flac','THE MÉLODIES - Old Path (Official Audio)'])assert(matches(label))
 for(const label of ['Old Path','Melodies - New Path','Melodies - Old Pathway','Notmelodies Old Path','another recording entirely'])assert(!matches(label))
})

test('A supplied-only investigation does no work on citations from a reopened project',async()=>{
 const project={credits:[{artist:'Neil Armstrong',title:'Small Step',urls:['https://commons.wikimedia.org/wiki/File:Neil_Armstrong_small_step.wav']}]}
 const lookup=newSourceLookup(project.credits)
 const noLead='Use only the loaded takes.'
 const result=await lookup.advance(project,{noLead},()=>true,new AbortController().signal,assert.fail,Date.now()+40000,assert.fail)
 assert(result.finished)
 assert.equal(result.noLead,noLead)
 for(const key of ['requests','leads','local','folder','online','checked','added'])assert.equal(result[key],0)
 assert.deepEqual(result.matches,[])
 assert.throws(()=>check({noLead,queries:['broadcast']}))
 assert.throws(()=>check({noLead:'          '}))
})
test('Unresolved work cannot be silently marked finished or create a placeholder source',async()=>{
 const lookup=newSourceLookup()
 const run=(args,signal)=>lookup.advance({credits:[]},args,()=>true,signal,assert.fail,Date.now()+40000,assert.fail)
 await assert.rejects(run({},new AbortController().signal),/record_finding/)
 const reason={noLead:'No independently documented source recording available.'}
 await assert.rejects(run(reason,AbortSignal.abort()),/stopped/)
 assert(!lookup.summary().finished)
 const result=await run(reason,new AbortController().signal)
 assert(result.finished)
 assert.equal(result.noLead,reason.noLead)
 assert.equal(result.added,0)
 assert.equal(result.checked,0)
})
test('A saved copy can match the exact catalog filename and cited URL across encodings',()=>{
 const c={urls:['https://commons.wikimedia.org/wiki/File%3ANeil_Armstrong_small_step.wav']}
 assert(savedCatalogName(c,'Neil Armstrong small step.wav'))
 assert(savedCatalogName(c,'Neil Armstrong small step.flac'))
 assert(!savedCatalogName(c,'Neil Armstrong.wav'))
 assert(!savedCatalogName(c,'Neil Armstrong small step reversed.wav'))
 assert(!savedCatalogName({urls:['https://commons.wikimedia.org/wiki/File:Intro.wav']},'Intro.wav'))
})
