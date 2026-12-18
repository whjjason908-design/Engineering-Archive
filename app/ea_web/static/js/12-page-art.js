/* Explicit, archive-bound, in-memory snapshots. One live page source per pane.
   No desktop preview handlers, Office automation, hyperlinks or embedded HTML. */
'use strict';
const PageArt=(()=>{
  const format=f=>String(f?.name||'').split('.').at(-1).toLowerCase();
  const possible=f=>!!f&&!f.folder&&f.kind!=='folder'&&!f.copy_sha&&/\.(pptx?|docx?|pdf)$/i.test(f.name);
  const modern=f=>possible(f)&&['pptx','docx','pdf'].includes(format(f));
  const guard=signal=>{if(signal.aborted)throw OfficeInk.abort();};
  async function snapshot(card,file,action,signal){
    guard(signal);
    const resp=await fetch('/api/lab/pages',{method:'POST',headers:{...archiveHeaders(),'Content-Type':'application/json'},cache:'no-store',
      credentials:'same-origin',redirect:'error',body:JSON.stringify({card:card.id,revision:card.revision,att:file.id,action}),signal});
    if(!resp.ok)throw Error((await resp.json().catch(()=>null))?.error?.code||'pages_broken');
    const hdr=name=>resp.headers.get('X-EA-'+name);
    if(hdr('Format')!==format(file))throw Error('conflict');
    return {resp,kind:hdr('Format'),stamp:hdr('Stamp'),digest:hdr('Digest'),revised:hdr('Revised')==='1'};
  }
  function message(error){
    if(error?.name==='PasswordException')return L('這份 PDF 需要密碼。','This PDF needs a password.');
    switch(error?.message){
      case 'pages_legacy':return L('這是舊版 Office 二進位檔。請開啟原檔，或另存為 PPTX、DOCX 或 PDF 再試。',
        'Legacy Office file. Open the original or save it as PPTX, DOCX or PDF.');
      case 'pages_large':return L('超過快速預覽的容量或頁數限制。','Too large for quick preview.');
      case 'pages_local':return L('僅支援本機的一般原檔。請先確認檔案已下載。','Only ordinary local files are supported. Check that this file is offline.');
      case 'pages_locked':return L('檔案可能受密碼保護，或使用了不支援的 Office 格式。','Password protected or not a standard Office XML file.');
      case 'pages_unsafe':return L('檔案含有無法安全預覽的元素。','This file contains unsupported elements.');
      case 'pages_cancelled':return L('這次準備時間較長，請重試。','Preparation took too long. Try again.');
      case 'file_missing':case 'attachment_missing':return L('找不到這份原檔，請至詳情重新定位。','Original not found. Relink it in details.');
      case 'conflict':return L('檔案或卡片有變更，請重新整理後再試。','The file or card changed. Refresh and try again.');
      default:return L('無法繪製此文件，請核對格式與原檔。','Could not draw this document. Check the original and its format.');
    }
  }
  const dispose=op=>{try{Promise.resolve(op()).catch(()=>{});}catch{}};
  async function pdf(data,signal){
    const lib=await import('/pdfjs/build/pdf.min.mjs');guard(signal);
    lib.GlobalWorkerOptions.workerSrc='/pdfjs/build/pdf.worker.min.mjs';
    const asset=path=>new URL('/pdfjs/'+path+'/',location.origin).href;
    const task=lib.getDocument({data:new Uint8Array(data),cMapUrl:asset('cmaps'),cMapPacked:true,
      standardFontDataUrl:asset('standard_fonts'),wasmUrl:asset('wasm'),useWasm:false,useWorkerFetch:true,
      maxImageSize:32000000,canvasMaxAreaInBytes:64000000,enableXfa:false,isEvalSupported:false,
      disableAutoFetch:true,disableStream:true,disableRange:true,stopAtErrors:true,verbosity:0});
    let closed=false;
    const close=()=>{if(!closed){closed=true;dispose(()=>task.destroy());}};
    signal.addEventListener('abort',close,{once:true});
    try{
      const doc=await task.promise;guard(signal);
      if(doc.numPages<1||doc.numPages>3000)throw Error('pages_large');
      const first=await doc.getPage(1),base=first.getViewport({scale:1});
      const ratio=new Map();
      return {count:doc.numPages,warnings:new Set(),aspect:n=>ratio.get(n)||base.width/base.height,close,
        paint:async(n,c,width,job)=>{
          guard(signal);guard(job);
          const page=await doc.getPage(n);guard(signal);guard(job);
          const natural=page.getViewport({scale:1});
          if(!(natural.width>0&&natural.height>0))throw Error('pages_broken');
          ratio.set(n,natural.width/natural.height);
          const scale=Math.min(width/natural.width,2800/natural.height,Math.sqrt(4800000/(natural.width*natural.height)));
          const viewport=page.getViewport({scale});
          c.width=Math.max(1,Math.ceil(viewport.width));c.height=Math.max(1,Math.ceil(viewport.height));
          const run=page.render({canvas:c,viewport,annotationMode:lib.AnnotationMode.ENABLE,background:'#fff'});
          const cancel=()=>run.cancel();job.addEventListener('abort',cancel,{once:true});
          try{await run.promise;guard(signal);guard(job);}
          finally{job.removeEventListener('abort',cancel);if(!closed)page.cleanup();}
        }};
    }catch(e){close();throw e;}
  }
  async function load(card,file,signal){
    const {resp,...meta}=await snapshot(card,file,'read',signal);guard(signal);
    let model=null;
    if(meta.kind==='pdf')model=await pdf(await resp.arrayBuffer(),signal);
    else{
      const data=await resp.json();guard(signal);
      const pkg=new OfficeInk.Package(data,signal);
      try{
        model=await (meta.kind==='pptx'?OfficeSlides.presentation(pkg):OfficeWord.documentFlow(pkg));
        if(!model.count||model.count>3000)throw Error('pages_large');
        model.warnings=pkg.warnings;model.close=()=>pkg.close();
        signal.addEventListener('abort',model.close,{once:true});
      }catch(e){pkg.close();throw e;}
    }
    if(signal.aborted){model.close();throw OfficeInk.abort();}
    return {...meta,...model};
  }
  async function fresh(card,file,state,full,signal){
    const now=await snapshot(card,file,full?'digest':'check',signal);
    return now.stamp===state.stamp&&(!full||now.digest===state.digest);
  }
  return {load,message,format,possible,modern,fresh};
})();
