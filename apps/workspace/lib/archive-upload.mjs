import {archivePath,validateArchiveOrigin} from "./archive-origin.mjs";
import {ORIGINAL_FORMATS} from "./upload-formats.mjs";
import {BATCH_MAX_FILES} from "./batch-upload.mjs";
export const ARCHIVE_LIMITS={compressedBytes:512*1024**2,fileBytes:100*1024**2,totalBytes:1024**3,files:BATCH_MAX_FILES,entries:5000};
export class ArchiveUploadError extends Error {
  constructor(code){super(code);this.code=code;}
}
/** @returns {never} */
const fail=code=>{throw new ArchiveUploadError(code);};
function uniqueName(original,used) {
  const dot=original.lastIndexOf("."),extension=dot>0?original.slice(dot):"",stem=dot>0?original.slice(0,dot):original;
  for(let count=1;;count++) {
    const suffix=count===1?"":` (${count})`;
    const name=stem.slice(0,200-extension.length-suffix.length).replace(/[\ud800-\udbff]$/u,"")+suffix+extension;
    const key=name.toLowerCase();if(!used.has(key)){used.add(key);return name;}
  }
}
/**
 * @param {File} file
 * @param {{encoding?:string,signal?:AbortSignal}} options
 * @returns {Promise<{files:{name:string,size:number,archiveOrigin:{archive:string,path:string},blockedReason:string,load:()=>Promise<File>}[],ignored:string[],totalBytes:number,dispose:()=>Promise<void>}>}
 */
export async function openUploadArchive(file,{encoding="auto",signal}={}) {
  if(!/^.+\.zip$/i.test(file.name)||!file.size)fail("ARCHIVE_FORMAT_UNSUPPORTED");
  if(file.size>ARCHIVE_LIMITS.compressedBytes)fail("ARCHIVE_COMPRESSED_LIMIT");
  const {ZipReader,BlobReader,ERR_UNSAFE_FILENAME}=await import("@zip.js/zip.js/lib/zip-core-native.js");
  const reader=new ZipReader(new BlobReader(file),{useWebWorkers:false,strictness:"strict",checkCrc32:true,
    ...(encoding==="auto"?{}:{filenameEncoding:encoding})});
  let closed=false,totalBytes=0,seen=0;
  const files=[],ignored=[],used=new Set();
  async function dispose(){closed=true;await reader.close();}
  try {
    for await(const entry of reader.getEntriesGenerator({signal})) {
      signal?.throwIfAborted();if(++seen>ARCHIVE_LIMITS.entries)fail("ARCHIVE_FILE_LIMIT");
      const path=archivePath(entry.filename);
      if(entry.directory)continue;
      if(!Number.isSafeInteger(entry.uncompressedSize)||entry.uncompressedSize<0)fail("ARCHIVE_DAMAGED");
      totalBytes+=entry.uncompressedSize;if(totalBytes>ARCHIVE_LIMITS.totalBytes)fail("ARCHIVE_EXPANDED_LIMIT");
      const base=path.split("/").at(-1);
      if(path.split("/").includes("__MACOSX")||base===".DS_Store"||base.startsWith("._")){ignored.push(path);continue;}
      if(files.length>=ARCHIVE_LIMITS.files)fail("ARCHIVE_FILE_LIMIT");
      const name=uniqueName(base,used),ext=name.split(".").at(-1)?.toLowerCase();
      const blockedReason=entry.encrypted?"加密文件暂不支持展开，请先在本地解密。":entry.symlink?"符号链接不作为原件上传，请提供实际文件。":
        !entry.uncompressedSize?"空文件暂不支持上传。":entry.uncompressedSize>ARCHIVE_LIMITS.fileBytes?"单个解压文件超过100 MB，请单独上传。":
        !ORIGINAL_FORMATS.includes(ext)?"当前资料库不支持此扩展名，尚未上传。":"";
      const archiveOrigin=validateArchiveOrigin({archive:file.name,path});
      files.push({name,size:entry.uncompressedSize,archiveOrigin,blockedReason,
        async load(){
          if(closed)fail("ARCHIVE_CLOSED");if(blockedReason)fail("ARCHIVE_ENTRY_UNSUPPORTED");
          const readSignal=AbortSignal.any([signal,AbortSignal.timeout(120000)].filter(Boolean));
          const chunks=[];let bytes=0;
          try {
            await entry.getData(new WritableStream({write(chunk){
              bytes+=chunk.byteLength;if(bytes>ARCHIVE_LIMITS.fileBytes||bytes>entry.uncompressedSize)fail("ARCHIVE_EXPANDED_LIMIT");
              chunks.push(Uint8Array.from(chunk));
            }}),{signal:readSignal,useWebWorkers:false,checkCrc32:true,strictness:"strict"});
            if(bytes!==entry.uncompressedSize)fail("ARCHIVE_DAMAGED");
            return new File(chunks,name,{type:"application/octet-stream",lastModified:entry.lastModDate?.getTime()||0});
          }catch(error){chunks.length=0;if(error instanceof ArchiveUploadError)throw error;fail("ARCHIVE_EXTRACT_FAILED");}
        }
      });
    }
    if(!files.length)fail("ARCHIVE_NO_FILES");
    return {files,ignored,totalBytes,dispose};
  }catch(error){await dispose();if(error instanceof ArchiveUploadError||error.code==="ARCHIVE_PATH_INVALID")throw error;
    if(error.message===ERR_UNSAFE_FILENAME)fail("ARCHIVE_PATH_INVALID");fail("ARCHIVE_DAMAGED");}
}
export async function materializeBatchFile(source) {return source.load?source.load():source;}
