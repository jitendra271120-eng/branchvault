import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { ArrowLeft, Users, ShieldCheck, Clock3, Folder, Search, CheckCircle2, AlertCircle, X, LoaderCircle, Trash2, Info } from 'lucide-react';
import { auth, db } from '../firebase';
import './ManageUsers.css';

const manageUser = httpsCallable(getFunctions(auth.app, 'us-central1'), 'branchManageUser');
const labels = { approve: 'Approve & assign', assign: 'Assign department', reactivate: 'Reactivate & assign', reject: 'Reject registration', suspend: 'Suspend account', unassign: 'Remove assignment', delete: 'Delete user' };
const needsDepartment = action => ['approve', 'assign', 'reactivate'].includes(action);
const date = v => v?.toDate ? v.toDate().toLocaleString('en-IN') : '—';
const empty = [];
export default function ManageUsers({ pendingOnly = false }) {
  const [users, setUsers] = useState(empty);
  const [departments, setDepartments] = useState(empty);
  const [usersReady, setUsersReady] = useState(false);
  const [depsReady, setDepsReady] = useState(false);
  const [usersError, setUsersError] = useState('');
  const [depsError, setDepsError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState(null);
  const [action, setAction] = useState('details');
  const [departmentCode, setDepartmentCode] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const lock = useRef(false);
  const dialog = useRef(null);

  useEffect(() => {
    const unsubUsers = onSnapshot(collection(db, 'branch_users'), { includeMetadataChanges: true }, s => {
      if (s.metadata.fromCache) { setUsersReady(false); return; }
      setUsers(s.docs.map(d => ({ ...d.data(), id: d.id })).filter(u => u.role === 'user' && u.status !== 'deleted').sort((a,b) => String(a.fullName || '').localeCompare(String(b.fullName || ''))));
      setUsersReady(true); setUsersError('');
    }, e => { console.error(e); setUsers([]); setUsersReady(false); setUsersError('Cannot read branch_users. Check administrator permissions.'); });
    const unsubDeps = onSnapshot(collection(db, 'branch_departments'), { includeMetadataChanges: true }, s => {
      if (s.metadata.fromCache) { setDepsReady(false); return; }
      setDepartments(s.docs.map(d => ({ ...d.data(), id:d.id })).sort((a,b) => a.id.localeCompare(b.id)));
      setDepsReady(true); setDepsError('');
    }, e => { console.error(e); setDepartments([]); setDepsReady(false); setDepsError('Cannot read branch_departments. Department assignment is unavailable.'); });
    return () => { unsubUsers(); unsubDeps(); };
  }, []);

  const activeDeps = departments.filter(d => d.status === 'active' && d.rootFolderId && d.id === d.departmentCode);
  const dep = activeDeps.find(d => d.id === departmentCode);
  const user = users.find(u => u.id === selected);
  const rows = useMemo(() => users.filter(u => {
    const matches = [u.fullName, u.email, u.employeeId, u.mobile, u.requestedDepartment, u.departmentId, u.designation].filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase());
    return matches && (pendingOnly ? u.status === 'pending' : filter === 'all' || u.status === filter);
  }), [users, search, filter, pendingOnly]);
  const counts = [ ['Registered users', users.length], ['Pending approvals', users.filter(u => u.status === 'pending').length], ['Approved', users.filter(u => u.status === 'approved').length], ['Suspended', users.filter(u => u.status === 'suspended').length] ];
  function open(u, nextAction) {
    setSelected(u.id); setAction(nextAction); setError(''); setMessage(''); setDeleteConfirmation('');
    const preferred = u.departmentId || u.requestedDepartment;
    setDepartmentCode(activeDeps.some(d => d.id === preferred) ? preferred : '');
  }
  function close() { if (!lock.current) { setSelected(null); setError(''); } }
  useEffect(() => {
    if (selected && !dialog.current.open) dialog.current.showModal();
    if (!selected && dialog.current.open) dialog.current.close();
  }, [selected]);
  async function save(e) {
    e.preventDefault();
    if (lock.current || !user || !usersReady || action === 'details' || !actions(user).includes(action) || (action === 'delete' && deleteConfirmation !== 'DELETE') || (needsDepartment(action) && (!depsReady || !dep))) return;
    lock.current = true; setBusy(true); setError(''); setMessage('');
    try {
      const result = await manageUser({ action, targetUid: user.id, ...(needsDepartment(action) ? { departmentCode: dep.id } : {}), ...(action === 'delete' ? { confirmation: deleteConfirmation } : {}) });
      setMessage(result.data?.unchanged ? 'No changes were needed.' : `${labels[action]} completed for ${user.fullName || 'the user'}.`);
      setSelected(null);
    } catch (err) {
      console.error(err); setError(err.message || 'Unable to update account.');
    } finally { lock.current = false; setBusy(false); }
  }
  const assignedName = u => departments.find(d => d.id === u.departmentId)?.departmentName || u.departmentName || u.departmentId || 'Not assigned';
  const actions = u => {
    if (u.role !== 'user' || u.id === auth.currentUser?.uid || u.status === 'deleted') return [];
    const existing = { pending: ['approve','reject'], approved: ['assign','suspend', ...(u.assignedFolderId || u.departmentId ? ['unassign'] : [])], rejected: ['approve'], suspended: ['reactivate'] }[u.status];
    return existing ? [...existing, 'delete'] : [];
  };
  const explanations = { reject: 'This registration will be rejected and its folder assignment cleared.', suspend: 'This account will lose BranchVault access. Existing files and audit history are retained.', unassign: 'The account remains approved, but repository access is removed until another folder is assigned.', delete: 'This removes the user from the BranchVault directory and blocks all BranchVault repository access, including shared folders. Uploaded files and audit records are retained. The Firebase sign-in account is not deleted. This page cannot undo the deletion.' };
  return <main className="bvu-page">
    <header className="bvu-top"><Link to="/admin/dashboard"><ArrowLeft size={18}/> Dashboard</Link><span><Users size={21}/> BranchVault</span></header>
    <section className="bvu-content">
      <div className="bvu-heading"><div><small>ADMINISTRATION</small><h1>{pendingOnly ? 'Pending Approvals' : 'Manage Users'}</h1><p>{pendingOnly ? 'Review registrations and approve users with their department assignment.' : 'Manage departmental users, account status and repository access.'}</p></div>
        <Link className="bvu-secondary-link" to={pendingOnly ? '/admin/users' : '/admin/approvals'}>{pendingOnly ? <Users size={17}/> : <Clock3 size={17}/>} {pendingOnly ? 'All Users' : 'Pending Approvals'}</Link></div>
      <div className="bvu-stats">{counts.map(([label,n], i) => {const Icon = [Users,Clock3,ShieldCheck,AlertCircle][i]; return <article key={label}><Icon size={22}/><strong>{usersReady ? n : '—'}</strong><span>{label}</span></article>;})}</div>
      {usersError && <div className="bvu-alert" role="alert">{usersError}</div>}
      {depsError && <div className="bvu-alert" role="alert">{depsError}</div>}
      {message && <div className="bvu-success" role="status"><CheckCircle2 size={18}/>{message}</div>}
      <section className="bvu-panel">
        <div className="bvu-panel-heading"><div><h2>{pendingOnly ? 'Registration requests' : 'User directory'}</h2><p>Administrator accounts are excluded from this directory.</p></div></div>
        <div className="bvu-toolbar"><label className="bvu-search"><Search size={18}/><input aria-label="Search users" placeholder="Search name, email, employee ID..." value={search} onChange={e=>setSearch(e.target.value)}/></label>
        {!pendingOnly && <label className="bvu-select-wrap">Status <select value={filter} onChange={e=>setFilter(e.target.value)} aria-label="Filter status">{['all','pending','approved','rejected','suspended'].map(s=><option key={s} value={s}>{s === 'all' ? 'All statuses' : s[0].toUpperCase()+s.slice(1)}</option>)}</select></label>}</div>
        {!usersReady ? <div className="bvu-empty">{usersError ? 'User directory unavailable.' : <><LoaderCircle className="bvu-spin"/> Connecting to Firestore...</>}</div> : !rows.length ? <div className="bvu-empty"><Users size={36}/><strong>{pendingOnly ? 'No pending registration requests found' : 'No matching users'}</strong></div> : <div className="bvu-table-wrap"><table className="bvu-table"><thead><tr><th>User</th><th>Employee / designation</th><th>Requested department</th><th>Assigned department</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        {rows.map(u=><tr key={u.id}><td><div className="bvu-user-cell"><div className="bvu-avatar">{String(u.fullName || 'U').slice(0,1).toUpperCase()}</div><div><strong>{u.fullName || 'Unnamed user'}</strong><span>{u.email || '—'}</span><span>{u.mobile || '—'}</span></div></div></td><td><strong>{u.employeeId || '—'}</strong><span className="bvu-subtext">{u.designation || '—'}</span></td><td>{u.requestedDepartment || '—'}</td><td><span className="bvu-folder-label"><Folder size={17} color="#d99a20" fill="#ffd36b"/>{assignedName(u)}</span><span className="bvu-subtext">{u.assignedFolderId || 'No folder assigned'}</span></td><td><span className={`bvu-badge bvu-${u.status}`}>{u.status}</span></td><td><div className="bvu-row-actions bvu-wrap"><button className="bvu-assign-btn" onClick={()=>open(u,'details')}><Info size={15}/> Details</button>{actions(u).map(a=><button key={a} disabled={busy || (needsDepartment(a) && !depsReady)} className={['reject','suspend','unassign','delete'].includes(a) ? 'bvu-unassign-btn' : 'bvu-assign-btn'} onClick={()=>open(u,a)}>{a === 'delete' && <Trash2 size={15}/>} {labels[a]}</button>)}</div></td></tr>)}
        </tbody></table></div>}
        <div className="bvu-table-footer">{usersReady ? `${rows.length} matching user accounts` : '—'}</div>
      </section>
      <div className="bvu-note"><ShieldCheck size={20}/><p>Approval checks the user's actual Firebase email verification. Every account change is validated on the server and recorded in the activity log.</p></div>
    </section>
    <dialog ref={dialog} className="bvu-native-dialog" aria-labelledby="bvu-modal-title" onCancel={e=>{e.preventDefault();close();}}>
      {selected && <div className="bvu-modal"><div className="bvu-modal-head"><div><small>USER ADMINISTRATION</small><h2 id="bvu-modal-title">{labels[action] || 'User details'}</h2></div><button type="button" disabled={busy} onClick={close} aria-label="Close"><X size={21}/></button></div>
      {!user ? <p>User record unavailable.</p> : <><div className="bvu-selected-user"><div className="bvu-avatar">{String(user.fullName || 'U').slice(0,1).toUpperCase()}</div><div><strong>{user.fullName || 'Unnamed user'}</strong><span>{user.email || '—'}</span><span>Employee ID: {user.employeeId || '—'}</span></div></div>
      {action === 'details' ? <><dl className="bvu-detail-list">{[['Designation',user.designation],['Mobile',user.mobile],['Status',user.status],['Requested department',user.requestedDepartment],['Assigned department',assignedName(user)],['Folder ID',user.assignedFolderId],['Registered',date(user.createdAt)],['Approved by',user.approvedByName],['Approved on',date(user.approvedAt)],['Assigned by',user.assignedByName],['Assigned on',date(user.assignedAt)],['Last updated by',user.updatedByName],['Last updated',date(user.updatedAt)]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}</dl><div className="bvu-modal-actions"><button onClick={close}>Close</button></div></> : <form onSubmit={save}>
      {error && <div className="bvu-alert" role="alert">{error}</div>}
      {needsDepartment(action) ? <><label className="bvu-form-label" htmlFor="department-select">Department</label><select id="department-select" value={departmentCode} disabled={busy || !depsReady} onChange={e=>setDepartmentCode(e.target.value)} required><option value="">Select an active department</option>{activeDeps.map(d=><option key={d.id} value={d.id}>{d.departmentCode} — {d.departmentName}</option>)}</select>{dep ? <div className="bvu-folder-preview"><Folder size={29} color="#d99a20" fill="#ffd36b"/><div><strong>{dep.departmentName}</strong><small>Root folder: {dep.rootFolderId}</small></div></div> : <p className="bvu-hint">{depsReady && !activeDeps.length ? 'Create an active department first.' : 'The department root folder will be assigned automatically.'}</p>}<p className="bvu-hint">The user must have verified their email before approval or assignment.</p></> : <p className="bvu-hint">{explanations[action]}</p>}
      {action === 'delete' && <><label className="bvu-form-label" htmlFor="delete-confirmation">Type DELETE to confirm</label><input id="delete-confirmation" className="bvu-delete-confirmation" value={deleteConfirmation} onChange={e=>setDeleteConfirmation(e.target.value)} autoComplete="off" disabled={busy} required pattern="DELETE" style={{width:'100%',padding:'12px',border:'1px solid #ded4e9',borderRadius:'8px',background:'#fff',color:'#291747'}}/></>}
      <div className="bvu-modal-actions"><button type="button" onClick={close} disabled={busy}>Cancel</button><button className={action === 'delete' ? 'bvu-unassign-btn' : 'bvu-primary'} style={action === 'delete' ? {background:'#a82e42',color:'#fff',borderColor:'#a82e42'} : undefined} type="submit" disabled={busy || !usersReady || !actions(user).includes(action) || (action === 'delete' && deleteConfirmation !== 'DELETE') || (needsDepartment(action) && (!depsReady || !dep))}>{busy ? 'Saving...' : labels[action]}</button></div></form>}</>}
      </div>}
    </dialog>
  </main>;
}