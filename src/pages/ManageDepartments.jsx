import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { ArrowLeft, Building2, Folder, Plus, Search, Pencil, Power, X, LoaderCircle, Network, Info } from 'lucide-react';
import { auth, db } from '../firebase';
import './ManageDepartments.css';
import FolderContents from './FolderContents';

const manageDepartment = httpsCallable(getFunctions(auth.app, 'us-central1'), 'branchManageDepartment');
const emptyForm = { code: '', name: '' };
const formatDate = (value) => value?.toDate ? value.toDate().toLocaleString('en-IN') : '—';

export default function ManageDepartments() {
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [form, setForm] = useState(emptyForm);
  const [mode, setMode] = useState(null);
  const [busy, setBusy] = useState(false);
  const [detailsId, setDetailsId] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const detailsDialog = useRef(null);
  const lock = useRef(false);

  useEffect(() => onSnapshot(collection(db, 'branch_departments'), (snapshot) => {
    setDepartments(snapshot.docs.map(d => ({ ...d.data(), id: d.id })).sort((a,b) => String(a.departmentCode).localeCompare(String(b.departmentCode))));
    setReadError('');
    setLoading(false);
  }, (err) => {
    console.error(err);
    setReadError('Unable to load departments. Check administrator permissions.');
    setLoading(false);
  }), []);

  const visible = useMemo(() => departments.filter(d => {
    const term = search.trim().toLowerCase();
    return (filter === 'all' || d.status === filter) && `${d.departmentCode} ${d.departmentName}`.toLowerCase().includes(term);
  }), [departments, search, filter]);
  const activeCount = departments.filter(d => d.status === 'active').length;
  const inactiveCount = departments.filter(d => d.status === 'inactive').length;

  function openForm(department = null) {
    setError(''); setMessage('');
    setDetailsId(null);
    setForm(department ? { code: department.departmentCode, name: department.departmentName } : emptyForm);
    setMode(department ? 'edit' : 'create');
  }

  async function execute(payload, successText) {
    if (lock.current) return false;
    lock.current = true; setBusy(true); setError(''); setMessage('');
    try {
      const result = await manageDepartment(payload);
      setMessage(result.data?.unchanged ? 'No changes were needed.' : successText);
      return true;
    } catch (err) {
      console.error(err);
      setError(err.code === 'functions/not-found' ? 'Department function not found. Deploy branchManageDepartment first.' : err.message || 'Unable to save department.');
      return false;
    } finally { lock.current = false; setBusy(false); }
  }

  async function save(e) {
    e.preventDefault();
    const code = form.code.trim().toUpperCase();
    const name = form.name.trim();
    if (!/^[A-Z][A-Z0-9_-]{1,19}$/.test(code) || !name || name.length > 120) {
      setError('Use a 2–20 character code beginning with a letter, and a valid department name.'); return;
    }
    if (await execute({ action: mode, code, name }, mode === 'create' ? 'Department and root folder created.' : 'Department updated.')) setMode(null);
  }

  async function toggleStatus(d) {
    const status = d.status === 'active' ? 'inactive' : 'active';
    if (!window.confirm(`${status === 'active' ? 'Activate' : 'Deactivate'} ${d.departmentCode}? Existing documents will be retained.`)) return;
    await execute({ action: 'status', code: d.departmentCode, status }, `Department ${status === 'active' ? 'activated' : 'deactivated'}.`);
  }

  const selectedDepartment = departments.find(d => d.id === detailsId);
  const folderId = searchParams.get('folder');

  useEffect(() => {
    const dialog = detailsDialog.current;
    if (!dialog) return;
    if (selectedDepartment && !mode && !readError) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [selectedDepartment, mode, readError]);

  function navigateFolder(id) {
    setError(''); setMessage(''); setDetailsId(null);
    setSearchParams(prev => { const next = new URLSearchParams(prev); next.set('folder', id); return next; });
  }

  function openFolder(department) {
    if (!department.rootFolderId) { setError('The root folder is missing. Check the department record.'); return; }
    navigateFolder(department.rootFolderId);
  }

  function closeFolder() {
    setError(''); setMessage(''); setDetailsId(null);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('folder');
      return next;
    });
  }

  function openDetails(department) {
    setError(''); setMessage('');
    setDetailsId(department.id);
  }

  return <main className="bvd-page">
    <header className="bvd-top"><Link to="/admin/dashboard"><ArrowLeft size={18}/> Dashboard</Link><span><Network size={21}/> BranchVault</span></header>
    <section className="bvd-content">
      {folderId ? <>
        {loading ? <div className="bvd-empty"><LoaderCircle className="bvd-spin"/> Loading folder...</div>
          : readError ? <div className="bvd-alert" role="alert">{readError}</div>
          : !/^[A-Za-z0-9_-]{1,128}$/.test(folderId) ? <div className="bvd-alert" role="alert">Invalid folder ID. <button type="button" onClick={closeFolder}>Return to repository</button></div>
          : <FolderContents key={folderId} folderId={folderId} departments={departments}
              onOpenFolder={navigateFolder} onBack={closeFolder} onDepartmentDetails={openDetails}/>}
        {error && !mode && !detailsId && <div className="bvd-alert" role="alert">{error}</div>}
        {message && !detailsId && <div className="bvd-success" role="status">{message}</div>}
      </> : <>
      <div className="bvd-heading"><div><small>ADMINISTRATION</small><h1>Manage Departments</h1><p>Create departments and organize their root folders.</p></div><button className="bvd-primary" disabled={busy || loading || !!readError} onClick={() => openForm()}><Plus size={19}/> Add Department</button></div>
      <div className="bvd-stats">{[['Total Departments', departments.length], ['Active Departments', activeCount], ['Inactive Departments', inactiveCount]].map(([label, value]) => <article key={label}><Building2 size={22}/><strong>{loading || readError ? '—' : value}</strong><span>{label}</span></article>)}</div>
      {readError && <div className="bvd-alert" role="alert">{readError}</div>}
      {error && !mode && <div className="bvd-alert" role="alert">{error}</div>}
      {message && <div className="bvd-success" role="status">{message}</div>}
      <div className="bvd-toolbar"><label><Search size={19}/><input aria-label="Search departments" placeholder="Search by name or code..." value={search} onChange={e => {setSearch(e.target.value); setDetailsId(null);}}/></label><select aria-label="Filter department status" value={filter} onChange={e => {setFilter(e.target.value); setDetailsId(null);}}><option value="all">All departments</option><option value="active">Active</option><option value="inactive">Inactive</option></select></div>
      {/* Single visual repository: no duplicate department cards. */}
      <section className="bvd-tree" aria-labelledby="bvd-tree-title">
        <div className="bvd-tree-heading">
          <div>
            <h2 id="bvd-tree-title">Central Repository</h2>
            <p>Click a folder to open it, or choose View details to manage the department.</p>
          </div>
          <span className="bvd-tree-count">{loading || readError ? '—' : `${visible.length} of ${departments.length} departments`}</span>
        </div>
        <div className="bvd-tree-scroll">
          <div className="bvd-tree-canvas">
            <div className="bvd-root">
              <Folder size={68} fill="#ffd36b" color="#d99a20" strokeWidth={1.6}/>
              <strong>ROOT REPOSITORY</strong>
              <small>Central Document Repository</small>
            </div>
            {loading ? <div className="bvd-empty"><LoaderCircle className="bvd-spin"/> Loading departments...</div>
              : readError ? <p className="bvd-empty">Repository unavailable.</p>
              : visible.length === 0 ? <div className="bvd-empty"><Folder size={40} color="#d99a20"/><p>{departments.length ? 'No departments match your search.' : 'Add a department to create its root folder.'}</p></div>
              : <>
                <div className="bvd-root-stem" aria-hidden="true"/>
                <div className="bvd-branches">
                  {visible.map(d => {
                    const active = d.status === 'active';
                    return (
                      <div className="bvd-branch" key={d.id}>
                        <div className="bvd-folder-wrap">
                          <button type="button" className="bvd-node" onClick={() => openFolder(d)} aria-label={`Open ${d.departmentCode} folder`}>
                            <Folder size={58} fill={active ? '#ffd36b' : '#e8d9b8'} color={active ? '#d99a20' : '#9b8767'} strokeWidth={1.7}/>
                            <strong>{d.departmentCode}</strong>
                            <span className="bvd-node-name">{d.departmentName}</span>
                            <span className={`bvd-status ${active ? 'bvd-active' : ''}`}>{d.status}</span>
                          </button>
                          <button type="button" className="bvd-details-link" aria-haspopup="dialog" onClick={() => openDetails(d)} aria-label={`View ${d.departmentCode} details`}><Info size={15}/> View details</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>}
          </div>
        </div>
      </section>
      </>}
    </section>
    <dialog ref={detailsDialog} className="bvd-details-dialog" aria-labelledby="bvd-details-title" onCancel={e => { e.preventDefault(); setDetailsId(null); }}>
      {selectedDepartment && <>
        <div className="bvd-modal-head"><div><small>DEPARTMENT INFORMATION</small><h2 id="bvd-details-title">{selectedDepartment.departmentCode}</h2></div><button type="button" aria-label="Close department details" onClick={() => setDetailsId(null)}><X size={22}/></button></div>
        <span className={`bvd-status ${selectedDepartment.status === 'active' ? 'bvd-active' : ''}`}>{selectedDepartment.status}</span>
        {error && <div className="bvd-alert" role="alert">{error}</div>}
        {message && <div className="bvd-success" role="status">{message}</div>}
        <dl className="bvd-details-list">
          <dt>Department code</dt><dd>{selectedDepartment.departmentCode}</dd>
          <dt>Department name</dt><dd>{selectedDepartment.departmentName}</dd>
          <dt>Created by</dt><dd>{selectedDepartment.createdByName || '—'}</dd>
          <dt>Created on</dt><dd>{formatDate(selectedDepartment.createdAt)}</dd>
          <dt>Updated by</dt><dd>{selectedDepartment.updatedByName || '—'}</dd>
          <dt>Updated on</dt><dd>{formatDate(selectedDepartment.updatedAt)}</dd>
        </dl>
        <div className="bvd-actions">
          <button type="button" disabled={busy || !!readError} onClick={() => openForm(selectedDepartment)}><Pencil size={16}/> Edit</button>
          <button type="button" className={selectedDepartment.status === 'active' ? 'bvd-deactivate' : 'bvd-activate'} disabled={busy || !!readError} onClick={() => toggleStatus(selectedDepartment)}><Power size={16}/> {selectedDepartment.status === 'active' ? 'Deactivate' : 'Activate'}</button>
        </div>
      </>}
    </dialog>
    {mode && <div className="bvd-modal-backdrop"><section className="bvd-modal" role="dialog" aria-modal="true" aria-labelledby="bvd-modal-title"><div className="bvd-modal-head"><h2 id="bvd-modal-title">{mode === 'create' ? 'Add Department' : 'Edit Department'}</h2><button type="button" aria-label="Close" disabled={busy} onClick={() => {setMode(null); setError('');}}><X size={22}/></button></div><form onSubmit={save}>
      {error && <div className="bvd-alert" role="alert">{error}</div>}
      <label>Department Code<input autoFocus required maxLength={20} disabled={busy || mode === 'edit'} value={form.code} placeholder="e.g. BCA" onChange={e => setForm(f => ({...f, code:e.target.value.toUpperCase()}))}/></label>
      <label>Department Name<input required maxLength={120} disabled={busy} value={form.name} placeholder="e.g. Computer Applications" onChange={e => setForm(f => ({...f,name:e.target.value}))}/></label>
      <p className="bvd-hint">{mode === 'create' ? 'A root folder and an audit record will be created automatically.' : 'The root folder name will be updated; its ID stays the same.'}</p>
      <div className="bvd-modal-actions"><button type="button" disabled={busy} onClick={() => {setMode(null);setError('');}}>Cancel</button><button className="bvd-primary" disabled={busy} type="submit">{busy ? 'Saving...' : 'Save Department'}</button></div>
    </form></section></div>}
  </main>;
}