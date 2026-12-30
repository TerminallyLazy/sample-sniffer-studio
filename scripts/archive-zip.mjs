// Static build inputs only. A stable timestamp and a Unix mode keep both
// downloads reproducible without a system zip binary or file metadata.
import {crc32,deflateRawSync} from 'node:zlib'
export function archiveZip(entries){
 const local=[],directory=[]
 let offset=0,total=0
 for(const [path,data,executable] of entries){
  if(!/^[\w./ -]+$/.test(path)||path.startsWith('/')||path.split('/').some(p=>!p||p==='.'||p==='..'))throw Error('Invalid archive path')
  const name=Buffer.from(path),source=Buffer.from(data)
  const body=deflateRawSync(source,{level:9})
  const header=Buffer.alloc(30),record=Buffer.alloc(46)
  header.writeUInt32LE(0x04034b50)
  header.writeUInt16LE(20,4)
  header.writeUInt16LE(8,8)
  header.writeUInt16LE(33,12)
  header.writeUInt32LE(crc32(source),14)
  header.writeUInt32LE(body.length,18)
  header.writeUInt32LE(source.length,22)
  header.writeUInt16LE(name.length,26)
  record.writeUInt32LE(0x02014b50)
  record.writeUInt16LE(0x0314,4)
  header.copy(record,6,4,30)
  record.writeUInt32LE((executable?0o100755:0o100644)*65536,38)
  record.writeUInt32LE(offset,42)
  local.push(header,name,body)
  directory.push(record,name)
  total+=record.length+name.length
  offset+=header.length+name.length+body.length
 }
 const end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50)
 end.writeUInt16LE(entries.length,8)
 end.writeUInt16LE(entries.length,10)
 end.writeUInt32LE(total,12)
 end.writeUInt32LE(offset,16)
 return Buffer.concat([...local,...directory,end])
}
