import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {checkTool} from '../bridge/tools.mjs'

const source=stripTypeScriptTypes(readFileSync(new URL('../src/activity.ts',import.meta.url),'utf8'))
// Run the shipping director and its real event listeners. Only clocks,
// sessions, hardware views and the surrounding document are simulated.
const mount=Function('$','document','window','Date','innerWidth','views','links','notes',`
 let p={target:{name:'Through the Wire',id:'song',pcm:[1]},refs:[{name:'Through the Fire',id:'source'}],clips:[{id:'c',slice:'A'}]}
 let page='studio',device='pads',story=false,busy=false,drag=false,moving=false,captureHits=false,reviewSession=null
 const dialog={open:false},cratePanel={open:false},innerHeight=780
 const motionDesk=$('motionDesk'),motionSteps=[],motionVoice=null
 const linkIndex={matches:links,pending:false},getSourceLinks=project=>project===p?links:[],linkPlan=()=>({count:links.length})
 const getInvestigationFindings=()=>notes,timecode=t=>t.toFixed(2),esc=x=>String(x).replaceAll('<','&lt;')
 const windowIDs=['arrangement','sampler','output','agent','crate'],isMap=()=>page==='map'
 const switchPage=key=>{page=key;views.push(key)},selectDevice=name=>{page='rack';device=name;views.push(name)}
 const tileDesk=()=>views.push('tile'),openDesk=el=>views.push(el.id),captureLayout=()=>({}),restoreLayout=()=>views.push('restore')
 const hideMotion=()=>{motionDesk.hidden=true},motionFocus=(asset,clip)=>{motionDesk.hidden=false;views.push({asset,clip})}
 const showLiveMotion=()=>{motionDesk.hidden=false;views.push('live')},arrangeMotion=()=>{},renderTrace=()=>views.push('mix editor'),setMapEditing=on=>views.push(on?'edit':'map')
 const refreshMotionFollow=()=>{},refreshDisplays=()=>{},stopMotionAudio=()=>{},useSourceLinks=()=>{},showInvestigationFindings=()=>{}
 const studioBridge={cancelCodex:()=>views.push('stop')},sniffLog=()=>{},saveMeasuredWindow=()=>{}
 let timer=0
 const setTimeout=fn=>(timer=fn),clearTimeout=()=>{timer=0},setInterval=()=>1,clearInterval=()=>{}
 `+source+`
 return {line:runToolLine,summary:linkCountText,begin:beginStudioRun,end:endStudioRun,updateLinks:()=>updateLinkStatus(linkIndex),route:sceneForTool,can:letStudioNavigate,checkpoint:()=>investigationCheckpoint(p),
   current:()=>studioRun,focus:()=>({page,device}),refresh:refreshActivityTime,project:p,linkIndex,
   action:(name,args={},result={})=>studioAction({name,args},result),flush:()=>{const f=timer;timer=0;if(f)f()},
   changeProject(){p={...p,target:{...p.target,id:'other'}};resetStudioActivity()}}
`)

test('Astra names every Sources view while the studio follows the search',()=>{
 const h=harness()
 for(const view of ['overview','coverage','leads','cues','checks','repeats','collections','playlists','archive','guide','sources','tools','directory','catalog']){
  checkTool('inspect_sound',view==='cues'?{view,recording:0}:{view},true)
  const label=h.line('inspect_sound',{view},{total:12})
  assert(!label.includes('undefined')&&label.endsWith(' · 12'),view)
 }
})

function harness(width=1024){
  const ui={},views=[],links=[],notes=[]
  function element(id){
    const classes=new Set()
    return {id,hidden:true,span:{},dataset:{},attributes:{},querySelector(){return this.span},
      setAttribute(k,v){this.attributes[k]=v},classList:{add:(...xs)=>xs.forEach(x=>classes.add(x)),
        remove:(...xs)=>xs.forEach(x=>classes.delete(x)),contains:x=>classes.has(x),
        toggle:(x,on)=>on?classes.add(x):classes.delete(x)}}
  }
  const $=id=>ui[id]??=element(id)
  const window=new EventTarget(),document=Object.assign(new EventTarget(),{body:$('body')})
  const clock={t:100000,now:()=>clock.t}
  const emit=(type,detail)=>window.dispatchEvent(new CustomEvent(type,{detail}))
  return {...mount($,document,window,clock,width,views,links,notes),ui,views,links,notes,clock,emit,
    status:message=>emit('studio-bridge',{kind:'status',message})}
}

test('Trace shows single recordings and partial coverage without repeating totals',()=>{
 const h=harness()
 const describe=(passageCount,matchedReferences)=>h.line('trace_sources',{},{ready:true,passageCount,matchedReferences})
 assert.equal(describe(0,0),'No passages matched')
 assert.equal(describe(1,1),'1 passage · 1 matched recording')
 assert.equal(describe(4,1),'4 passages · 1 matched recording')
 assert.equal(describe(13,12),'13 passages · 12 matched recordings')
 h.links.push({asset:'source'})
 assert.equal(h.summary(),'1 linked passage · 1 recording')
 h.project.refs.push({id:'other'})
 assert.equal(h.summary(),'1 linked passage · 1 of 2 recordings')
 h.links.push({asset:'other'})
 assert.equal(h.summary(),'2 linked passages · 2 recordings')
})

test('Activity distinguishes missing fingerprints from recordings checked',()=>{
 const h=harness()
 assert.equal(h.line('trace_sources',{},{ready:true,soundClues:{catalog:{status:'complete',searched:8,landmarkProblem:'Interrupted'}}}),
  'Sound peaks unavailable · See Evidence')
 assert.equal(h.line('resolve_sources',{},{finished:true,checked:2,added:1,
  fingerprints:{requests:1,finished:true,noPrint:1}}),'Source lookup · 2 tried · 1 attached · 1 fingerprint unavailable')
 assert.equal(h.line('search_youtube',{},{results:[{}]}),'YouTube · 1 link in Evidence')
 assert.equal(h.line('search_youtube',{},{results:[]}),'YouTube · No links found')
 assert.equal(h.line('inspect_studio',{},{}),'Inspected '+h.project.target.name+' · 1 cut')
 h.project.clips.length=0
 assert.equal(h.line('inspect_studio',{},{}),'Inspected '+h.project.target.name)
})

test('Trace, comparisons, rebuild and real rack operations route to their own screens',()=>{
  const {route}=harness()
  assert.deepEqual(route('workspace',{action:'trace',target:'clip:c'}),{view:'trace',clip:'c'})
  assert.deepEqual(route('workspace',{action:'rack',target:'drum:3'}),{view:'rack',device:'drums'})
  assert.deepEqual(route('acquire_audio',{},{asset:'source'}),{view:'trace',asset:'source'})
  assert.deepEqual(route('transport',{action:'audition',clip:'c'}),{view:'trace',clip:'c'})
  assert.equal(route('transport',{action:'play',mode:'rebuild'}).pane,'arrangement')
  assert.equal(route('transport',{action:'play',mode:'target'}).view,'sniff')
  assert.equal(route('rank_candidates',{},{results:[]}).view,'sniff')
  assert.equal(route('rank_candidates',{},{results:[{}]}).view,'trace')
  assert.equal(route('investigate_window',{asset:'rebuild'}).pane,'arrangement')
  assert.equal(route('workspace',{action:'focus',target:'output'},{ok:false}),null)
  for(const [edit,device] of [[{op:'step',voice:'pad',index:0,step:3,velocity:1},'grid'],
    [{op:'pad',pad:4,loop:true},'pads'],[{op:'pattern',kit:'909'},'drums'],
    [{op:'channel',bus:'synth',param:'pan',value:.2},'mixer'],[{op:'channel',bus:'pads',param:'delay',value:.4},'fx']]){
    const args={revision:'current',edits:[edit]}
    checkTool('program_rack',args,true)
    assert.equal(route('program_rack',args).device,device,JSON.stringify(edit))
  }
})

test('A narrow display follows the target, then the source on Trace, then the target again',()=>{
  const h=harness()
  h.begin()
  assert.equal(h.ui.runFollow.span.textContent,'Following')
  assert.equal(h.focus().device,'sniff')
  h.action('acquire_audio',{},{asset:'source',name:'Through the Fire'})
  h.flush()
  assert.equal(h.focus().page,'map')
  assert.deepEqual(h.views.at(-1),{asset:'source',clip:undefined})
  assert.equal(typeof h.ui.runMap.onclick,'function')
  h.action('investigate_window',{asset:'target',start:6,duration:1})
  h.flush()
  assert.deepEqual(h.focus(),{page:'rack',device:'sniff'})
  assert.equal(h.ui.motionDesk.hidden,true)
  assert.equal(h.project.target.name,'Through the Wire')
})

test('Recent tracing shares a wide display with the active tool and respects manual navigation',()=>{
  const h=harness(1500)
  h.begin()
  h.action('listen_chop',{clip:'c'})
  h.flush()
  h.action('arrange',{edits:[{op:'set'}]})
  h.flush()
  assert(h.ui.body.classList.contains('flowSplit'))
  assert.deepEqual(h.views.slice(-2),['tile','arrangement'])
  h.action('workspace',{action:'rack',target:'synth'})
  h.ui.runFollow.onclick()
  h.flush()
  assert.equal(h.ui.runFollow.attributes['aria-pressed'],'false')
  assert.equal(h.can({action:'trace'}),false)
  assert.equal(h.can({action:'focus'}),false)
  assert.equal(h.can({action:'rack'}),false)
  assert.equal(h.focus().page,'studio')
  const count=h.views.length
  h.action('investigate_window',{asset:'source',start:12,duration:2})
  h.flush()
  assert.equal(h.views.length,count)
  assert.equal(h.checkpoint().checkpoint.following,false)
  assert.equal(h.checkpoint().checkpoint.recent.at(-1).asset,'source')
  h.ui.runFollow.onclick()
  assert.equal(h.can({action:'trace'}),true)
  assert.equal(h.views.at(-1),'live')
  assert.equal(h.focus().page,'map')
  h.ui.runStop.onclick()
  assert.equal(h.views.at(-1),'stop')
})

test('Activity identifies the target, lists measured sources separately and pauses when browsing a candidate',()=>{
  const h=harness()
  h.links.push({clip:'c',asset:'source',at:4,duration:.1})
  h.project.refs.push({id:'other',name:'An alternate take'})
  h.begin()
  h.ui.runHistory.onclick()
  assert.match(h.ui.runSources.innerHTML,/Target.*Through the Wire.*Source.*Through the Fire.*1 linked.*Candidate.*alternate take.*Compare/)
  h.ui.runPanel.onclick({target:{closest:()=>({dataset:{reference:'1'}})}})
  assert.equal(h.ui.runPanel.hidden,true)
  assert.equal(h.ui.runFollow.span.textContent,'Follow')
  assert.equal(h.views.at(-1).asset,'other')
  assert.equal(h.ui.runApply.hidden,true)
  h.end('complete','Ready')
  assert.equal(h.views.at(-1).asset,'other')
  assert.equal(h.ui.runApply.hidden,true)
  h.ui.runMap.onclick()
  assert.equal(h.views.at(-1),'edit')
  assert.equal(h.ui.runApply.hidden,true)
  assert.equal(h.ui.body.classList.contains('activityDock'),true)
})

test('The media tube follows real checks, separate channel faults, retries and recovery',()=>{
 const h=harness()
 h.begin()
 const tube=h.ui.runMedia
 assert(tube.hidden)
 h.status('Codex is analyzing the studio.')
 h.status('Checking audio and vision')
 assert.equal(tube.hidden,false)
 assert.equal(tube.dataset.state,'checking')
 assert.equal(h.ui.runMediaText.textContent,'Checking audio and vision')
 for(const [line,fault,caption] of [
  ['Audio check failed · retrying','audio','Audio check failed'],
  ['Vision check failed · retrying','vision','Vision check failed'],
  ['Audio and vision check failed · reconnect required','both','Media check failed'],
  ['Media delivery check failed · retrying','both','Media check failed']
 ]){
  h.status(line)
  assert.deepEqual(tube.dataset,{state:'failed',fault})
  assert.equal(tube.title,caption)
  assert.equal(h.ui.runMediaText.textContent,caption)
  h.status('Checking audio and vision')
  assert.deepEqual(tube.dataset,{state:'checking',fault:''})
 }
 h.status('Audio and vision verified')
 assert.equal(tube.dataset.state,'verified')
 assert.equal(tube.title,'Audio + vision verified')
 assert.equal(tube.textContent,undefined)
 h.clock.t+=25000
 h.refresh()
 assert.equal(h.ui.runStep.hidden,true)
 h.status('Recovering · reconnecting to the current project')
 assert.equal(tube.dataset.state,'checking')
 h.status('Codex is analyzing the studio.')
 h.status('Audio and vision verified')
 h.end('complete','228 linked passages')
 assert.equal(tube.hidden,false)
 assert.equal(tube.dataset.state,'verified')
 assert.equal(h.ui.runMediaText.textContent,tube.title)
 h.begin()
 assert(tube.hidden)
 h.status('Codex is analyzing the studio.')
 h.end('stopped','Stopped')
 assert(tube.hidden)
 h.begin(true)
 assert(tube.hidden)
})

test('Status distinguishes model fallback, lost contact, recovery, completion and a user stop',()=>{
  const h=harness()
  h.begin()
  assert.equal(h.ui.runPhase.textContent,'Connecting')
  h.status('Checking Codex sign-in…')
  assert.match(h.ui.runPhase.textContent,/sign-in/)
  h.status('ChatGPT Pro verified. Requesting GPT-6.3 Astra.')
  h.status('Codex is analyzing the studio.')
  assert.match(h.ui.runPhase.textContent,/Astra working/)
  h.clock.t+=21000
  h.refresh()
  assert.match(h.ui.runStep.textContent,/Last update 21s ago/)
  h.status('GPT-6.3 Astra unavailable. Using the default Codex model on ChatGPT Pro.')
  h.status('Recovering · reconnecting to the current project')
  assert.equal(h.ui.runPhase.textContent,'Recovering')
  assert.equal(h.ui.runStop.hidden,false)
  h.status('Codex is analyzing the studio.')
  assert.equal(h.ui.runPhase.textContent,'Codex working')
  h.end('complete','Review the report')
  assert.equal(h.ui.runPhase.textContent,'Codex complete')
  assert.equal(h.ui.runStop.hidden,true)
  assert.equal(h.ui.runNotes.hidden,false)
  assert.equal(h.focus().page,'map')
  h.begin()
  h.end('stopped','Stopped')
  h.status('Codex is analyzing the studio.')
  assert.equal(h.ui.runPhase.textContent,'Stopped')
})

test('The activity lamp tracks the accessible phase and keeps the last outcome on late updates',()=>{
 const h=harness()
 const check=(phase,text)=>{
  assert.equal(h.ui.runHistory.dataset.signal,phase)
  assert.equal(h.ui.runPhase.textContent,text)
  assert.ok(h.ui.runHistory.title.includes(text))
 }
 h.begin()
 check('connecting','Connecting')
 h.status('Checking Codex sign-in…')
 check('starting','Checking sign-in')
 h.status('ChatGPT Pro verified. Requesting GPT-6.3 Astra.')
 h.status('Codex is analyzing the studio.')
 check('running','Astra working')
 h.status('Recovering · reconnecting to the current project')
 check('recovering','Recovering')
 h.status('Codex is analyzing the studio.')
 h.end('complete','Ready')
 check('complete','Astra complete')
 for(const [state,label] of [['failed','Needs attention'],['offline','Helper offline'],['stopped','Stopped']]){
  h.begin()
  h.end(state,label)
  h.status('Codex is analyzing the studio.')
  check(state,label)
 }
})

test('The local scan lamp distinguishes pending work and a scan error without claiming media verification',()=>{
 const h=harness()
 Object.assign(h.linkIndex,{project:h.project,pending:true,percent:35,refs:h.project.refs})
 h.updateLinks()
 assert.equal(h.ui.runStrip.dataset.phase,'local')
 assert.equal(h.ui.runHistory.dataset.signal,'running')
 assert.ok(h.ui.runMedia.hidden)
 Object.assign(h.linkIndex,{pending:false,problem:'Read error'})
 h.updateLinks()
 assert.equal(h.ui.runHistory.dataset.signal,'failed')
 assert.equal(h.ui.runPhase.textContent,'Scan failed')
 assert.ok(h.ui.runMedia.hidden)
 assert.equal(h.ui.runResume.hidden,false)
 h.linkIndex.problem=''
 h.updateLinks()
 assert.ok(h.ui.runStrip.hidden)
})

test('Resume uses bounded evidence from the same target and drops it when the project changes',()=>{
  const h=harness()
  h.links.push({asset:'source',clip:'c'})
  h.notes.push({note:'Source timing',confidence:'audio match',start:3,private:'hidden'})
  h.begin()
  for(let i=0;i<31;i++)h.action('investigate_window',{asset:'target',start:i,duration:1},{audio:['private-audio']})
  h.action('workspace',{action:'rack',target:'pads'},{ok:false})
  const state=h.checkpoint()
  assert.equal(state.sourceLinks[0].asset,'source')
  assert.equal(state.checkpoint.target,'song')
  assert.equal(state.checkpoint.completed,31)
  assert.equal(state.checkpoint.recent.length,14)
  assert.equal(state.checkpoint.recent.at(-1).at,30)
  assert.doesNotMatch(JSON.stringify(state),/private|hidden/)
  h.end('failed','Connection lost',()=>h.begin(false,true))
  assert.equal(h.ui.runResume.textContent,'Resume')
  h.ui.runResume.onclick()
  assert.equal(h.ui.runResume.hidden,true)
  assert.equal(h.checkpoint().checkpoint.completed,31)
  h.changeProject()
  h.flush()
  assert.equal(h.checkpoint().checkpoint.target,'other')
  assert.equal(h.checkpoint().checkpoint.completed,0)
  assert.equal(h.ui.runStrip.hidden,true)
})

test('The activity list has one entry per finding, window and ranking across both event streams',()=>{
 const h=harness()
 h.begin()
 const finding={confidence:'audio match',note:'Second recording in the opening'}
 h.emit('studio-evidence',{kind:'finding',message:'audio match · '+finding.note})
 h.action('record_finding',finding,{saved:true})
 assert.equal(h.current().events.filter(e=>e.line.includes(finding.note)).length,1)
 h.emit('studio-evidence',{kind:'audition',asset:'target',start:1,message:'Target · 1.000 s · full'})
 h.action('investigate_window',{asset:'target',start:1},{stills:[{},{}]})
 h.emit('studio-evidence',{kind:'rank',result:{results:[]},message:'Compared 0 references · 1.000 s'})
 h.action('rank_candidates',{start:1},{results:[]})
 assert.equal(h.current().events.length,4)
 assert.match(h.current().events[1].line,/2 frames/)
 assert.equal(h.checkpoint().checkpoint.completed,3)
})

test('Evidence shows the latest report, preserving earlier notes, links and time positions on demand',()=>{
 const src=readFileSync(new URL('../src/agent.ts',import.meta.url),'utf8')
 const markup=src.slice(src.indexOf('function evidenceNotes('),src.indexOf('function showInvestigationFindings('))
 const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
 const render=Function('esc','timecode','parseCrateLink',stripTypeScriptTypes(markup)+'\nreturn evidenceNotes')(escape,String,()=>null)
 const first={note:'Astra report',reason:'New results',confidence:'Agent assessment',urls:[]}
 const example={note:'A <take>',reason:'Source B',confidence:'audio match',urls:['https://example.com/lead','javascript:alert(1)'],start:1.5}
 const old={...first,note:'Codex report',reason:'Previous results'}
 const list=[first,example,old,{...example,start:4}]
 const before=JSON.stringify(list)
 const html=render(list)
 assert.equal((html.match(/class="evidenceNote" open/g)||[]).length,1)
 assert(html.indexOf('New results')<html.indexOf('Earlier runs'))
 assert.match(html,/Findings · 1/)
 assert(html.indexOf('Earlier runs')<html.indexOf('Previous results'))
 assert.match(html,/A &lt;take&gt;/)
 assert(!html.includes('javascript:'))
 assert.match(html,/href="https:\/\/example.com\/lead"/)
 assert.match(html,/data-lead="1">Go to 1.5/)
 assert.match(html,/data-lead="3">Go to 4/)
 assert.equal(JSON.stringify(list),before)
 assert(!render([example]).includes('Earlier runs'))
 assert(!render([first,example]).includes('Earlier runs'))
 const report=render([{...first,reason:'Cited by [the artist](https://example.com/notes)',urls:['https://example.com/notes']}])
 assert.equal((report.match(/https:\/\/example.com\/notes/g)||[]).length,1)
 assert(report.includes('>the artist</a>'))
 assert.equal(render([]),'')
})
