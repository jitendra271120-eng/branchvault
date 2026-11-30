import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { ArrowLeft, Network, Files, FileText, FileSpreadsheet, Image, Folder, Search, Download, Eye, Info, Pencil, Move, Trash2, X, LoaderCircle, HardDrive, Building2, ChevronLeft, ChevronRight, Upload } from 'lucide-react';
import { auth, db } from '../firebase';
import { buildTree } from './visualTreeModel.mjs';
import './ManageDocuments.css';

const functions = getFunctions(auth.app, 'us-central1');
const manageDocument = httpsCallable(functions, 'branchManageDocument', { timeout: 150000 });
const downloadDocument = httpsCallable(functions, 'branchDownloadDocument', { timeout: 150000 });
const extension = name => String(name || '').split('.').pop().toLowerCase();
const date = value => value?.toDate ? value.toDate().toLocaleString('en-IN') : '—';
const millis = value => value?.toMillis?.() || 0;
const bytes = n => !Number.isFinite(n) ? '—' : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`;
const previewable = f => ['pdf','txt','csv','png','jpg','jpeg','webp','gif'].includes(extension(f.fileName));
const errorText = e => e?.message || 'Operation failed. Please try again.';
const folderLink = id => `/admin/departments?folder=${encodeURIComponent(id)}`;
const types = { pdf:'PDF', doc:'Word', docx:'Word', odt:'Word', xls:'Spreadsheet', xlsx:'Spreadsheet', csv:'Spreadsheet', ods:'Spreadsheet', ppt:'Presentation', pptx:'Presentation', odp:'Presentation', png:'Image', jpg:'Image', jpeg:'Image', gif:'Image', webp:'Image', txt:'Text', zip:'Archive' };
const category = f => types[extension(f.fileName)] || 'Other';
function FileIcon({file}) {
  const type = category(file);
  const Icon = type === 'Spreadsheet' ? FileSpreadsheet : type === 'Image' ? Image : FileText;
  return <Icon size={30} strokeWidth={1.7} color={type === 'PDF' ? '#bc404b' : type === 'Spreadsheet' ? '#25865a' : '#526db3'}/>;
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function Modal({title, busy, close, children}) {
  const ref = useRef(null);
  useEffect(() => { const el = ref.current; el.showModal(); return () => { if(el.open) el.close(); }; }, []);
  return <dialog ref={ref} className="bvmd-dialog" aria-label={title} onCancel={e=>{e.preventDefault(); if(!busy) close();}}>
    <div className="bvmd-modal-head"><h2>{title}</h2><button type="button" onClick={close} disabled={busy} aria-label="Close"><X size={21}/></button></div>{children}
  </dialog>;
}
export default function ManageDocuments() {
  const [sources, setSources] = useState({ departments:[], folders:[], documents:[] });
  const [ready, setReady] = useState({});
  const [errors, setErrors] = useState({});
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('all');
  const [type, setType] = useState('all');
  const [order, setOrder] = useState('newest');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [modal, setModal] = useState(null);
  const [draft, setDraft] = useState('');
  const [destination, setDestination] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const lock = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const refs = {departments:collection(db,'branch_departments'), folders:query(collection(db,'branch_folders'),where('isDeleted','==',false)), documents:query(collection(db,'branch_documents'),where('isDeleted','==',false))};
    const subscriptions = Object.entries(refs).map(([key,ref])=>onSnapshot(ref,{includeMetadataChanges:true}, snap=>{
      if(snap.metadata.fromCache || snap.metadata.hasPendingWrites) { setReady(old=>({...old,[key]:false})); return; }
      setSources(old=>({...old,[key]:snap.docs.map(d=>({...d.data(),id:d.id}))}));
      setReady(old=>({...old,[key]:true})); setErrors(old=>({...old,[key]:''}));
    }, e=>{
      console.error(e); setReady(old=>({...old,[key]:false})); setSources(old=>({...old,[key]:[]}));
      setErrors(old=>({...old,[key]:`Cannot load ${key}: ${errorText(e)}`}));
    }));
    return ()=>{mounted.current=false; subscriptions.forEach(stop=>stop());};
  },[]);
  useEffect(()=>{
    if(!preview || preview.text !== null) {setPreviewUrl(''); return;}
    const url=URL.createObjectURL(preview.blob); setPreviewUrl(url);
    return ()=>URL.revokeObjectURL(url);
  },[preview]);
  const loaded = ['departments','folders','documents'].every(k=>ready[k]);
  const tree = useMemo(()=>buildTree(sources.departments,sources.folders),[sources.departments,sources.folders]);
  const documents = useMemo(()=>sources.documents.flatMap(f=>{
    const parent=tree.nodes.get(f.parentId);
    return f.isDeleted===false && parent && parent.departmentId===f.departmentId ? [{...f,parent,department:parent.department,path:parent.path.join(' / ')}] : [];
  }),[sources.documents,tree]);
  const filtered = useMemo(()=>{
    const term=search.trim().toLowerCase();
    const list=documents.filter(f=>(department==='all'||department===f.departmentId)&&(type==='all'||type===category(f))&&[f.fileName,f.path,f.department.departmentCode,f.department.departmentName,f.uploadedByName,f.createdByName,f.updatedByName].filter(Boolean).join(' ').toLowerCase().includes(term));
    return list.sort((a,b)=>order==='name'?String(a.fileName).localeCompare(String(b.fileName),undefined,{numeric:true}):order==='size'?(Number(b.size)||0)-(Number(a.size)||0):order==='oldest'?millis(a.uploadedAt||a.createdAt)-millis(b.uploadedAt||b.createdAt):millis(b.uploadedAt||b.createdAt)-millis(a.uploadedAt||a.createdAt));
  },[documents,search,department,type,order]);
  const pageCount=Math.max(1,Math.ceil(filtered.length/pageSize)), currentPage=Math.min(page,pageCount);
  const shown=filtered.slice((currentPage-1)*pageSize,currentPage*pageSize);
  const selected=documents.find(f=>f.id===modal?.id);
  const writable=loaded && selected?.department.status==='active';
  const destinations=selected ? [...tree.nodes.values()].filter(f=>f.departmentId===selected.departmentId && f.id!==selected.parentId && f.department.status==='active').sort((a,b)=>a.path.join('/').localeCompare(b.path.join('/'))) : [];
  const totalSize=documents.reduce((sum,f)=>sum+(Number.isFinite(f.size)&&f.size>=0?f.size:0),0);
  function resetFilters(){setSearch('');setDepartment('all');setType('all');setOrder('newest');setPage(1);}
  function close(){if(lock.current)return;setModal(null);setPreview(null);setError('');}
  function open(mode,file){if(lock.current||!loaded)return;setError('');setMessage('');setPreview(null);setDraft(file.fileName||'');setDestination('');setModal({mode,id:file.id});}
  async function run(task){
    if(lock.current || !loaded)return;
    lock.current=true;setBusy(true);setError('');setMessage('');
    try{await task();}catch(e){console.error(e);if(mounted.current)setError(errorText(e));}
    finally{lock.current=false;if(mounted.current)setBusy(false);}
  }
  function download(file,show=false){
    if(lock.current||!loaded)return;
    if(show)open('preview',file);
    return run(async()=>{
      const {data}=await downloadDocument({documentId:file.id});
      if(!mounted.current)return;
      const binary=atob(data.base64), arr=new Uint8Array(binary.length);
      for(let i=0;i<binary.length;i++)arr[i]=binary.charCodeAt(i);
      const mime=data.contentType||'application/octet-stream';
      const blob=new Blob([arr],{type:mime});
      if(show){const text=['text/plain','text/csv'].includes(mime)?await blob.slice(0,200000).text():null;if(mounted.current)setPreview({blob,name:data.fileName,mime,text});}
      else{saveBlob(blob,data.fileName);setMessage('Download started.');}
    });
  }
  function save(e){
    e.preventDefault();
    if(!writable||!selected||!['rename','move','delete'].includes(modal.mode))return;
    const action=modal.mode;
    if(action==='rename'&&(!draft.trim()||extension(draft.trim())!==extension(selected.fileName))){setError('Enter a name with the original file extension.');return;}
    if(action==='move'&&!destinations.some(d=>d.id===destination)){setError('Choose a valid destination folder.');return;}
    return run(async()=>{
      const {data}=await manageDocument({action,documentId:selected.id,...(action==='rename'?{fileName:draft.trim()}:action==='move'?{destinationId:destination}:{})});
      if(mounted.current){setModal(null);setMessage(data?.unchanged?'No changes were needed.':action==='delete'?'Document deleted from the live repository. Stored file retained.':action==='rename'?'Document renamed.':'Document moved.');}
    });
  }
  return <main className="bvmd-page">
    <header className="bvmd-top"><Link to="/admin/dashboard"><ArrowLeft size={18}/> Dashboard</Link><span><Network size={22}/> BranchVault</span></header>
    <section className="bvmd-content">
      <div className="bvmd-heading"><div><small>REPOSITORY ADMINISTRATION</small><h1>Manage Documents</h1><p>Search and manage documents across all department folders.</p></div><Link className="bvmd-primary" to="/admin/departments"><Upload size={18}/> Open folders to upload</Link></div>
      <div className="bvmd-stats">{[[Files,'Total documents',documents.length],[HardDrive,'Live document size',bytes(totalSize)],[Building2,'Departments with documents',new Set(documents.map(f=>f.departmentId)).size],[Folder,'Folders with documents',new Set(documents.map(f=>f.parentId)).size]].map(([Icon,label,value])=><article key={label}><Icon size={23}/><strong>{loaded?value:'—'}</strong><span>{label}</span></article>)}</div>
      {Object.values(errors).filter(Boolean).map((s,i)=><p key={i} className="bvmd-error" role="alert">{s}</p>)}
      {loaded&&sources.documents.length!==documents.length&&<p className="bvmd-warning">{sources.documents.length-documents.length} live document record(s) have invalid or missing parent folders and are excluded from this directory.</p>}
      {error&&!modal&&<p className="bvmd-error" role="alert">{error}</p>}{message&&<p className="bvmd-success" role="status">{message}</p>}
      <section className="bvmd-panel"><div className="bvmd-panel-head"><div><h2>Central Document Directory</h2><p>Open any document’s parent folder for more repository actions.</p></div><button type="button" onClick={resetFilters}>Clear filters</button></div>
        <div className="bvmd-toolbar"><label className="bvmd-search"><Search size={19}/><input aria-label="Search documents" placeholder="Search filename, folder or uploader..." value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>
          <select aria-label="Filter department" value={department} onChange={e=>{setDepartment(e.target.value);setPage(1);}}><option value="all">All departments</option>{sources.departments.map(d=><option key={d.id} value={d.id}>{d.departmentCode||d.id}{d.status==='inactive'?' (inactive)':''}</option>)}</select>
          <select aria-label="Filter file type" value={type} onChange={e=>{setType(e.target.value);setPage(1);}}><option value="all">All file types</option>{[...new Set([...Object.values(types),'Other'])].map(t=><option key={t}>{t}</option>)}</select>
          <select aria-label="Sort documents" value={order} onChange={e=>{setOrder(e.target.value);setPage(1);}}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name A–Z</option><option value="size">Largest first</option></select>
        </div>
        {!loaded?<div className="bvmd-empty">{Object.values(errors).some(Boolean)?'Directory unavailable. Check administrator permissions.':<><LoaderCircle className="bvmd-spin"/> Connecting to Firebase...</>}</div>:!shown.length?<div className="bvmd-empty"><Files size={40}/><strong>No matching documents</strong><span>Upload documents inside a department folder or change your filters.</span></div>:<div className="bvmd-table-wrap"><table><thead><tr><th>Document</th><th>Department / folder</th><th>Uploaded by</th><th>Size</th><th>Actions</th></tr></thead><tbody>{shown.map(f=><tr key={f.id}><td><div className="bvmd-file"><FileIcon file={f}/><div><button type="button" className="bvmd-name" disabled={busy} onClick={()=>previewable(f)?download(f,true):open('details',f)}>{f.fileName||'Unnamed document'}</button><small>{category(f)} · {extension(f.fileName).toUpperCase()}</small></div></div></td><td><strong>{f.department.departmentCode||f.departmentId}</strong><Link className="bvmd-path" to={folderLink(f.parentId)}><Folder size={15}/>{f.path}</Link>{f.department.status!=='active'&&<small>Inactive · read-only</small>}</td><td>{f.uploadedByName||f.createdByName||'—'}<small>{date(f.uploadedAt||f.createdAt)}</small></td><td>{bytes(f.size)}</td><td><div className="bvmd-actions">{previewable(f)&&<button type="button" title="Preview" disabled={busy} onClick={()=>download(f,true)} aria-label={`Preview ${f.fileName}`}><Eye size={16}/></button>}<button type="button" title="Download" disabled={busy} onClick={()=>download(f)} aria-label={`Download ${f.fileName}`}><Download size={16}/></button><button type="button" disabled={busy} onClick={()=>open('details',f)}><Info size={16}/> Details</button>{f.department.status==='active'&&<><button type="button" title="Rename" disabled={busy} aria-label={`Rename ${f.fileName}`} onClick={()=>open('rename',f)}><Pencil size={16}/></button><button type="button" title="Move" disabled={busy} aria-label={`Move ${f.fileName}`} onClick={()=>open('move',f)}><Move size={16}/></button><button type="button" className="bvmd-danger" title="Delete" disabled={busy} aria-label={`Delete ${f.fileName}`} onClick={()=>open('delete',f)}><Trash2 size={16}/></button></>}</div></td></tr>)}</tbody></table></div>}
        {loaded&&<div className="bvmd-pagination"><span>{filtered.length?(currentPage-1)*pageSize+1:0}–{Math.min(currentPage*pageSize,filtered.length)} of {filtered.length} documents</span><label>Rows <select value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1);}}>{[15,30,50].map(n=><option key={n}>{n}</option>)}</select></label><button type="button" disabled={currentPage<=1} aria-label="Previous page" onClick={()=>setPage(currentPage-1)}><ChevronLeft size={17}/></button><span>{currentPage} / {pageCount}</span><button type="button" disabled={currentPage>=pageCount} aria-label="Next page" onClick={()=>setPage(currentPage+1)}><ChevronRight size={17}/></button></div>}
      </section>
    </section>
    {modal&&<Modal title={{details:'Document details',preview:'Document preview',rename:'Rename document',move:'Move document',delete:'Delete document'}[modal.mode]} busy={busy} close={close}>
      {error&&<p className="bvmd-error" role="alert">{error}</p>}
      {!loaded||!selected?<p>Document is no longer available or the connection has been lost.</p>:<>
        <div className="bvmd-selected"><FileIcon file={selected}/><div><strong>{selected.fileName}</strong><small>{selected.path}</small></div></div>
        {modal.mode==='details'?<><dl className="bvmd-details">{[['Department',selected.department.departmentName],['Folder path',selected.path],['Document ID',selected.id],['File size',bytes(selected.size)],['Uploaded by',selected.uploadedByName||selected.createdByName],['Uploaded on',date(selected.uploadedAt||selected.createdAt)],['Updated by',selected.updatedByName],['Updated on',date(selected.updatedAt)]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'—'}</dd></div>)}</dl><div className="bvmd-modal-actions"><Link to={folderLink(selected.parentId)}>Open parent folder</Link><button type="button" onClick={()=>download(selected)} disabled={busy}><Download size={17}/> Download</button></div></>:modal.mode==='preview'?<>{busy?<p className="bvmd-empty"><LoaderCircle className="bvmd-spin"/> Loading document...</p>:preview?<>{preview.text!==null?<><pre className="bvmd-text">{preview.text}</pre><small>Text preview limited to the first 200 KB.</small></>:preview.mime.startsWith('image/')?<img className="bvmd-image" src={previewUrl||undefined} alt={preview.name}/>:preview.mime==='application/pdf'?<><iframe className="bvmd-pdf" sandbox="" title={preview.name} src={previewUrl||undefined}/><small>If embedded PDF preview is blocked, download the file.</small></>:<p>Preview unavailable.</p>}<div className="bvmd-modal-actions"><button type="button" onClick={()=>download(selected)} disabled={busy}><Download size={17}/> Download</button></div></>:<p>Preview not available. Close and try again.</p>}</>:<form onSubmit={save}>
          {modal.mode==='rename'?<label>New filename<input value={draft} onChange={e=>setDraft(e.target.value)} required maxLength={180} disabled={busy}/><small>Keep the original file extension.</small></label>:modal.mode==='move'?<label>Destination folder<select value={destination} onChange={e=>setDestination(e.target.value)} required disabled={busy}><option value="">Select a folder</option>{destinations.map(f=><option key={f.id} value={f.id}>{f.path.join(' / ')}</option>)}</select><small>Moves are restricted to the same department.</small></label>:<p className="bvmd-warning">Delete this document? It will disappear from the live repository. The stored file and audit history will be retained for future recovery.</p>}
          {!writable&&<p className="bvmd-warning">Changes are disabled for inactive departments or unavailable records.</p>}
          <div className="bvmd-modal-actions"><button type="button" onClick={close} disabled={busy}>Cancel</button><button type="submit" className={modal.mode==='delete'?'bvmd-danger bvmd-solid':'bvmd-primary'} disabled={busy||!writable||(modal.mode==='move'&&!destination)||(modal.mode==='rename'&&!draft.trim())}>{busy?'Saving...':modal.mode==='delete'?'Delete document':modal.mode==='move'?'Move document':'Save name'}</button></div>
        </form>}
      </>}
    </Modal>}
  </main>;
}
