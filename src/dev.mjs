// Serve only the offline edition for local UI development. See bridge/server.mjs for MCP.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
const modelDir=process.env.SNIFFER_MODEL_DIR||'dist/models'
const portArg=process.argv.indexOf('--port')
const port=Number(portArg>=0?process.argv[portArg+1]:process.env.PORT||3000)
createServer(async(req,res)=>{
 if(req.method==='GET'&&/^\/models\/[a-f0-9]{64}$/.test(req.url)){
  try{
   const data=await readFile(join(modelDir,req.url.slice(8)))
   res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'private,no-store'})
   res.end(data)
  }catch{res.writeHead(404);res.end()}
  return
 }
 if(req.method!=='GET'||!['/','/index.html'].includes(req.url.split('?')[0])){
  res.writeHead(404);res.end();return
 }
 try{
  const html=await readFile('dist/index.html')
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(html)
 }catch{res.writeHead(503);res.end('Build the local edition with node build.mjs')}
}).listen(port,'127.0.0.1')
