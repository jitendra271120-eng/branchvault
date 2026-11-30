import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { ArrowLeft, ChevronRight, Folder, FolderOpen, FolderPlus, Upload, Search, LayoutGrid, List, Network, Info, FileText, FileSpreadsheet, Image, Download, Eye, Pencil, Trash2, Move, X, LoaderCircle } from 'lucide-react';
import { auth, db } from '../firebase';
import './FolderContents.css';

const functions = getFunctions(auth.app, 'us-central1');
const call = name => httpsCallable(functions, name, { timeout: 150000 });
const manageFolder = call('branchManageFolder');
const manageDocument = call('branchManageDocument');
const uploadDocument = call('branchUploadDocument');
const downloadDocument = call('branchDownloadDocument');
const MAX = 10 * 1024 * 1024;
const extensions = 'pdf doc docx xls xlsx ppt pptx txt csv png jpg jpeg webp gif zip odt ods odp'.split(' ');
const accept = extensions.map(e => `.${e}`).join(',');
const ext = name => String(name).split('.').pop().toLowerCase();
const date = v => v?.toDate ? v.toDate().toLocaleString('en-IN') : '—';
const size = n => !Number.isFinite(n) ? '—' : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`;
const errorText = e => e?.code === 'functions/not-found' ? 'Item or Cloud Function not found. Check the deployment and try again.' : e?.message || 'Something went wrong.';
const previewable = f => ['pdf','txt','csv','png','jpg','jpeg','webp','gif'].includes(ext(f.fileName));
const titleOf = item => item.folderName || item.fileName || 'Unnamed item';
const sortByName = (a,b) => titleOf(a).localeCompare(titleOf(b), undefined, { numeric: true });
function ancestry(item, map) {
  const result = [], seen = new Set();
  let f = item;
  while (f) {
    if (seen.has(f.id)) return [];
    seen.add(f.id); result.unshift(f);
    if (f.parentId === 'root') return result;
    f = map.get(f.parentId);
  }
  return [];
}
function readBase64(file) {
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error(`Cannot read ${file.name}.`));
    reader.onabort = () => reject(new Error('File reading cancelled.'));
    reader.readAsDataURL(file);
  });
}
function decode(data) {
  const raw = atob(data.base64);
  const bytes = new Uint8Array(raw.length);
  for (let i=0; i<raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Blob([bytes], { type: data.contentType || 'application/octet-stream' });
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function FileIcon({ file, size: iconSize = 34 }) {
  const type = ext(file.fileName);
  const Icon = ['xls','xlsx','csv','ods'].includes(type) ? FileSpreadsheet : ['png','jpg','jpeg','webp','gif'].includes(type) ? Image : FileText;
  const color = type === 'pdf' ? '#c64148' : ['xls','xlsx','csv','ods'].includes(type) ? '#21834e' : ['ppt','pptx','odp'].includes(type) ? '#c66c28' : '#476db4';
  return <Icon size={iconSize} color={color} strokeWidth={1.7}/>;
}
function Modal({ children, title, close, busy, wide = false }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => { if (d?.open) d.close(); }; }, []);
  return <dialog ref={ref} className={`bvf-dialog ${wide ? 'bvf-wide' : ''}`} aria-label={title} onCancel={e=>{e.preventDefault(); if (!busy) close();}}>
    <div className="bvf-dialog-head"><h2>{title}</h2><button type="button" className="bvf-icon" aria-label="Close dialog" onClick={close} disabled={busy}><X size={20}/></button></div>
    {children}
  </dialog>;
}

// Reusable by the future user repository. Parent supplies only allowed department records.
export default function FolderContents({ folderId, departments, onOpenFolder, onBack, onDepartmentDetails }) {
  const [folder, setFolder] = useState(null);
  const [allFolders, setAllFolders] = useState([]);
  const [files, setFiles] = useState([]);
  const [loadingFolder, setLoadingFolder] = useState(true);
  const [loadingChildren, setLoadingChildren] = useState(true);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [folderError, setFolderError] = useState('');
  const [childrenError, setChildrenError] = useState('');
  const [filesError, setFilesError] = useState('');
  const [search, setSearch] = useState('');
  const [view, setView] = useState('tree');
  const [modal, setModal] = useState(null);
  const [draft, setDraft] = useState('');
  const [destination, setDestination] = useState('');
  const [uploads, setUploads] = useState([]);
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const lock = useRef(false);
  useEffect(() => onSnapshot(doc(db, 'branch_folders', folderId), snap => {
    const f = snap.data();
    setFolder(f && f.isDeleted === false ? { ...f, id: snap.id } : null);
    setFolderError(f && f.isDeleted === false ? '' : 'Folder not found or deleted.');
    setLoadingFolder(false);
  }, err => { setFolder(null); setFolderError(errorText(err)); setLoadingFolder(false); }), [folderId]);
  const depId = folder?.departmentId;
  const department = departments.find(d => d.departmentId === depId || d.id === depId);
  useEffect(() => {
    if (!depId) return;
    const q = query(collection(db,'branch_folders'), where('departmentId','==',depId), where('isDeleted','==',false));
    return onSnapshot(q, snap => { setAllFolders(snap.docs.map(d=>({...d.data(),id:d.id}))); setChildrenError(''); setLoadingChildren(false); }, err=>{setAllFolders([]);setChildrenError(errorText(err));setLoadingChildren(false);});
  }, [depId]);
  useEffect(() => {
    if (!depId) return;
    const q = query(collection(db,'branch_documents'), where('departmentId','==',depId), where('parentId','==',folderId), where('isDeleted','==',false));
    return onSnapshot(q, snap => { setFiles(snap.docs.map(d=>({...d.data(),id:d.id})));setFilesError('');setLoadingFiles(false); }, err=>{setFiles([]);setFilesError(errorText(err));setLoadingFiles(false);});
  }, [depId,folderId]);
  useEffect(() => {
    if (!preview?.blob) return;
    const url = URL.createObjectURL(preview.blob); setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [preview]);
  const map = useMemo(()=>new Map(allFolders.map(f=>[f.id,f])),[allFolders]);
  const chain = useMemo(()=>folder ? ancestry(folder,map) : [],[folder,map]);
  const validPath = chain.length > 0 && chain[0].id === department?.rootFolderId;
  const childFolders = allFolders.filter(f=>f.parentId===folderId).sort(sortByName);
  const term = search.trim().toLowerCase();
  const matches = item => `${titleOf(item)} ${item.createdByName || ''}`.toLowerCase().includes(term);
  const shownFolders = childFolders.filter(matches);
  const shownFiles = [...files].sort(sortByName).filter(matches);
  const loading = loadingFolder || loadingChildren || loadingFiles;
  const writable = department?.status === 'active' && validPath && !loading && !folderError && !childrenError && !filesError;
  const selected = modal?.item ? (modal.kind==='folder' ? map.get(modal.item.id) : files.find(f=>f.id===modal.item.id)) || modal.item : null;
  const destinations = allFolders.map(f=>({ ...f, chain: ancestry(f,map) })).filter(f=>f.chain.length && f.chain[0].id===department?.rootFolderId && f.id!==selected?.parentId && !(modal?.kind==='folder' && f.chain.some(p=>p.id===selected?.id))).map(f=>({...f,label:f.chain.map(p=>p.type==='department' ? department?.departmentCode || p.folderName : p.folderName).join(' / ')})).sort((a,b)=>a.label.localeCompare(b.label));
  function open(mode, item=null, kind='folder') {
    if (lock.current) return;
    setError(''); setMessage(''); setDraft(item ? titleOf(item) : ''); setDestination(''); setUploads([]); setProgress(''); setPreview(null); setPreviewUrl('');
    setModal({mode,item,kind});
  }
  function close() { if (lock.current) return; setModal(null); setError(''); setPreview(null); setPreviewUrl(''); }
  async function execute(fn) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setMessage('');
    try { await fn(); } catch (e) { console.error(e); setError(errorText(e)); }
    finally { lock.current=false; setBusy(false); setProgress(''); }
  }
  function finish(msg) { setModal(null); setMessage(msg); setPreview(null); setPreviewUrl(''); }
  async function submit(e) {
    e.preventDefault();
    if (!writable || !modal) return;
    await execute(async()=>{
      if (modal.mode==='create') {
        await manageFolder({action:'create',parentId:folderId,folderName:draft}); finish('Folder created.'); return;
      }
      const isFolder=modal.kind==='folder';
      const fn=isFolder?manageFolder:manageDocument;
      const payload={action:modal.mode,[isFolder?'folderId':'documentId']:selected.id};
      if (modal.mode==='rename') payload[isFolder?'folderName':'fileName']=draft;
      if (modal.mode==='move') payload.destinationId=destination;
      const result=await fn(payload);
      finish(result.data?.unchanged?'No changes were needed.':modal.mode==='delete'?'Moved to Recycle Bin.':modal.mode==='move'?'Item moved.':'Item renamed.');
    });
  }
  async function upload(e) {
    e.preventDefault(); if (!writable || !uploads.length) return;
    await execute(async()=>{
      let count=0; const failed=[];
      for (let i=0;i<uploads.length;i++) {
        const f=uploads[i]; setProgress(`Uploading ${i+1} of ${uploads.length}: ${f.name}`);
        try {
          if (!extensions.includes(ext(f.name)) || !f.name.includes('.')) throw new Error('Unsupported file type.');
          if (f.size<1 || f.size>MAX) throw new Error('File must be 1 byte–10 MB.');
          await uploadDocument({parentId:folderId,fileName:f.name,base64:await readBase64(f)}); count++;
        } catch (err) { failed.push({file:f,reason:errorText(err)}); }
      }
      if (failed.length) {
        setUploads(failed.map(f=>f.file)); setError(failed.map(f=>`${f.file.name}: ${f.reason}`).join('\n'));
        if (count) setMessage(`${count} file(s) uploaded. Failed files remain selected for retry.`);
      } else finish(`${count} file(s) uploaded successfully.`);
    });
  }
  async function download(file, show=false) {
    if (show) open('preview',file,'document');
    await execute(async()=>{
      const {data}=await downloadDocument({documentId:file.id});
      const blob=decode(data);
      if (show) setPreview({blob,name:data.fileName,type:data.contentType,text:['text/plain','text/csv'].includes(data.contentType)?(await blob.slice(0,200000).text()):null});
      else {saveBlob(blob,data.fileName);setMessage('Download started.');}
    });
  }
  const displayName = folder?.type==='department' ? department?.departmentCode || folder?.folderName : folder?.folderName;
  return <div className="bvf">
    <nav className="bvd-breadcrumb" aria-label="Folder path"><button type="button" disabled={busy} onClick={onBack}><ArrowLeft size={16}/> Central Repository</button>
      {chain.map((f,i)=><span className="bvf-crumb" key={f.id}><ChevronRight size={15}/>{i===chain.length-1?<span aria-current="page">{f.type==='department'?department?.departmentCode||f.folderName:f.folderName}</span>:<button type="button" disabled={busy} onClick={()=>onOpenFolder(f.id)}>{f.type==='department'?department?.departmentCode||f.folderName:f.folderName}</button>}</span>)}
    </nav>
    {folderError ? <div className="bvd-alert" role="alert">{folderError}</div> : loadingFolder ? <div className="bvd-empty"><LoaderCircle className="bvd-spin"/> Loading folder...</div> : folder && <>
      <div className="bvd-heading bvd-open-heading"><div><small>{folder.type==='department'?'DEPARTMENT FOLDER':'SUBFOLDER'}</small><h1><FolderOpen size={38} fill="#ffd36b" color="#d99a20"/> {displayName}</h1><p>{folder.type==='department'?department?.departmentName:`Created by ${folder.createdByName||'—'} · ${date(folder.createdAt)}`}</p></div>
        <button className="bvd-primary" type="button" disabled={busy} onClick={()=>folder.type==='department'&&department&&onDepartmentDetails?onDepartmentDetails(department):open('details',folder,'folder')}><Info size={17}/> View details</button></div>
      {department?.status!=='active' && <div className="bvf-notice">This department is inactive or unavailable. Changes are disabled.</div>}
      {childrenError && <div className="bvd-alert" role="alert">Folders: {childrenError}</div>}
      {filesError && <div className="bvd-alert" role="alert">Documents: {filesError}</div>}
      {!loadingChildren && !validPath && <div className="bvd-alert" role="alert">The folder hierarchy could not be verified. Changes are disabled.</div>}
      {error && !modal && <div className="bvd-alert bvf-lines" role="alert">{error}</div>}
      {message && !modal && <div className="bvd-success" role="status">{message}</div>}
      <section className="bvd-folder-view">
        <div className="bvf-toolbar"><div className="bvf-actions"><button className="bvd-primary" disabled={!writable||busy} onClick={()=>open('create')}><FolderPlus size={18}/> Create Folder</button><button className="bvf-dark" disabled={!writable||busy} onClick={()=>open('upload')}><Upload size={18}/> Upload Files</button></div><span className={`bvd-status ${department?.status==='active'?'bvd-active':''}`}>{department?.status||'Unavailable'}</span></div>
        <div className="bvf-filter"><label className="bvf-search"><Search size={18}/><input aria-label="Search current folder" placeholder="Search folders and documents..." value={search} onChange={e=>setSearch(e.target.value)}/></label><div className="bvf-view-toggle" aria-label="Display mode">{[['tree',Network,'Tree'],['grid',LayoutGrid,'Grid'],['list',List,'List']].map(([v,Icon,label])=><button key={v} type="button" aria-pressed={view===v} onClick={()=>setView(v)} title={label}><Icon size={17}/><span>{label}</span></button>)}</div></div>
        {loading ? <div className="bvd-empty"><LoaderCircle className="bvd-spin"/> Loading folder contents...</div> : <>
          <div className="bvf-section"><div className="bvf-section-head"><h2>Folders <span>{shownFolders.length}</span></h2></div>
            {!shownFolders.length?<div className="bvf-empty-small"><Folder size={28} color="#d99a20"/> {term?'No matching folders.':'No subfolders yet.'}</div>:view==='tree'?<div className="bvf-tree bvd-tree-scroll"><div className="bvd-tree-canvas"><div className="bvd-root"><Folder size={56} fill="#ffd36b" color="#d99a20"/><strong>{displayName}</strong></div><div className="bvd-root-stem"/><div className="bvd-branches">{shownFolders.map(f=><div className="bvd-branch" key={f.id}><div className="bvd-folder-wrap"><button type="button" className="bvd-node" disabled={busy} onClick={()=>onOpenFolder(f.id)}><Folder size={52} fill="#ffd36b" color="#d99a20"/><strong>{f.folderName}</strong><span className="bvd-node-name">Created by {f.createdByName||'—'}</span></button><button type="button" className="bvd-details-link" disabled={busy} onClick={()=>open('details',f,'folder')}><Info size={15}/> View details</button></div></div>)}</div></div></div>:<div className={view==='grid'?'bvf-grid':'bvf-list'}>{shownFolders.map(f=><article className="bvf-card" key={f.id}><button className="bvf-open" disabled={busy} onClick={()=>onOpenFolder(f.id)}><Folder size={44} fill="#ffd36b" color="#d99a20"/><span><strong>{f.folderName}</strong><small>Created by {f.createdByName||'—'}</small></span></button><button className="bvf-details" disabled={busy} onClick={()=>open('details',f,'folder')}><Info size={15}/> View details</button></article>)}</div>}
          </div>
          <div className="bvf-section"><div className="bvf-section-head"><h2>Documents <span>{shownFiles.length}</span></h2></div>
            {!shownFiles.length?<div className="bvf-empty-small"><FileText size={28}/> {term?'No matching documents.':'No documents uploaded yet.'}</div>:<div className={view==='grid'?'bvf-grid':'bvf-list'}>{shownFiles.map(f=><article className="bvf-card" key={f.id}><button className="bvf-open" disabled={busy} onClick={()=>previewable(f)?download(f,true):open('details',f,'document')}><FileIcon file={f}/><span><strong>{f.fileName}</strong><small>{ext(f.fileName).toUpperCase()} · {size(f.size)}</small><small>Uploaded by {f.uploadedByName||f.createdByName||'—'}</small></span></button><div className="bvf-file-actions">{previewable(f)&&<button className="bvf-icon" disabled={busy} aria-label={`Preview ${f.fileName}`} title="Preview" onClick={()=>download(f,true)}><Eye size={17}/></button>}<button className="bvf-icon" disabled={busy} aria-label={`Download ${f.fileName}`} title="Download" onClick={()=>download(f)}><Download size={17}/></button><button className="bvf-details" disabled={busy} onClick={()=>open('details',f,'document')}><Info size={15}/> View details</button></div></article>)}</div>}
          </div>
          <div className="bvf-footer">{childFolders.length} folder(s) · {files.length} document(s) · {size(files.reduce((n,f)=>n+(Number(f.size)||0),0))} in this folder</div>
        </>}
      </section>
    </>}
    {modal && <Modal title={{details:'Item details',create:'Create Folder',rename:'Rename item',move:'Move item',delete:'Move to Recycle Bin',upload:'Upload Files',preview:'Document preview'}[modal.mode]} close={close} busy={busy} wide={modal.mode==='preview'}>
      {error && <div className="bvd-alert bvf-lines" role="alert">{error}</div>}{message&&<div className="bvd-success" role="status">{message}</div>}
      {modal.mode==='details' && selected && <><div className="bvf-detail-title">{modal.kind==='folder'?<Folder size={42} fill="#ffd36b" color="#d99a20"/>:<FileIcon file={selected}/>}<strong>{titleOf(selected)}</strong></div><dl className="bvf-meta">{[['Type',modal.kind==='folder'?'Folder':ext(selected.fileName).toUpperCase()],...(modal.kind==='document'?[['Size',size(selected.size)]]:[]),[modal.kind==='folder'?'Created by':'Uploaded by',selected.uploadedByName||selected.createdByName||'—'],['Created / uploaded on',date(selected.uploadedAt||selected.createdAt)],['Updated by',selected.updatedByName||'—'],['Updated on',date(selected.updatedAt)]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><div className="bvf-actions bvf-modal-actions">{modal.kind==='document'&&<button className="bvf-secondary" disabled={busy} onClick={()=>download(selected)}><Download size={16}/> Download</button>}{selected.type!=='department'&&<><button className="bvf-secondary" disabled={!writable||busy} onClick={()=>open('rename',selected,modal.kind)}><Pencil size={16}/> Rename</button><button className="bvf-secondary" disabled={!writable||busy} onClick={()=>open('move',selected,modal.kind)}><Move size={16}/> Move</button><button className="bvf-danger" disabled={!writable||busy} onClick={()=>open('delete',selected,modal.kind)}><Trash2 size={16}/> Delete</button></>}</div></>}
      {['create','rename','move','delete'].includes(modal.mode)&&<form className="bvf-form" onSubmit={submit}>
        {['create','rename'].includes(modal.mode)&&<label>{modal.kind==='folder'?'Folder name':'File name'}<input required autoFocus maxLength={modal.kind==='folder'?120:180} value={draft} disabled={busy} onChange={e=>setDraft(e.target.value)} placeholder="Enter name"/></label>}
        {modal.mode==='rename'&&modal.kind==='document'&&<p className="bvf-hint">Keep the original file extension.</p>}
        {modal.mode==='move'&&<><p className="bvf-hint">Move {titleOf(selected)} to another folder in the same department.</p><label>Destination<select required value={destination} disabled={busy} onChange={e=>setDestination(e.target.value)}><option value="">Choose folder</option>{destinations.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</select></label></>}
        {modal.mode==='delete'&&<p className="bvf-hint">Delete <strong>{titleOf(selected)}</strong>? The item and deletion audit will be retained. {modal.kind==='folder'?'Only empty folders can be deleted.':''}</p>}
        <div className="bvf-modal-actions"><button type="button" className="bvf-secondary" disabled={busy} onClick={close}>Cancel</button><button type="submit" className={modal.mode==='delete'?'bvf-danger':'bvd-primary'} disabled={busy||!writable||(['create','rename'].includes(modal.mode)&&!draft.trim())||(modal.mode==='move'&&!destination)}>{busy?'Saving...':{create:'Create Folder',rename:'Save Name',move:'Move Here',delete:'Confirm Delete'}[modal.mode]}</button></div>
      </form>}
      {modal.mode==='upload'&&<form className="bvf-form" onSubmit={upload}><p className="bvf-hint">Upload one or more files, up to 10 MB per file. Files are uploaded individually to this folder.</p><label className="bvf-upload-zone"><Upload size={28}/> Choose files<input type="file" multiple accept={accept} disabled={busy} onChange={e=>{setUploads(Array.from(e.target.files||[]));setError('');}}/></label>{uploads.length>0&&<div className="bvf-upload-list">{uploads.map((f,i)=><div key={`${f.name}-${i}`}><FileText size={16}/><span>{f.name}</span><small>{size(f.size)}</small><button type="button" className="bvf-icon" aria-label={`Remove ${f.name}`} disabled={busy} onClick={()=>setUploads(old=>old.filter((_,j)=>j!==i))}><X size={15}/></button></div>)}</div>}{progress&&<p role="status" className="bvf-progress"><LoaderCircle className="bvd-spin" size={18}/> {progress}</p>}<div className="bvf-modal-actions"><button type="button" className="bvf-secondary" disabled={busy} onClick={close}>Close</button><button className="bvd-primary" type="submit" disabled={busy||!writable||!uploads.length}><Upload size={17}/> {busy?'Uploading...':`Upload ${uploads.length||''} file(s)`}</button></div></form>}
      {modal.mode==='preview'&&<>{busy?<div className="bvd-empty"><LoaderCircle className="bvd-spin"/> Loading document...</div>:preview&&<><p className="bvf-preview-name">{preview.name}</p>{preview.type.startsWith('image/')?<img className="bvf-preview-image" src={previewUrl||undefined} alt={preview.name}/>:preview.text!==null?<pre className="bvf-preview-text">{preview.text}</pre>:preview.type==='application/pdf'?<><iframe title={preview.name} className="bvf-preview-pdf" src={previewUrl||undefined} sandbox=""/><p className="bvf-hint">If your browser blocks embedded PDF preview, download the file to open it.</p></>:<p>Preview unavailable for this file type.</p>}<div className="bvf-modal-actions"><button className="bvd-primary" onClick={()=>saveBlob(preview.blob,preview.name)}><Download size={17}/> Download</button></div></>}</>}
    </Modal>}
  </div>;
}