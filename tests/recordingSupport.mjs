import test from 'node:test'
import assert from 'node:assert/strict'
import {recordingSupport} from '../bridge/signature-titles.mjs'
import {printForRecording} from '../bridge/public-signatures.mjs'

// Small parser fixture, including a misleading rounded source bar.
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const row=(n,artist,title,count,current=false)=>`<tr${current?' class="current"':''}>
 <td>${current?'<b>'+title+'</b> <span class="chip">this page</span>':'<a href="/mbid/'+id(n)+'">'+title+'</a>'}</td>
 <td>${artist}</td><td class="num">3:10</td>
 <td><div class="bar-cell"><i style="width:100.0%"></i><span>${count}</span></div></td>
 <td><a href="https://musicbrainz.org/recording/${id(n)}">MusicBrainz</a></td></tr>`
const table=(n,rows)=>`<tr data-letter="A"><td><button aria-controls="links-${n}"></button></td>
 <td><a href="/track/${id(n)}">Track</a></td></tr>
 <tr class="links-row" id="links-${n}" hidden><td><table class="links">${rows}</table></td></tr>`
const here=row(1,'The A &amp; B','We&#39;ll Go',2,true)
const alias=row(2,'A and B','We’ll Go',7)
const cover=row(3,'The C','We’ll Go',11)
const other=row(4,'A and B','Different title',12)
const another=table(11,here+row(9,'C','We’ll Go','1,100'))

test('Only the selected track contributes, merging credit variants once per recording',()=>{
 const html=another+table(12,alias+here+alias+cover+other)
 assert.deepEqual(recordingSupport(html,id(12),id(1)),{
  current:{credit:"The A & B — We'll Go",count:9},other:{credit:'A and B — Different title',count:12}
 })
 assert.equal(recordingSupport(html,id(11)).other.count,1100)
})
test('A cover and an equally supported title remain visible for manual review',()=>{
 const support=recordingSupport(table(12,here+alias+row(3,'C','We’ll Go',9)),id(12))
 assert.equal(support.current.count,9)
 assert.deepEqual(support.other,{credit:'C — We’ll Go',count:9})
})
test('Missing data, aliases alone and a different MusicBrainz page give no verdict',()=>{
 for(const html of ['',another,table(12,here+alias),table(12,alias+other),table(12,here+cover.replace('>11<','>?<'))])
  assert.equal(recordingSupport(html,id(12)),null)
 assert.equal(recordingSupport(another,id(11),id(9)),null)
})

const linked=(n,credits,total=4)=>table(n,credits).replace('Track</a></td>',
 'Track</a><a href="/fingerprint/'+n+'">Print</a></td><td class="num">'+total+'</td><td class="num">3:10</td>')
test('A popular, unrelated artist or song cannot outrank a less common undisputed take',()=>{
 for(const rival of [cover,other,row(7,'New group','Same title',2)]){
  const contest=linked(10,here+rival,200)
  const skipped=new Set()
  const result=printForRecording(contest+linked(14,here+alias),190,new Set(),id(1),skipped)
  assert.equal(result.print,14)
  assert.deepEqual([...skipped],[10])
  assert.equal(printForRecording(contest,190),undefined)
 }
})
test('Equivalent long credits and weaker competing claims still allow a fingerprint',()=>{
 for(const rival of [row(2,'The A &amp; B','We’ll Go (Album Version)',15),row(3,'Big A &amp; B','We’ll Go',18),
   row(4,'Another group','We’ll Go',1)])
  assert.equal(printForRecording(linked(11,here+rival),190).print,11)
})
