import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { ArrowLeft, Trash2, Folder, FileText, RotateCcw, Search, ShieldCheck, AlertTriangle, X, LoaderCircle, HardDrive, Info } from 'lucide-react';
import { auth, db } from '../firebase';
import './RecycleBin.css';

const manage = httpsCallable(getFunctions(auth.app, 'us-central1'), 'branchManageRecycleBin', { timeout: 150000 });
const stamp = value => value?.toDate?.()?.getTime() || 0;
const date = value => stamp(value) ? new Date(stamp(value)).toLocaleString('en-IN') : '—';
function sizeLabel(value) {
  const n = Number(value) || 0;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}
function parentPath(item, folders) {
  const names = [], seen = new Set();
  let current = item.parentId;
  while (current && current !== 'root') {
    if (seen.has(current) || seen.size >= 100) { names.unshift('[Invalid hierarchy]'); break; }
    seen.add(current);
    const parent = folders.get(current);
    if (!parent || parent.departmentId !== item.departmentId) { names.unshift('[Original parent unavailable]'); break; }
    names.unshift(`${parent.folderName || parent.id}${parent.isDeleted ? ' (deleted)' : ''}`);
    current = parent.parentId;
  }
  return names.join(' / ') || '—';
}
const initial = { folders: null, documents: null, departments: null };
export default function RecycleBin() {
  const [data, setData] = useState(initial);
  const [errors, setErrors] = useState({});
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [department, setDepartment] = useState('all');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [action, setAction] = useState('details');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  const dialog = useRef(null);
  const lock = useRef(false);
  useEffect(() => {
    const watch = (key, source) => onSnapshot(source, { includeMetadataChanges: true }, s => {
      if (s.metadata.fromCache || s.metadata.hasPendingWrites) {
        setData(old => ({ ...old, [key]: null })); return;
      }
      setData(old => ({ ...old, [key]: s.docs.map(d => ({ ...d.data(), id:d.id })) }));
      setErrors(old => ({ ...old, [key]: '' }));
    }, err => {
      console.error(err);
      setData(old => ({ ...old, [key]: null }));
      setErrors(old => ({ ...old, [key]: `Unable to read ${key}. Check your connection and administrator access.` }));
    });
    const stops = [watch('folders', collection(db,'branch_folders')), watch('documents', query(collection(db,'branch_documents'), where('isDeleted','==',true))), watch('departments', collection(db,'branch_departments'))];
    return () => stops.forEach(stop => stop());
  }, []);
  const ready = Object.values(data).every(Array.isArray);
  const folderMap = useMemo(() => new Map((data.folders || []).map(f => [f.id,f])), [data.folders]);
  const depMap = useMemo(() => new Map((data.departments || []).map(d => [d.id,d])), [data.departments]);
  const items = useMemo(() => [
    ...(data.folders || []).filter(f => f.isDeleted === true && f.type === 'folder').map(f => ({ ...f, kind:'folder', title:f.folderName || f.id })),
    ...(data.documents || []).filter(d => d.isDeleted === true).map(d => ({ ...d, kind:'document', title:d.fileName || d.id }))
  ].map(i => ({ ...i, path:parentPath(i,folderMap), departmentName:depMap.get(i.departmentId)?.departmentName || i.departmentId || 'Unknown department' }))
    .sort((a,b) => stamp(b.deletedAt) - stamp(a.deletedAt) || a.title.localeCompare(b.title)), [data.folders,data.documents,folderMap,depMap]);
  const filtered = useMemo(() => items.filter(i => (kind === 'all' || kind === i.kind) && (department === 'all' || department === i.departmentId) && [i.title,i.id,i.path,i.departmentId,i.departmentName,i.deletedByName,i.deletedBy,i.createdByName].filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase())), [items,kind,department,search]);
  const departmentIds = [...new Set(items.map(i => i.departmentId).filter(Boolean))].sort();
  const pages = Math.max(1,Math.ceil(filtered.length / 15));
  const currentPage = Math.min(page,pages);
  const rows = filtered.slice((currentPage-1)*15,currentPage*15);
  const stats = [['Deleted items',items.length,Trash2],['Deleted documents',items.filter(i=>i.kind==='document').length,FileText],['Deleted folders',items.filter(i=>i.kind==='folder').length,Folder],['Deleted file size',sizeLabel(items.reduce((n,i)=>n+(i.kind==='document' ? Number(i.size)||0 : 0),0)),HardDrive]];
  const liveSelected = selected && items.find(i => i.id===selected.id && i.kind===selected.kind);
  function open(item, nextAction) {
    setSelected(item); setAction(nextAction); setConfirmation(''); setFailure(''); setMessage('');
  }
  function close() { if (!lock.current) { setSelected(null); setFailure(''); setConfirmation(''); } }
  useEffect(() => {
    if (selected && dialog.current && !dialog.current.open) dialog.current.showModal();
    if (!selected && dialog.current?.open) dialog.current.close();
  }, [selected]);
  async function save(e) {
    e.preventDefault();
    if (lock.current || !ready || !liveSelected || action==='details' || (action==='purge' && confirmation!=='DELETE') || (action==='restore' && liveSelected.purgeState==='pending')) return;
    lock.current = true; setBusy(true); setFailure(''); setMessage('');
    try {
      await manage({ action, kind:selected.kind, itemId:selected.id, ...(action==='purge' ? {confirmation} : {}) });
      setMessage(`${selected.title} ${action==='restore' ? 'restored' : 'permanently deleted from the active repository'} successfully.`);
      setSelected(null);
    } catch (err) { console.error(err); setFailure(err.message || 'Operation failed. Please try again.'); }
    finally { lock.current=false; setBusy(false); }
  }
  return <main className="bvr-page">
    <header className="bvr-top"><Link to="/admin/dashboard"><ArrowLeft size={18}/> Dashboard</Link><span><ShieldCheck size={21}/> BranchVault</span></header>
    <section className="bvr-content">
      <div className="bval-heading"><div><small>REPOSITORY ADMINISTRATION</small><h1>Recycle Bin</h1><p>Recover deleted files and folders or permanently remove them.</p></div><Link className="bvr-link" to="/admin/documents"><FileText size={17}/> Manage Documents</Link></div>
      <div className="bvr-stats">{stats.map(([label,value,Icon])=><article key={label}><Icon size={23}/><strong>{ready?value:'—'}</strong><span>{label}</span></article>)}</div>
      {Object.values(errors).filter(Boolean).map(err=><div key={err} className="bvr-error" role="alert">{err}</div>)}
      {message && <div className="bvr-success" role="status">{message}</div>}
      <section className="bvr-panel">
        <div className="bvr-panel-head"><div><h2>Deleted items</h2><p>Restore to the original location, or permanently delete individual items.</p></div></div>
        <div className="bvr-toolbar">
          <label className="bvr-search"><Search size={18}/><input aria-label="Search deleted items" placeholder="Search name, path or deleted by..." value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>
          <label>Type <select value={kind} onChange={e=>{setKind(e.target.value);setPage(1);}}><option value="all">All items</option><option value="document">Documents</option><option value="folder">Folders</option></select></label>
          <label>Department <select value={department} onChange={e=>{setDepartment(e.target.value);setPage(1);}}><option value="all">All departments</option>{departmentIds.map(id=><option key={id} value={id}>{id}</option>)}</select></label>
        </div>
        {!ready ? <div className="bvr-empty">{Object.values(errors).some(Boolean)?'Recycle bin unavailable.':<><LoaderCircle className="bvr-spin"/> Connecting to Firestore...</>}</div> : !rows.length ? <div className="bvr-empty"><Trash2 size={38}/><strong>{items.length?'No matching deleted items':'Recycle bin is empty'}</strong></div> : <div className="bvr-table-wrap"><table><thead><tr><th>Item</th><th>Original location</th><th>Deleted by</th><th>Deleted on</th><th>Actions</th></tr></thead><tbody>{rows.map(i=><tr key={`${i.kind}:${i.id}`}>
          <td><div className="bvr-item">{i.kind==='folder'?<Folder color="#d99a20" fill="#ffd36b" size={27}/>:<FileText color="#8054c9" size={27}/>}<div><strong>{i.title}</strong><span>{i.kind==='folder'?'Folder':sizeLabel(i.size)}</span>{i.purgeState==='pending'&&<span className="bvr-pending">Purge pending — retry</span>}</div></div></td>
          <td><strong>{i.departmentName}</strong><span className="bvr-sub">{i.path}</span></td><td>{i.deletedByName || i.deletedBy || '—'}</td><td>{date(i.deletedAt)}</td>
          <td><div className="bvr-actions"><button onClick={()=>open(i,'details')} disabled={busy}><Info size={15}/> Details</button><button className="bvr-restore" disabled={busy||i.purgeState==='pending'} onClick={()=>open(i,'restore')}><RotateCcw size={15}/> Restore</button><button className="bvr-danger" disabled={busy} onClick={()=>open(i,'purge')}><Trash2 size={15}/> {i.purgeState==='pending'?'Retry deletion':'Delete permanently'}</button></div></td>
        </tr>)}</tbody></table></div>}
        <div className="bvr-footer"><span>{ready?`${filtered.length} matching items`:'—'}</span><div><button disabled={!ready||currentPage===1} onClick={()=>setPage(currentPage-1)}>Previous</button><span>Page {currentPage} of {pages}</span><button disabled={!ready||currentPage===pages} onClick={()=>setPage(currentPage+1)}>Next</button></div></div>
      </section>
      <div className="bvr-note"><AlertTriangle size={21}/><p>Restore parent folders before restoring their children. Permanent folder deletion is allowed only when no child records remain, including deleted children. Previously granted folder permissions can become effective again when a folder is restored. Permanent deletion cannot be undone in BranchVault.</p></div>
    </section>
    <dialog ref={dialog} className="bvr-dialog" onCancel={e=>{e.preventDefault();close();}} aria-labelledby="bvr-modal-title">
      {selected && <div className="bvr-modal"><div className="bvr-modal-head"><div><small>RECYCLE BIN</small><h2 id="bvr-modal-title">{action==='restore'?'Restore item':action==='purge'?'Permanently delete item':'Deleted item details'}</h2></div><button aria-label="Close" onClick={close} disabled={busy}><X size={21}/></button></div>
        <div className="bvr-selected">{selected.kind==='folder'?<Folder color="#d99a20" fill="#ffd36b" size={33}/>:<FileText color="#8054c9" size={33}/>}<div><strong>{selected.title}</strong><span>{selected.departmentName} / {selected.path}</span></div></div>
        {action==='details'?<><dl>{[['Item ID',selected.id],['Type',selected.kind],['Department',selected.departmentName],['Original parent',selected.path],['Created by',selected.createdByName],['Created on',date(selected.createdAt)],['Deleted by',selected.deletedByName||selected.deletedBy],['Deleted on',date(selected.deletedAt)],['Size',selected.kind==='document'?sizeLabel(selected.size):'—'],['Deletion state',selected.purgeState==='pending'?'Permanent deletion pending':'Recoverable']].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'—'}</dd></div>)}</dl><div className="bvr-modal-actions"><button onClick={close}>Close</button></div></>:<form onSubmit={save}>
          {failure&&<div className="bvr-error" role="alert">{failure}</div>}
          {!liveSelected&&!busy&&<p className="bvr-error">This item is no longer available. Close and refresh the list.</p>}
          {action==='restore'?<p>Restore this item to its original folder. The original parent must be active, and the name must not conflict with another item.</p>:<><div className="bvr-error"><strong>This action cannot be undone in BranchVault.</strong><p>{selected.kind==='document'?'The stored file and its metadata will be removed from the active repository.':'The folder record will be permanently removed. Any child records must be removed first.'} Audit history will be preserved.</p></div><label className="bvr-confirm">Type DELETE to confirm<input value={confirmation} onChange={e=>setConfirmation(e.target.value)} disabled={busy} autoComplete="off" placeholder="DELETE" required/></label></>}
          <div className="bvr-modal-actions"><button type="button" onClick={close} disabled={busy}>Cancel</button><button type="submit" className={action==='purge'?'bvr-purge-button':'bvr-primary'} disabled={busy||!ready||!liveSelected||(action==='purge'&&confirmation!=='DELETE')||(action==='restore'&&liveSelected?.purgeState==='pending')}>{busy?'Processing...':action==='restore'?'Restore item':'Delete permanently'}</button></div>
        </form>}
      </div>}
    </dialog>
  </main>;
}
