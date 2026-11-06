import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {openUploadArchive,ARCHIVE_LIMITS} from '../apps/workspace/lib/archive-upload.mjs';
import {archivePath,validateArchiveOrigin} from '../apps/workspace/lib/archive-origin.mjs';
import {uploadBatchOriginal} from '../apps/workspace/lib/batch-upload.mjs';
import {searchResources} from '../apps/workspace/lib/library-search.mjs';
import {ZipWriter,Uint8ArrayWriter,TextReader} from '@zip.js/zip.js/lib/zip-core-native.js';
const require=createRequire(import.meta.url),JSZip=createRequire(require.resolve('mammoth'))('jszip');
async function zipFile(entries,options={}) {
  const zip=new JSZip();for(const [path,text] of entries)zip.file(path,text);
  return new File([await zip.generateAsync({type:'uint8array',compression:'DEFLATE',...options})],'资料包.zip');
}
test('deep folders are fully enumerated without extracting; duplicate basenames stay distinct with origin paths',async()=>{
  const archive=await openUploadArchive(await zipFile([['年度/策划/说明.txt','第一份'],['年度/交接/说明.txt','第二份'],['年度/说明 (2).txt','第三份'],['年度/日语/ほらね.md','日本語'],['__MACOSX/._说明.txt','metadata']]));
  try {
    assert.equal(archive.files.length,4);assert.equal(archive.ignored.length,1);
    assert.equal(new Set(archive.files.map(f=>f.name)).size,4);
    assert.equal(archive.files[0].archiveOrigin.path,'年度/策划/说明.txt');
    assert.equal(await (await archive.files[0].load()).text(),'第一份');
    assert.equal(await (await archive.files[1].load()).text(),'第二份');
    assert.equal(await (await archive.files[0].load()).text(),'第一份'); // a generation retry can re-read locally
  }finally{await archive.dispose();}
  await assert.rejects(archive.files[0].load(),{code:'ARCHIVE_CLOSED'});
});
test('unsafe absolute and parent paths are rejected before any file upload',async()=>{
  for(const path of ['../escape.txt','a/../../escape.txt','C:/escape.txt','/escape.txt','..\\escape.txt']){
    assert.throws(()=>archivePath(path),{code:'ARCHIVE_PATH_INVALID'});
  }
  assert.equal(archivePath('./一层/二层/文件.txt'),'一层/二层/文件.txt');
  await assert.rejects(openUploadArchive(await zipFile([['../escape.txt','payload']])),{code:'ARCHIVE_PATH_INVALID'});
  assert.throws(()=>validateArchiveOrigin({archive:'a.zip',path:'a/'.repeat(33)+'x.txt'}),{code:'ARCHIVE_PATH_INVALID'});
});
test('unsupported and empty entries are visible, never silently discarded as completed documents',async()=>{
  const archive=await openUploadArchive(await zipFile([['a/readme.txt','yes'],['b/program.exe','code'],['b/empty.txt','']]));
  try {
    assert.equal(archive.files.length,3);assert.equal(archive.files.filter(f=>f.blockedReason).length,2);
    await assert.rejects(archive.files[1].load(),{code:'ARCHIVE_ENTRY_UNSUPPORTED'});
  }finally{await archive.dispose();}
});
test('truncated and corrupted ZIP data fail explicitly; bad CRC never becomes an upload file',async()=>{
  await assert.rejects(openUploadArchive(new File(['not-a-zip'],'bad.zip')),{code:'ARCHIVE_DAMAGED'});
  const file=await zipFile([['a.txt','CRC-ORIGINAL-731']],{compression:'STORE'}),data=Buffer.from(await file.arrayBuffer());
  const offset=data.indexOf('CRC-ORIGINAL-731');assert(offset>0);data[offset]=0;
  const archive=await openUploadArchive(new File([data],'bad-crc.zip'));
  try {await assert.rejects(archive.files[0].load(),{code:'ARCHIVE_EXTRACT_FAILED'});}finally{await archive.dispose();}
});
test('archive entry and declared expansion limits reject oversized manifests without expanding payloads',async()=>{
  const many=await zipFile(Array.from({length:ARCHIVE_LIMITS.files+1},(_,i)=>[`${i}.txt`,'a']));
  await assert.rejects(openUploadArchive(many),{code:'ARCHIVE_FILE_LIMIT'});
  const file=await zipFile([['large.txt','tiny']]),data=Buffer.from(await file.arrayBuffer());
  const central=data.indexOf(Buffer.from([0x50,0x4b,0x01,0x02]));assert(central>0);data.writeUInt32LE(ARCHIVE_LIMITS.totalBytes+1,central+24);
  await assert.rejects(openUploadArchive(new File([data],'huge.zip')),{code:'ARCHIVE_EXPANDED_LIMIT'});
});
test('archive origin accompanies the authorized file, not a filesystem path used for COS writes',async()=>{
  const archive=await openUploadArchive(await zipFile([['folder/a.txt','text']]));
  let posted;
  try {
    const source=archive.files[0],file=await source.load();
    await uploadBatchOriginal({entry:{file,filename:file.name,category:'archive',archiveOrigin:source.archiveOrigin},hash:async()=>undefined,put:async()=>{},fetchImpl:async(_,options)=>{
      const input=JSON.parse(options.body);if(!input.uploadId){posted=input;return Response.json({uploadId:'ticket',url:'https://bucket-123.cos.ap-guangzhou.myqcloud.com/archives/incoming/random.txt',headers:{'Content-Type':'application/octet-stream','x-cos-forbid-overwrite':'true'}});}
      return Response.json({id:'resource'});
    }});
    assert.deepEqual(posted.archiveOrigin,{archive:'资料包.zip',path:'folder/a.txt'});assert.equal(posted.filename,'a.txt');
  }finally{await archive.dispose();}
});
test('encrypted entries and symbolic links remain visible but cannot be uploaded as document bytes',async()=>{
  const encryptedWriter=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false,password:'test-only-password'});
  await encryptedWriter.add('private.txt',new TextReader('private fixture'));
  const encrypted=await openUploadArchive(new File([await encryptedWriter.close()],'encrypted.zip'));
  try {assert.match(encrypted.files[0].blockedReason,/加密/);await assert.rejects(encrypted.files[0].load(),{code:'ARCHIVE_ENTRY_UNSUPPORTED'});}finally{await encrypted.dispose();}
  const zip=new JSZip();zip.file('link.txt','../target',{unixPermissions:0o120777});
  const linked=await openUploadArchive(new File([await zip.generateAsync({type:'uint8array',platform:'UNIX'})],'linked.zip'));
  try {assert.match(linked.files[0].blockedReason,/符号链接/);}finally{await linked.dispose();}
});
test('folder names and archive provenance remain searchable after basename deduplication',()=>{
  const file={filename:'说明 (2).txt',archiveOrigin:{archive:'历史资料.zip',path:'2026/交接/说明.txt'}};
  assert.equal(searchResources([file],'交接')[0].hits[0].source,'path');
  assert.equal(searchResources([file],'历史资料')[0].resource,file);
});
