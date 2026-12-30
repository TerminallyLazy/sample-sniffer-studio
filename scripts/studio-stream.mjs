// SPDX-License-Identifier: MIT
// Keep the large studio out of OAuth and tool request initialization. Emit the
// exact standalone HTML as UTF-8 chunks, substituting only the demo bootstrap.
const marker='/* EXAMPLE CONTEXT */'
const partLength=64*1024
function literals(text){
 const parts=[]
 for(let start=0;start<text.length;){
  let end=Math.min(start+partLength,text.length)
  // An independent TextEncoder call must never split a surrogate pair.
  if(end<text.length&&/[\uD800-\uDBFF]/.test(text[end-1]))end--
  parts.push(JSON.stringify(text.slice(start,end)))
  start=end
 }
 return parts
}
export function pageStreamSource(html,credits){
 if(!credits||html.split(credits).length!==2||html.split(marker).length!==2)
  throw Error('Expected a single credit directory and example hook.')
 const [prefix,rest]=html.split(marker)
 if(!rest.includes(credits))throw Error('Credit directory must follow the example hook.')
 const [before,after]=rest.split(credits)
 const pieces=[...literals(prefix),'example?exampleContext:'+JSON.stringify(marker),...literals(before),
  'studioCreditZip',...literals(after)]
 return 'function studioPageBody(example=false){\n const parts=[\n'+pieces.join(',\n')+'\n ]\n'+
  ' const encoder=new TextEncoder()\n let i=0,offset=0\n'+
  ' return new ReadableStream({pull(controller){\n'+
  '  const part=parts[i]\n'+
  '  controller.enqueue(encoder.encode(part.slice(offset,offset+'+partLength+')))\n'+
  '  offset+='+partLength+'\n'+
  '  if(offset>=part.length){offset=0;i++}\n'+
  '  if(i===parts.length)controller.close()\n'+
  ' }})\n}\n'
}
