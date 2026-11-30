import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { Network, Folder, FolderOpen, FolderPlus, Upload, Search, LayoutGrid, List, Info, FileText, FileSpreadsheet, Image, Download, Eye, Pencil, Trash2, Move, X, LoaderCircle, ArrowLeft, ChevronRight, RefreshCw, LogOut, ShieldCheck, Users, Lock, CheckCircle2 } from 'lucide-react';
import { auth } from '../firebase';
import './UserDashboard.css';

const functions = getFunctions(auth.app, 'us-central1');
const callable = name => httpsCallable(functions, name, { timeout: 150000 });
const listRoots = callable('branchListAccessibleRoots');
const browse = callable('branchBrowseFolder');
const manageFolder = callable('branchManageFolder');
const manageDocument = callable('branchManageDocument');
const uploadDocument = callable('branchUploadDocument');
const downloadDocument = callable('branchDownloadDocument');
const MAX = 10 * 1024 * 1024;
const extensions = 'pdf doc docx xls xlsx ppt pptx txt csv png jpg jpeg webp gif zip odt ods odp'.split(' ');
const ext = n => String(n || '').split('.').pop().toLowerCase();
const title = item => item?.folderName || item?.fileName || 'Unnamed item';
const date = v => v && !Number.isNaN(new Date(v).getTime()) ? new Date(v).toLocaleString('en-IN') : '—';
const size = n => !Number.isFinite(n) ? '—' : n >= 1048576 ? `${(n/1048576).toFixed(1)} MB` : n >= 1024 ? `${(n/1024).toFixed(1)} KB` : `${n} B`;
const errorText = e => e?.message || 'Unable to complete this request.';
const sort = (a,b) => title(a).localeCompare(title(b), undefined, { numeric: true });
const allowed = (item, right) => item?.rights?.[right] === true;
const permissionLabels = {view:'View',download:'Download / preview',upload:'Upload',createFolder:'Create folder',edit:'Rename',move:'Move',delete:'Delete'};
const previewable = f => ['pdf','txt','csv','png','jpg','jpeg','webp','gif'].includes(ext(f.fileName));
const nameMatches = (f, term) => `${title(f)} ${f.createdByName || ''} ${f.departmentCode || ''}`.toLowerCase().includes(term);
const rootLabel = f => f.type === 'department' ? f.departmentCode || f.departmentId || title(f) : title(f);
function toBase64(file) {
  return new Promise((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]);
    reader.onerror=reader.onabort=()=>reject(new Error(`Cannot read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}
function decode(data) {
  const raw=atob(data.base64), bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
  return new Blob([bytes],{type:data.contentType || 'application/octet-stream'});
}
function saveBlob(blob, name) {
  const url=URL.createObjectURL(blob), a=document.createElement('a');
  a.href=url; a.download=name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
// Refresh authorized data on entry, focus, and once a minute while visible.
// A failed server check discards previous data rather than showing stale access.
function useAuthorizedData(loader) {
  const [data,setData]=useState(null), [loading,setLoading]=useState(true), [error,setError]=useState('');
  const alive=useRef(false), version=useRef(0);
  const refresh=useCallback(async (quiet=false)=>{
    const seq=++version.current;
    if(!quiet) setLoading(true);
    try {
      const result=await loader();
      if(alive.current && seq===version.current) {setData(result.data);setError('');}
    } catch(e) {
      if(alive.current && seq===version.current) {setData(null);setError(errorText(e));}
    } finally {if(alive.current && seq===version.current)setLoading(false);}
  },[loader]);
  useEffect(()=>{
    alive.current=true; refresh();
    const focus=()=>{if(document.visibilityState==='visible')refresh(true);};
    window.addEventListener('focus',focus);
    const timer=setInterval(focus,60000);
    return ()=>{alive.current=false;version.current++;window.removeEventListener('focus',focus);clearInterval(timer);};
  },[refresh]);
  return {data,loading,error,refresh};
}
function Dialog({ title:heading, busy=false, close, children, wide=false }) {
  const ref=useRef(null);
  useEffect(()=>{const d=ref.current;d.showModal();return ()=>{if(d.open)d.close();};},[]);
  return <dialog ref={ref} className={`bvm-dialog ${wide?'bvm-wide':''}`} aria-label={heading} onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <header className="bvm-modal-head"><div><small>BRANCHVAULT REPOSITORY</small><h2>{heading}</h2></div><button type="button" className="bvm-icon" aria-label="Close dialog" onClick={close} disabled={busy}><X size={21}/></button></header>
    {children}
  </dialog>;
}
function Empty({children}) {return <div className="bvm-empty"><FolderOpen size={38} color="#d99a20"/>{children}</div>;}
function Rights({item}) {return <div className="bvm-rights">{Object.entries(permissionLabels).filter(([k])=>allowed(item,k)).map(([k,label])=><span key={k}><CheckCircle2 size={13}/>{label}</span>)}</div>;}
function Details({item,kind='folder'}) {return <><div className="bvm-detail-name">{kind==='folder'?<Folder size={45} fill="#ffd36b" color="#d99a20"/>:<FileIcon item={item}/>}<strong>{title(item)}</strong></div><dl className="bvm-meta">{[['Department',item.departmentCode||item.departmentId],...(kind==='document'?[['File size',size(item.size)]]:[]),[kind==='folder'?'Created by':'Uploaded by',item.createdByName],['Created on',date(item.createdAt)],['Updated by',item.updatedByName],['Updated on',date(item.updatedAt)]].filter(([,v])=>v!==undefined).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v||'—'}</dd></div>)}</dl>{item.rights&&<><h3>Allowed operations</h3><Rights item={item}/></>}</>;}
function FileIcon({item}) {const x=ext(item.fileName), Icon=['xls','xlsx','ods','csv'].includes(x)?FileSpreadsheet:['png','jpg','jpeg','webp','gif'].includes(x)?Image:FileText;return <Icon size={34} color={x==='pdf'?'#c64148':Icon===FileSpreadsheet?'#21834e':'#476db4'} strokeWidth={1.7}/>;}
function FolderCard({item,open,details,root=false,disabled=false}) {
  return <article className="bvm-folder-card"><button type="button" className="bvm-folder-open" disabled={disabled} onClick={()=>open(item.id)}><Folder size={58} fill="#ffd36b" color="#d99a20" strokeWidth={1.7}/><strong>{root?rootLabel(item):title(item)}</strong>{root&&<span>{item.type==='department'?title(item):item.departmentCode||item.departmentId}</span>}<small>{root?(item.primary?'Primary department':'Shared access'):`Created by ${item.createdByName||'—'}`}</small></button><button type="button" className="bvm-link" disabled={disabled} onClick={()=>details(item)}><Info size={15}/> View details</button></article>;
}
function Roots({profile,open}) {
  const {data,loading,error,refresh}=useAuthorizedData(listRoots);
  const roots=data?.roots||[], [search,setSearch]=useState(''), [detailId,setDetailId]=useState(null);
  const detail=roots.find(f=>f.id===detailId), term=search.trim().toLowerCase();
  const primary=roots.filter(f=>f.primary), shared=roots.filter(f=>!f.primary);
  return <><div className="bvm-heading"><div><small>MY WORKSPACE</small><h1>Welcome, {profile.fullName || 'User'}</h1><p>Access your departmental documents and folders shared by the administrator.</p></div><button className="bvm-secondary" onClick={()=>refresh()} disabled={loading}><RefreshCw size={17}/> Refresh</button></div>
    <div className="bvm-stats">{[[Folder,'Primary Department',profile.departmentId||'Not assigned'],[Users,'Shared Folders',data?shared.length:'—'],[ShieldCheck,'Account Status','Approved']].map(([Icon,label,value])=><article key={label}><Icon size={23}/><div><small>{label}</small><strong>{value}</strong></div></article>)}</div>
    {error?<div className="bvm-alert" role="alert">{error}</div>:loading&&!data?<div className="bvm-loading"><LoaderCircle className="bvm-spin"/> Loading your repository...</div>:data&&<section className="bvm-panel bvm-tree-panel"><div className="bvm-section-head"><div><h2>My Repository</h2><p>Click a folder to open it. View details shows your permissions.</p></div><label className="bvm-search"><Search size={17}/><input aria-label="Search accessible folders" placeholder="Search folders..." value={search} onChange={e=>setSearch(e.target.value)}/></label></div><div className="bvm-root"><FolderOpen size={65} fill="#ffd36b" color="#d99a20"/><strong>MY REPOSITORY</strong></div>
      <div className="bvm-groups">{[['My Department',primary],['Shared With Me',shared]].map(([label,items])=><section className="bvm-group" key={label}><h3>{label} <span>{items.length}</span></h3>{items.filter(f=>nameMatches(f,term)).length?<div className="bvm-branches">{items.filter(f=>nameMatches(f,term)).sort(sort).map(f=><FolderCard key={f.id} item={f} root open={open} details={f=>setDetailId(f.id)}/>)}</div>:<Empty>{items.length?'No matching folders.':label==='My Department'?'Your primary folder is unavailable. Contact your administrator.':'No additional folders have been shared with you.'}</Empty>}</section>)}</div></section>}
    {detail&&<Dialog title="Folder details" close={()=>setDetailId(null)}><Details item={detail}/><div className="bvm-actions bvm-end"><button className="bvm-primary" onClick={()=>open(detail.id)}><FolderOpen size={17}/> Open folder</button></div></Dialog>}
  </>;
}
// Destination picker visits only authorized folders, never enumerates Firestore.
function DestinationPicker({source,kind,departmentId,currentFolderId,disabled,onChange}) {
  const [location,setLocation]=useState(''), [stack,setStack]=useState([]);
  const loader=useCallback(()=>location?browse({folderId:location}):listRoots(),[location]);
  const {data,error,loading}=useAuthorizedData(loader);
  const validData=location ? data?.folder?.id===location : Array.isArray(data?.roots);
  const rows=validData?(location?data.folders:data.roots):[];
  const here=validData&&location?data.folder:null;
  const suitable=!!here&&here.departmentId===departmentId&&here.id!==currentFolderId&&allowed(here,'move')&&allowed(here,kind==='folder'?'createFolder':'upload')&&!(kind==='folder'&&data.breadcrumb.some(f=>f.id===source.id));
  useEffect(()=>{onChange(!loading&&!error&&suitable?here.id:'');},[onChange,loading,error,suitable,here?.id]);
  function go(id){onChange('');setStack(old=>[...old,location]);setLocation(id);}
  return <div className="bvm-destination"><div className="bvm-actions"><button type="button" className="bvm-secondary" disabled={disabled||!location} onClick={()=>{onChange('');setLocation(stack.at(-1)||'');setStack(s=>s.slice(0,-1));}}><ArrowLeft size={15}/> Back</button><strong>{here?title(here):'Accessible roots'}</strong></div>{error?<p className="bvm-alert">{error}</p>:loading||!validData?<p>Loading destinations...</p>:<>{suitable?<p className="bvm-hint">Selected destination: {title(here)}</p>:<p className="bvm-hint">Open an authorized destination with the required move and creation/upload rights.</p>}<div className="bvm-dest-list">{rows.filter(f=>f.departmentId===departmentId&&!(kind==='folder'&&f.id===source.id)).sort(sort).map(f=><button type="button" key={f.id} disabled={disabled} onClick={()=>go(f.id)}><Folder size={20} fill="#ffd36b" color="#d99a20"/>{rootLabel(f)}<ChevronRight size={16}/></button>)}</div></>}</div>;
}
function FolderBrowser({folderId,open,home}) {
  const loader=useCallback(()=>browse({folderId}),[folderId]);
  const {data,loading,error:readError,refresh}=useAuthorizedData(loader);
  const folder=data?.folder, folders=data?.folders||[], documents=data?.documents||[];
  const [search,setSearch]=useState(''), [view,setView]=useState('tree'), [modal,setModal]=useState(null), [draft,setDraft]=useState(''), [destination,setDestination]=useState(''), [uploads,setUploads]=useState([]), [progress,setProgress]=useState(''), [busy,setBusy]=useState(false), [error,setError]=useState(''), [message,setMessage]=useState(''), [preview,setPreview]=useState(null), [previewUrl,setPreviewUrl]=useState('');
  const lock=useRef(false);
  const item=modal?.id?(modal.kind==='folder'?(modal.id===folder?.id?folder:folders.find(f=>f.id===modal.id)):documents.find(f=>f.id===modal.id)):null;
  const rights=modal?.kind==='document'?folder:item;
  const writable=data?.departmentStatus==='active';
  const can=(f,right)=>!loading&&!readError&&writable&&allowed(f,right);
  const canDownload=!loading&&!readError&&allowed(folder,'download');
  const term=search.trim().toLowerCase(), shownFolders=folders.filter(f=>nameMatches(f,term)).sort(sort), shownDocs=documents.filter(f=>nameMatches(f,term)).sort(sort);
  useEffect(()=>{if(!preview?.blob)return;const url=URL.createObjectURL(preview.blob);setPreviewUrl(url);return ()=>URL.revokeObjectURL(url);},[preview]);
  useEffect(()=>{if(readError){setModal(null);setPreview(null);setPreviewUrl('');}else if(folder&&!allowed(folder,'download')){setPreview(null);setPreviewUrl('');}},[readError,folder]);
  function show(mode,f=null,kind='folder') {if(lock.current)return;setError('');setMessage('');setDraft(f?title(f):'');setDestination('');setUploads([]);setPreview(null);setPreviewUrl('');setModal({mode,id:f?.id,kind});}
  function close(){if(lock.current)return;setModal(null);setError('');setPreview(null);setPreviewUrl('');}
  function finish(msg){setModal(null);setMessage(msg);setPreview(null);setPreviewUrl('');}
  async function execute(fn){if(lock.current)return;lock.current=true;setBusy(true);setError('');setMessage('');try{await fn();}catch(e){setError(errorText(e));if(['functions/permission-denied','functions/not-found','functions/failed-precondition'].includes(e.code))await refresh(true);}finally{lock.current=false;setBusy(false);setProgress('');}}
  function permitted(mode){if(mode==='create')return can(folder,'createFolder');if(mode==='upload')return can(folder,'upload');return !!item&&item.type!=='department'&&can(rights,mode==='rename'?'edit':mode);}
  async function submit(e){e.preventDefault();if(!modal||!permitted(modal.mode))return;
    await execute(async()=>{if(modal.mode==='create'){await manageFolder({action:'create',parentId:folderId,folderName:draft});finish('Folder created.');await refresh(true);return;}
      const isFolder=modal.kind==='folder', fn=isFolder?manageFolder:manageDocument;
      const payload={action:modal.mode,[isFolder?'folderId':'documentId']:item.id};
      if(modal.mode==='rename')payload[isFolder?'folderName':'fileName']=draft;
      if(modal.mode==='move')payload.destinationId=destination;
      const result=await fn(payload);
      if(modal.mode==='delete'&&item.id===folderId){home();return;}
      finish(result.data?.unchanged?'No changes were needed.':modal.mode==='delete'?'Moved to Recycle Bin.':modal.mode==='move'?'Item moved.':'Item renamed.');await refresh(true);
    });}
  async function upload(e){e.preventDefault();if(!can(folder,'upload')||!uploads.length)return;
    await execute(async()=>{let count=0;const failures=[];for(let i=0;i<uploads.length;i++){const f=uploads[i];setProgress(`Uploading ${i+1} of ${uploads.length}: ${f.name}`);try{if(!f.name.includes('.')||!extensions.includes(ext(f.name)))throw new Error('Unsupported file type.');if(f.size<1||f.size>MAX)throw new Error('File must be 1 byte–10 MB.');await uploadDocument({parentId:folderId,fileName:f.name,base64:await toBase64(f)});count++;}catch(err){failures.push({file:f,reason:errorText(err)});}}
      if(failures.length){setUploads(failures.map(f=>f.file));setError(failures.map(f=>`${f.file.name}: ${f.reason}`).join('\n'));if(count)setMessage(`${count} uploaded. Failed files remain selected.`);}else finish(`${count} file(s) uploaded.`);await refresh(true);
    });}
  async function download(f,showPreview=false){if(!canDownload||lock.current)return;if(showPreview)show('preview',f,'document');await execute(async()=>{const {data:result}=await downloadDocument({documentId:f.id});const blob=decode(result);if(showPreview)setPreview({blob,name:result.fileName,type:result.contentType,text:['text/plain','text/csv'].includes(result.contentType)?await blob.slice(0,200000).text():null});else{saveBlob(blob,result.fileName);setMessage('Download started.');}});}
  const closeable=()=>{if(!busy)home();};
  return <><nav className="bvm-breadcrumb" aria-label="Folder path"><button disabled={busy} onClick={closeable}><ArrowLeft size={16}/> My Repository</button>{data?.breadcrumb?.map((f,i)=><span key={f.id}><ChevronRight size={15}/>{i===data.breadcrumb.length-1?<strong aria-current="page">{f.folderName}</strong>:<button disabled={busy} onClick={()=>open(f.id)}>{f.folderName}</button>}</span>)}</nav>
    {readError?<div className="bvm-alert" role="alert">{readError}<div className="bvm-actions"><button className="bvm-secondary" onClick={()=>refresh()}>Retry</button><button className="bvm-secondary" onClick={home}>Back to repository</button></div></div>:!folder?<div className="bvm-loading"><LoaderCircle className="bvm-spin"/> Loading authorized folder...</div>:<><div className="bvm-heading"><div><small>{folder.type==='department'?'DEPARTMENT FOLDER':'SHARED / NESTED FOLDER'}</small><h1><FolderOpen size={37} fill="#ffd36b" color="#d99a20"/> {title(folder)}</h1><p>Department: {folder.departmentId} · Created by {folder.createdByName||'—'}</p></div><div className="bvm-actions"><button className="bvm-secondary" disabled={busy||loading} onClick={()=>refresh()}><RefreshCw size={17}/> Refresh</button><button className="bvm-secondary" disabled={busy} onClick={()=>show('details',folder)}><Info size={17}/> View details</button></div></div>
    {!modal&&error&&<div className="bvm-alert" role="alert">{error}</div>}{!modal&&message&&<div className="bvm-success" role="status">{message}</div>}
    <section className="bvm-panel"><div className="bvm-toolbar"><div className="bvm-actions">{allowed(folder,'createFolder')&&<button className="bvm-primary" disabled={busy||!can(folder,'createFolder')} onClick={()=>show('create')}><FolderPlus size={18}/> Create Folder</button>}{allowed(folder,'upload')&&<button className="bvm-dark" disabled={busy||!can(folder,'upload')} onClick={()=>show('upload')}><Upload size={18}/> Upload Files</button>}{!allowed(folder,'createFolder')&&!allowed(folder,'upload')&&<span className="bvm-restricted"><Lock size={15}/> No creation or upload access</span>}</div><label className="bvm-search"><Search size={17}/><input aria-label="Search current folder" placeholder="Search folders and documents..." value={search} onChange={e=>setSearch(e.target.value)}/></label><div className="bvm-toggle">{[['tree',Network,'Tree'],['grid',LayoutGrid,'Grid'],['list',List,'List']].map(([v,Icon,label])=><button key={v} aria-pressed={view===v} onClick={()=>setView(v)}><Icon size={16}/>{label}</button>)}</div></div>
      <div className="bvm-access"><ShieldCheck size={17}/><Rights item={folder}/></div>
      <section className="bvm-section"><h2>Folders <span>{shownFolders.length}</span></h2>{!shownFolders.length?<Empty>{term?'No matching folders.':'No accessible subfolders.'}</Empty>:view==='tree'?<div className="bvm-tree-inner"><div className="bvm-root"><Folder size={52} fill="#ffd36b" color="#d99a20"/><strong>{title(folder)}</strong></div><div className="bvm-stem"/><div className="bvm-branches">{shownFolders.map(f=><FolderCard key={f.id} item={f} open={open} details={f=>show('details',f)} disabled={busy}/>)}</div></div>:<div className={view==='grid'?'bvm-grid':'bvm-list'}>{shownFolders.map(f=><FolderCard key={f.id} item={f} open={open} details={f=>show('details',f)} disabled={busy}/>)}</div>}</section>
      <section className="bvm-section"><h2>Documents <span>{shownDocs.length}</span></h2>{!shownDocs.length?<Empty>{term?'No matching documents.':'No documents in this folder.'}</Empty>:<div className={view==='grid'?'bvm-grid':'bvm-list'}>{shownDocs.map(f=><article className="bvm-document" key={f.id}><button className="bvm-document-main" disabled={busy} onClick={()=>canDownload&&previewable(f)?download(f,true):show('details',f,'document')}><FileIcon item={f}/><span><strong>{title(f)}</strong><small>{ext(f.fileName).toUpperCase()} · {size(f.size)}</small><small>Uploaded by {f.createdByName||'—'}</small></span></button><div className="bvm-actions">{allowed(folder,'download')&&<>{previewable(f)&&<button className="bvm-icon" disabled={busy||!canDownload} aria-label={`Preview ${title(f)}`} title="Preview" onClick={()=>download(f,true)}><Eye size={18}/></button>}<button className="bvm-icon" disabled={busy||!canDownload} aria-label={`Download ${title(f)}`} title="Download" onClick={()=>download(f)}><Download size={18}/></button></>}<button className="bvm-link" disabled={busy} onClick={()=>show('details',f,'document')}><Info size={15}/> View details</button></div></article>)}</div>}</section>
      <footer className="bvm-footer">{folders.length} accessible folder(s) · {documents.length} document(s) · {size(documents.reduce((sum,d)=>sum+(Number(d.size)||0),0))}</footer></section></>}
    {modal&&folder&&!readError&&<Dialog title={{details:'Item details',create:'Create Folder',upload:'Upload Files',rename:'Rename item',move:'Move item',delete:'Move to Recycle Bin',preview:'Document preview'}[modal.mode]} busy={busy} close={close} wide={modal.mode==='preview'}>
      {error&&<div className="bvm-alert" role="alert">{error}</div>}{message&&<div className="bvm-success" role="status">{message}</div>}
      {modal.id&&!item?<p className="bvm-alert">This item is no longer available.</p>:modal.mode==='details'&&item?<><Details item={item} kind={modal.kind}/><div className="bvm-actions bvm-end">{modal.kind==='document'&&allowed(folder,'download')&&<button className="bvm-secondary" disabled={busy||!canDownload} onClick={()=>download(item)}><Download size={16}/> Download</button>}{item.type!=='department'&&[['rename','edit',Pencil,'Rename'],['move','move',Move,'Move'],['delete','delete',Trash2,'Delete']].filter(([,right])=>allowed(rights,right)).map(([mode,right,Icon,label])=><button key={mode} className={mode==='delete'?'bvm-danger':'bvm-secondary'} disabled={busy||!can(rights,right)} onClick={()=>show(mode,item,modal.kind)}><Icon size={16}/>{label}</button>)}</div></>:['create','rename','move','delete'].includes(modal.mode)?<form onSubmit={submit} className="bvm-form">
        {['create','rename'].includes(modal.mode)&&<label>{modal.kind==='folder'?'Folder name':'File name'}<input autoFocus required maxLength={modal.kind==='folder'?120:180} value={draft} onChange={e=>setDraft(e.target.value)} disabled={busy}/></label>}
        {modal.mode==='rename'&&modal.kind==='document'&&<p className="bvm-hint">Keep the original file extension.</p>}
        {modal.mode==='move'&&<><p>Move {title(item)} within the same department.</p><DestinationPicker source={item} kind={modal.kind} departmentId={folder.departmentId} currentFolderId={folderId} disabled={busy} onChange={setDestination}/><p className="bvm-hint">Folder moves also require inherited move access. The server verifies the complete hierarchy before saving.</p></>}
        {modal.mode==='delete'&&<p className="bvm-hint">Move <strong>{title(item)}</strong> to the Recycle Bin? {modal.kind==='folder'?'Only empty folders can be deleted.':''} Your name and the deletion time will be recorded.</p>}
        <div className="bvm-actions bvm-end"><button type="button" className="bvm-secondary" disabled={busy} onClick={close}>Cancel</button><button className={modal.mode==='delete'?'bvm-danger':'bvm-primary'} disabled={busy||!permitted(modal.mode)||(['create','rename'].includes(modal.mode)&&!draft.trim())||(modal.mode==='move'&&!destination)}>{busy?'Saving...':{create:'Create Folder',rename:'Save Name',move:'Move Here',delete:'Confirm Delete'}[modal.mode]}</button></div></form>:modal.mode==='upload'?<form className="bvm-form" onSubmit={upload}><p className="bvm-hint">Select supported documents or images. Maximum 10 MB per file.</p><label className="bvm-upload"><Upload size={25}/> Choose files<input type="file" multiple accept={extensions.map(e=>`.${e}`).join(',')} disabled={busy} onChange={e=>{setUploads(Array.from(e.target.files||[]));setError('');}}/></label>{uploads.map((f,i)=><div className="bvm-upload-row" key={`${f.name}-${i}`}><span>{f.name} · {size(f.size)}</span><button type="button" className="bvm-icon" disabled={busy} aria-label={`Remove ${f.name}`} onClick={()=>setUploads(old=>old.filter((_,j)=>j!==i))}><X size={16}/></button></div>)}{progress&&<p role="status">{progress}</p>}<div className="bvm-actions bvm-end"><button className="bvm-secondary" type="button" disabled={busy} onClick={close}>Cancel</button><button className="bvm-primary" disabled={busy||!uploads.length||!can(folder,'upload')}>{busy?'Uploading...':`Upload ${uploads.length} file(s)`}</button></div></form>:modal.mode==='preview'?<>{!allowed(folder,'download')?<p className="bvm-alert">Download permission is no longer available.</p>:busy?<div className="bvm-loading"><LoaderCircle className="bvm-spin"/> Loading preview...</div>:preview&&<><p>{preview.name}</p>{preview.type.startsWith('image/')?<img className="bvm-preview-image" src={previewUrl||undefined} alt={preview.name}/>:preview.text!==null?<pre className="bvm-preview-text">{preview.text}</pre>:preview.type==='application/pdf'?<><iframe sandbox="" title={preview.name} src={previewUrl||undefined} className="bvm-preview-pdf"/><p className="bvm-hint">If embedded PDF preview is blocked, download to open locally.</p></>:<p>Preview unavailable.</p>}<div className="bvm-actions bvm-end"><button className="bvm-primary" disabled={!canDownload} onClick={()=>download(item)}><Download size={16}/> Download</button></div></>}</>:null}
    </Dialog>}
  </>;
}
export default function UserDashboard(){
  const {profile,user}=useOutletContext();const navigate=useNavigate();const [params,setParams]=useSearchParams();const folderId=params.get('folder');const [signingOut,setSigningOut]=useState(false),[logoutError,setLogoutError]=useState('');
  function open(id){setParams({folder:id});}function home(){setParams({});}
  async function logout(){setSigningOut(true);setLogoutError('');try{await signOut(auth);navigate('/login',{replace:true});}catch(e){setLogoutError(errorText(e));setSigningOut(false);}}
  // Remount on assignment changes, so an old repository view cannot carry over.
  const identity=`${user?.uid||profile.uid}:${profile.departmentId}:${profile.assignedFolderId}`;
  return <main className="bvm-page"><header className="bvm-top"><button className="bvm-brand" onClick={home}><Network size={27}/><span><strong>BranchVault</strong><small>DEPARTMENT WORKSPACE</small></span></button><div className="bvm-top-user"><span className="bvm-avatar">{String(profile.fullName||'U').trim().slice(0,2).toUpperCase()}</span><div className="bvm-profile"><strong>{profile.fullName||'User'}</strong><small>{profile.designation||'Department user'}</small></div><button className="bvm-logout" disabled={signingOut} onClick={logout}><LogOut size={17}/>{signingOut?'Signing out...':'Logout'}</button></div></header><div className="bvm-content">{logoutError&&<div className="bvm-alert" role="alert">{logoutError}</div>}{folderId?<FolderBrowser key={`${identity}:${folderId}`} folderId={folderId} open={open} home={home}/>:<Roots key={identity} profile={profile} open={open}/>}<p className="bvm-security"><ShieldCheck size={17}/> Folder access is verified on the server. Shared permissions are controlled by your administrator.</p></div></main>;
}
