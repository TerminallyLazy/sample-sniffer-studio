// Shared by the browser and the companion. These keys can nominate catalog
// recordings for an upload. They never contribute to an audio similarity score.
export function catalogTitle(text){
 return text.normalize('NFKC').trim()
  .replace(/\.(?:mp[34]|flv|wm[av]|webm|mpg|avi|mov)$/i,'')
  .replace(/(?:\s*[\[(](?:(?:19|20)\d\d|(?:official\s+)?(?:music\s+)?(?:audio|video|lyrics?|visuali[sz]er)|(?:remastered|mono|stereo)(?:\s+(?:version|\d\d\d\d))?|HD|HQ|4K)[\])])+\s*$/i,'')
  .replace(/(?<!\d)(?<!\d,)\s+(?:19[4-9]\d|20[012]\d)\s*$/,'').trim()
}
export function catalogName(text){
 return catalogTitle(text).normalize('NFKD').toLowerCase().replace(/^the\s+/,'').replace(/[&+]/g,' and ')
  .replace(/[\u0300-\u036f'’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
}
export function signaturePairs({title,channel}){
 const name=catalogTitle(title),artist=channel.replace(/\s*(?:-\s*Topic|\(?Official\)?|VEVO)$/i,'').trim()
 const key=x=>catalogName(x).replace(/ /g,'')
 const pairs=new Map()
 function add(a,b){
  if(!a||!b)return
  const left=key(a),right=key(b)
  if(left.length<2||!right||left===right||left.length+right.length<6||left==='variousartists')return
  const id=left+'\n'+right
  if(!pairs.has(id))pairs.set(id,[a.trim(),b.trim()])
 }
 if(/(?:Topic|Official\)?|VEVO)$/i.test(channel))add(artist,name)
 const sep=/\s+[-–—|:]+\s+|\s{2,}|[–—]|\s+[-|]|[-|:]\s+/g
 const cuts=[...name.matchAll(sep)].slice(0,3)
 for(const c of cuts)add(name.slice(0,c.index),name.slice(c.index+c[0].length))
 for(const c of cuts)add(name.slice(c.index+c[0].length),name.slice(0,c.index))
 if(cuts.length>1)add(name.slice(0,cuts[0].index),name.slice(cuts[0].index+cuts[0][0].length,cuts[1].index))
 if(!cuts.length){
  const dash=name.indexOf('-')
  if(dash>1)add(name.slice(0,dash),name.slice(dash+1))
  if(key(name).startsWith(key(artist))&&name.toLowerCase().startsWith(artist.toLowerCase()))add(artist,name.slice(artist.length))
  add(artist,name)
  const words=name.split(/\s+/)
  for(const count of [2,3,1,4,5,6]){
   if(count<words.length)add(words.slice(0,count).join(' '),words.slice(count).join(' '))
  }
 }
 return [...pairs.values()].slice(0,8)
}
export function catalogKeys(row){
 return signaturePairs(row).map(([artist,title])=>catalogName(artist)+'\n'+catalogName(title))
}
export function signatureDurationFits(seconds,reference){
 return Number.isFinite(seconds)&&Number.isFinite(reference)&&seconds>0&&reference>0&&
  Math.abs(seconds-reference)<=Math.max(3,Math.min(15,reference*.055))
}

// One AcoustID can point to unrelated recordings. Compare the source counts
// in its own links table, never the rounded bar widths or another track's votes.
// Counts are relative evidence for a credit, not acoustic match probabilities.
export function recordingSupport(html,trackID,mbid){
 if(typeof html!=='string'||!/^[a-f0-9-]{36}$/i.test(trackID))return null
 const at=html.indexOf('href="/track/'+trackID+'"')
 if(at<0)return null
 const track=html.slice(html.lastIndexOf('<tr ',at),html.indexOf('</tr>',at))
 const key=track.match(/aria-controls="(links-\d+)"/)?.[1]
 if(!key)return null
 const start=html.indexOf('id="'+key+'"',at),end=html.indexOf('</table>',start)
 if(start<0||end<0)return null
 const entities={'&#39;':"'",'&#34;':'"','&quot;':'"','&amp;':'&','&lt;':'<','&gt;':'>'}
 const clean=text=>text.replace(/<[^>]+>/g,'').replace(/&#39;|&#34;|&(?:quot|amp|lt|gt);/g,s=>entities[s]).trim()
 const groups=new Map(),seen=new Set()
 let current
 for(const [,attrs,body] of html.slice(start,end).matchAll(/<tr([^>]*)>(.*?)<\/tr>/gs)){
  const id=body.match(/href="https:\/\/musicbrainz\.org\/recording\/([a-f0-9-]{36})"/i)?.[1]
  const cells=[...body.matchAll(/<td\b[^>]*>(.*?)<\/td>/gs)]
  const label=cells[0]?.[1].match(/<(a|b)\b[^>]*>(.*?)<\/\1>/s)?.[2]
  const count=Number(cells[3]?.[1].match(/<span>([\d,]+)<\/span>/)?.[1].replaceAll(',',''))
  if(!id||!label||!Number.isSafeInteger(count)||count<1)return null
  const artist=clean(cells[1][1]),title=clean(label)
  const name=catalogName(artist)+'\n'+catalogName(title)
  if(!artist||!title)return null
  const credit=artist+' — '+title
  const group=groups.get(name)||{credit,count:0}
  if(!seen.has(id))group.count+=count
  seen.add(id)
  groups.set(name,group)
  if(attrs.includes('class="current"')){
   if(mbid&&id!==mbid)return null
   group.credit=credit
   current=group
  }
 }
 if(!current)return null
 const other=[...groups.values()].filter(g=>g!==current).sort((a,b)=>b.count-a.count)[0]
 return other?{current,other}:null
}

// A cited title can be surrounded by label, session or release details.
// Resolve only excerpts of the exact public search metadata. The browser
// sends four character offsets, with the original text held by the helper.
function publicWords(video){
 return catalogName(video.title)+'\n'+catalogName(video.channel)
}
export function publicSegments(video,ranges){
 if(!Array.isArray(ranges)||ranges.length!==4||ranges.some(v=>!Number.isSafeInteger(v)||v<0))return
 const [a,b,c,d]=ranges,text=publicWords(video)
 if(b-a<2||d-c<1||b>text.length||d>text.indexOf('\n')||Math.min(b,d)>Math.max(a,c))return
 const part=(lo,hi)=>{
  if(lo&&text[lo-1]!==' '&&text[lo-1]!=='\n'||hi<text.length&&text[hi]!==' '&&text[hi]!=='\n')return
  const value=text.slice(lo,hi)
  if(value===value.trim()&&!value.includes('\n'))return value
 }
 const artist=part(a,b),title=part(c,d)
 if(!artist||!title||artist===title||artist.length+title.length<6)return
 return [artist,title]
}
export function publicCreditSpans(video,item){
 const artist=catalogName(item.artist),title=catalogName(item.title)
 const text=publicWords(video),cut=text.indexOf('\n')
 if(!artist||!title)return
 const ranges=(needle,max)=>{
  const out=[]
  let pos=-1
  while((pos=text.indexOf(needle,pos+1))!==-1&&pos<max)out.push([pos,pos+needle.length])
  return out
 }
 for(const [a,b] of ranges(artist,text.length))for(const [c,d] of ranges(title,cut)){
  const spans=[a,b,c,d]
  if(publicSegments(video,spans))return spans
 }
}
