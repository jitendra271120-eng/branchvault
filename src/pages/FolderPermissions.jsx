import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { ArrowLeft, ShieldCheck, Users, Folder, Search, Plus, Pencil, X, LoaderCircle, Lock, CheckCircle2, Network } from 'lucide-react';
import { auth, db } from '../firebase';
import './FolderPermissions.css';

const saveGrant = httpsCallable(getFunctions(auth.app,'us-central1'),'branchManagePermission');
const rights = [['view','View folders and file details'],['download','Download / preview documents'],['upload','Upload documents'],['createFolder','Create subfolders'],['edit','Rename items'],['move','Move items'],['delete','Delete items']];
const presets = {Viewer:['view','download'],Contributor:['view','download','upload','createFolder'],Editor:['view','download','upload','createFolder','edit','move'],'Full Access':rights.map(([k])=>k)};
const makeRights = keys => Object.fromEntries(rights.map(([k])=>[k,keys.includes(k)]));
const initial = {userId:'',departmentId:'',folderId:'',permissions:makeRights(presets.Viewer),includeSubfolders:true};
const date = v => v?.toDate ? v.toDate().toLocaleString('en-IN') : '—';
const presetOf = p => Object.keys(presets).find(k=>rights.every(([r])=>Boolean(p?.[r])===presets[k].includes(r))) || 'Custom';
function folderPath(f, map, department) {
  const seen=new Set(), names=[]; let item=f;
  while(item && item.isDeleted===false && item.departmentId===department.id && !seen.has(item.id)){
    seen.add(item.id); names.unshift(item.id===department.rootFolderId?department.departmentCode||department.id:item.folderName);
    if(item.id===department.rootFolderId) return item.type==='department' && item.parentId==='root' ? names.join(' / ') : null;
    if(item.type!=='folder') return null;
    item=map.get(item.parentId);
  }
  return null;
}
export default function FolderPermissions(){
  const [data,setData]=useState({users:null,departments:null,folders:null,grants:null});
  const [errors,setErrors]=useState({});
  const [search,setSearch]=useState(''); const [filter,setFilter]=useState('active');
  const [form,setForm]=useState(initial); const [mode,setMode]=useState(null);
  const [busy,setBusy]=useState(false); const [error,setError]=useState(''); const [message,setMessage]=useState('');
  const dialog=useRef(null), lock=useRef(false);
  useEffect(()=>{
    const collections={users:'branch_users',departments:'branch_departments',folders:'branch_folders',grants:'branch_folder_permissions'};
    const stops=Object.entries(collections).map(([key,path])=>onSnapshot(collection(db,path),{includeMetadataChanges:true},snap=>{
      if(snap.metadata.fromCache) return;
      setData(old=>({...old,[key]:snap.docs.map(d=>({...d.data(),id:d.id}))}));
      setErrors(old=>({...old,[key]:''}));
    },e=>{setData(old=>({...old,[key]:[]}));setErrors(old=>({...old,[key]:e.message||'Read failed'}));}));
    return ()=>stops.forEach(stop=>stop());
  },[]);
  useEffect(()=>{const d=dialog.current;if(!d)return;if(mode&&!d.open)d.showModal();else if(!mode&&d.open)d.close();},[mode]);
  const loading=Object.values(data).some(v=>v===null);
  const failed=Object.values(errors).some(Boolean);
  const users=data.users||[], departments=data.departments||[], folders=data.folders||[], grants=data.grants||[];
  const userMap=useMemo(()=>new Map(users.map(u=>[u.id,u])),[users]);
  const depMap=useMemo(()=>new Map(departments.map(d=>[d.id,d])),[departments]);
  const folderMap=useMemo(()=>new Map(folders.map(f=>[f.id,f])),[folders]);
  const eligible=users.filter(u=>u.role==='user'&&u.status==='approved'&&u.departmentId&&u.assignedFolderId).sort((a,b)=>String(a.fullName).localeCompare(String(b.fullName)));
  const selectedUser=userMap.get(form.userId);
  const availableDepartments=departments.filter(d=>d.status==='active'&&d.id!==selectedUser?.departmentId).sort((a,b)=>a.id.localeCompare(b.id));
  const dep=depMap.get(form.departmentId);
  const choices=dep?folders.filter(f=>f.departmentId===dep.id).map(f=>({...f,path:folderPath(f,folderMap,dep)})).filter(f=>f.path).sort((a,b)=>a.path.localeCompare(b.path)):[];
  const validTarget=eligible.some(u=>u.id===form.userId)&&availableDepartments.some(d=>d.id===form.departmentId)&&choices.some(f=>f.id===form.folderId);
  const stateOf=g=>{
    if(g.status!=='active')return 'Revoked';
    const u=userMap.get(g.userId),d=depMap.get(g.departmentId),f=folderMap.get(g.folderId);
    if(!u||u.status!=='approved'||u.role!=='user'||!u.departmentId||!u.assignedFolderId||!d||d.status!=='active'||!f||!folderPath(f,folderMap,d))return 'Unavailable';
    return 'Active';
  };
  const rows=grants.filter(g=>{
    const term=search.trim().toLowerCase();const u=userMap.get(g.userId);
    const d=depMap.get(g.departmentId),f=folderMap.get(g.folderId);
    const path=d&&f?folderPath(f,folderMap,d):null;
    return (filter==='all'||g.status===filter)&&[u?.fullName,u?.email,u?.employeeId,g.departmentId,path||g.folderPath,presetOf(g.permissions)].filter(Boolean).join(' ').toLowerCase().includes(term);
  }).sort((a,b)=>(b.updatedAt?.toMillis?.()||0)-(a.updatedAt?.toMillis?.()||0));
  function open(g=null){
    setError('');setMessage('');
    setForm(g?{userId:g.userId,departmentId:g.departmentId,folderId:g.folderId,permissions:makeRights(rights.filter(([k])=>g.permissions?.[k]===true).map(([k])=>k)),includeSubfolders:g.includeSubfolders===true}: {...initial,permissions:makeRights(presets.Viewer)});
    setMode(g?'edit':'create');
  }
  function close(){if(!lock.current){setMode(null);setError('');}}
  async function execute(payload,text){
    if(lock.current)return;lock.current=true;setBusy(true);setError('');setMessage('');
    try{await saveGrant(payload);setMessage(text);setMode(null);}
    catch(e){setError(e?.message||'Unable to save permissions.');}
    finally{lock.current=false;setBusy(false);}
  }
  async function submit(e){e.preventDefault();if(!validTarget||!form.permissions.view||failed)return;
    const exists=grants.some(g=>g.userId===form.userId&&g.folderId===form.folderId&&g.status==='active');
    if(mode==='create'&&exists&&!window.confirm('This user already has a grant for this folder. Replace that grant?'))return;
    await execute({action:'grant',...form},'Folder permission saved.');
  }
  async function revoke(g){if(window.confirm('Revoke this specific grant? Primary access and other overlapping grants are unchanged.'))await execute({action:'revoke',userId:g.userId,folderId:g.folderId},'Folder permission revoked.');}
  return <main className="bvp-page">
    <header className="bvp-top"><Link to="/admin/dashboard"><ArrowLeft size={18}/> Dashboard</Link><span><Network size={21}/> BranchVault</span></header>
    <section className="bvp-content">
      <div className="bvp-heading"><div><small>ACCESS CONTROL</small><h1>Folder Permissions</h1><p>Share specific folders or entire departments with approved users.</p></div><button className="bvp-primary" disabled={loading||failed||busy} onClick={()=>open()}><Plus size={18}/> Grant Permission</button></div>
      <div className="bvp-stats">{[[ShieldCheck,'Active grants',grants.filter(g=>stateOf(g)==='Active').length],[Users,'Users with active grants',new Set(grants.filter(g=>stateOf(g)==='Active').map(g=>g.userId)).size],[Folder,'Shared folders',new Set(grants.filter(g=>stateOf(g)==='Active').map(g=>g.folderId)).size],[Lock,'Revoked grants',grants.filter(g=>g.status==='revoked').length]].map(([Icon,label,value])=><article key={label}><Icon size={22}/><strong>{loading||failed?'—':value}</strong><span>{label}</span></article>)}</div>
      <div className="bvp-note"><ShieldCheck size={20}/><p>Primary department access remains unchanged. Additional grants are additive; revoking a grant does not remove access from another active grant. Suspended accounts and inactive departments cannot use shared access.</p></div>
      {failed&&<div className="bvp-error" role="alert">Unable to load permission data. Check the updated Firestore rules and your administrator account. {Object.entries(errors).filter(([,v])=>v).map(([k])=>k).join(', ')}</div>}
      {error&&!mode&&<div className="bvp-error" role="alert">{error}</div>}{message&&<div className="bvp-success" role="status"><CheckCircle2 size={18}/> {message}</div>}
      <section className="bvp-panel"><div className="bvp-panel-head"><div><h2>Shared Folder Access</h2><p>Review, update and revoke additional access.</p></div><span>{loading||failed?'—':rows.length} records</span></div>
        <div className="bvp-toolbar"><label><Search size={18}/><input aria-label="Search grants" placeholder="Search user, department or folder..." value={search} onChange={e=>setSearch(e.target.value)}/></label><select aria-label="Filter grants" value={filter} onChange={e=>setFilter(e.target.value)}><option value="active">Active grants (including unavailable)</option><option value="revoked">Revoked grants</option><option value="all">All grants</option></select></div>
        {loading?<div className="bvp-empty"><LoaderCircle className="bvp-spin"/> Loading permissions from server...</div>:failed?<div className="bvp-empty">Permission directory unavailable.</div>:!rows.length?<div className="bvp-empty"><ShieldCheck size={42}/><strong>No permissions found</strong><p>Grant access to another department or a specific subfolder.</p></div>:<div className="bvp-scroll"><table><thead><tr><th>User</th><th>Shared folder</th><th>Permission level</th><th>Granted by</th><th>Status</th><th>Actions</th></tr></thead><tbody>{rows.map(g=>{const u=userMap.get(g.userId),d=depMap.get(g.departmentId),f=folderMap.get(g.folderId);const status=stateOf(g);return <tr key={g.id}><td><strong>{u?.fullName||g.userId}</strong><small>{u?.email||'—'}</small><small>Primary: {u?.departmentId||'—'}</small></td><td><span className="bvp-folder"><Folder size={21} fill="#ffd36b" color="#d99a20"/>{(d&&f&&folderPath(f,folderMap,d))||g.folderPath||g.folderName||g.folderId}</span><small>{g.includeSubfolders?'Includes nested folders':'Selected folder only'}</small></td><td><strong>{presetOf(g.permissions)}</strong><small>{rights.filter(([k])=>g.permissions?.[k]).map(([k])=>k).join(', ')}</small></td><td><strong>{g.grantedByName||'—'}</strong><small>{date(g.grantedAt)}</small></td><td><span className={'bvp-status '+(status==='Active'?'bvp-active':'')}>{status}</span></td><td><div className="bvp-actions"><button disabled={busy||failed} onClick={()=>open(g)}><Pencil size={15}/> {g.status==='revoked'?'Regrant':'Edit'}</button>{g.status==='active'&&<button className="bvp-danger" disabled={busy||failed} onClick={()=>revoke(g)}><Lock size={15}/> Revoke</button>}</div></td></tr>;})}</tbody></table></div>}
      </section>
    </section>
    <dialog ref={dialog} className="bvp-dialog" aria-labelledby="bvp-title" onCancel={e=>{e.preventDefault();close();}}>
      {mode&&<><div className="bvp-dialog-head"><div><small>SHARED ACCESS</small><h2 id="bvp-title">{mode==='edit'?'Update Folder Permission':'Grant Folder Permission'}</h2></div><button type="button" aria-label="Close" disabled={busy} onClick={close}><X size={21}/></button></div>
      {error&&<div className="bvp-error" role="alert">{error}</div>}
      <form onSubmit={submit}>
        <label className="bvp-field">User<select required disabled={busy||mode==='edit'} value={form.userId} onChange={e=>setForm(old=>({...old,userId:e.target.value,departmentId:'',folderId:''}))}><option value="">Select approved user</option>{mode==='edit'&&!eligible.some(u=>u.id===form.userId)&&<option value={form.userId}>{selectedUser?.fullName||form.userId} (unavailable)</option>}{eligible.map(u=><option key={u.id} value={u.id}>{u.fullName||u.email} — {u.departmentId} ({u.email})</option>)}</select></label>
        <label className="bvp-field">Additional department<select required disabled={busy||mode==='edit'||!form.userId} value={form.departmentId} onChange={e=>setForm(old=>({...old,departmentId:e.target.value,folderId:''}))}><option value="">Select department</option>{mode==='edit'&&!availableDepartments.some(d=>d.id===form.departmentId)&&<option value={form.departmentId}>{form.departmentId} (unavailable)</option>}{availableDepartments.map(d=><option key={d.id} value={d.id}>{d.departmentCode||d.id} — {d.departmentName}</option>)}</select></label>
        <label className="bvp-field">Folder / subfolder<select required disabled={busy||mode==='edit'||!form.departmentId} value={form.folderId} onChange={e=>setForm(old=>({...old,folderId:e.target.value}))}><option value="">Select folder</option>{mode==='edit'&&!choices.some(f=>f.id===form.folderId)&&<option value={form.folderId}>{form.folderId} (unavailable)</option>}{choices.map(f=><option key={f.id} value={f.id}>{f.path}{f.type==='department'?' (entire department root)':''}</option>)}</select></label>
        <label className="bvp-field">Permission level<select disabled={busy} value={presetOf(form.permissions)} onChange={e=>{if(presets[e.target.value])setForm(old=>({...old,permissions:makeRights(presets[e.target.value])}));}}>{Object.keys(presets).map(k=><option key={k}>{k}</option>)}<option value="Custom">Custom (choose below)</option></select></label>
        <fieldset disabled={busy} className="bvp-rights"><legend>Allowed actions</legend>{rights.map(([k,label])=><label key={k}><input type="checkbox" checked={!!form.permissions[k]} disabled={k==='view'||busy} onChange={e=>setForm(old=>({...old,permissions:{...old.permissions,[k]:e.target.checked}}))}/>{label}</label>)}</fieldset>
        <label className="bvp-inherit"><input type="checkbox" disabled={busy} checked={form.includeSubfolders} onChange={e=>setForm(old=>({...old,includeSubfolders:e.target.checked}))}/> Apply to all nested subfolders (including future folders)</label>
        <p className="bvp-hint">View alone exposes file names and details, not file bytes. Preview needs download access. Without inheritance, newly created subfolders need their own grant. Folder moves require inherited move access at both ends; documents also need destination upload access.</p>
        {mode==='edit'&&!validTarget&&<p className="bvp-error">The user or folder is no longer eligible. Close this dialog to revoke the grant instead.</p>}
        <div className="bvp-footer"><button type="button" disabled={busy} onClick={close}>Cancel</button><button className="bvp-primary" disabled={busy||loading||failed||!validTarget} type="submit">{busy?<><LoaderCircle className="bvp-spin" size={17}/> Saving...</>:<><ShieldCheck size={17}/> Save Permission</>}</button></div>
      </form></>}
    </dialog>
  </main>;
}
