import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { ArrowLeft, Network, History, Users, Files, Trash2, Search, Download, FilterX, Eye, X, ChevronLeft, ChevronRight, LoaderCircle, ShieldCheck, Folder } from 'lucide-react';
import { db } from '../firebase';
import { actionLabel, category, dateKey, displayDate, actorName, targetName, filterLogs, buildCsv } from './activityLogModel.mjs';
import './ActivityLogs.css';

const BATCH = 500;
const INITIAL = {search:'',category:'all',action:'all',department:'all',role:'all',from:'',to:''};
const CATEGORIES = ['Departments','Folders','Documents','Users','Permissions','Other'];
const icons = { Departments:Folder, Folders:Folder, Documents:Files, Users, Permissions:ShieldCheck, Other:History };
const unique = values => [...new Set(values.filter(v=>typeof v==='string' && v))].sort();
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'browser local time';
function downloadCsv(logs) {
  const url = URL.createObjectURL(new Blob([buildCsv(logs)],{type:'text/csv;charset=utf-8;'}));
  const a = document.createElement('a');
  a.href=url; a.download=`BranchVault_ActivityLogs_${dateKey(new Date())}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function LogDetails({log,close}) {
  const ref=useRef(null);
  useEffect(()=>{const el=ref.current;el.showModal();return()=>{if(el.open)el.close();};},[]);
  const pairs=[['Log ID',log.id],['Action',log.action],['Time',displayDate(log.timestamp)],['Performed by',actorName(log)],['Actor UID',log.performedBy],['Actor email',log.performedByEmail],['Role',log.performedByRole],['Department',log.departmentId || log.departmentCode],['Department name',log.departmentName],['Target user',log.targetUserName],['Target UID',log.targetUid],['Target email',log.targetUserEmail],['Folder name',log.folderName],['Folder ID',log.folderId],['Folder path',log.folderPath],['Filename',log.fileName],['Document ID',log.documentId]];
  return <dialog ref={ref} className="bval-dialog" aria-labelledby="bval-title" onCancel={e=>{e.preventDefault();close();}}>
    <div className="bval-dialog-head"><div><small>AUDIT RECORD</small><h2 id="bval-title">{actionLabel(log.action)}</h2></div><button onClick={close} aria-label="Close details"><X size={20}/></button></div>
    <dl>{pairs.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}</dl>
    <div className="bval-changes">{[['Before',log.before],['After',log.after]].map(([label,value])=><section key={label}><h3>{label}</h3><pre>{value==null?'No snapshot recorded':JSON.stringify(value,null,2)}</pre></section>)}</div>
    <div className="bval-dialog-foot"><button onClick={close}>Close</button></div>
  </dialog>;
}
export default function ActivityLogs(){
  const [logs,setLogs]=useState([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [capacity,setCapacity]=useState(BATCH);
  const [more,setMore]=useState(false);
  const [retry,setRetry]=useState(0);
  const [filters,setFilters]=useState(INITIAL);
  const [page,setPage]=useState(1);
  const [pageSize,setPageSize]=useState(15);
  const [selected,setSelected]=useState(null);
  useEffect(()=>{
    setLoading(true);setError('');setSelected(null);
    const q=query(collection(db,'branch_activity_logs'),orderBy('timestamp','desc'),limit(capacity+1));
    return onSnapshot(q,{includeMetadataChanges:true},snapshot=>{
      if(snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites){setLogs([]);setMore(false);setLoading(true);setSelected(null);return;}
      setLogs(snapshot.docs.slice(0,capacity).map(d=>({...d.data(),id:d.id})));
      setMore(snapshot.size>capacity);setLoading(false);setError('');
    },err=>{console.error('BranchVault activity logs',err);setLogs([]);setMore(false);setSelected(null);setLoading(false);setError(err.code==='permission-denied'?'Administrator access is required to read activity logs.':'Unable to load activity logs. Please retry.');});
  },[capacity,retry]);
  const actions=useMemo(()=>unique(logs.map(l=>l.action)),[logs]);
  const departments=useMemo(()=>unique(logs.map(l=>l.departmentId)),[logs]);
  const invalidRange=!!(filters.from && filters.to && filters.from>filters.to);
  const matching=useMemo(()=>invalidRange?[]:filterLogs(logs,filters),[logs,filters,invalidRange]);
  const pages=Math.max(1,Math.ceil(matching.length/pageSize));
  const current=Math.min(page,pages);
  const rows=matching.slice((current-1)*pageSize,current*pageSize);
  const selectedLog=logs.find(l=>l.id===selected);
  function change(key,value){setFilters(old=>({...old,[key]:value,...(key==='category'?{action:'all'}:{})}));setPage(1);}
  const today=dateKey(new Date());
  const stats=[['Loaded activities',logs.length,History],['Today (loaded)',logs.filter(l=>dateKey(l.timestamp)===today).length,Files],['Unique actors (loaded)',new Set(logs.map(l=>l.performedBy).filter(Boolean)).size,Users],['Deletions (loaded)',logs.filter(l=>String(l.action||'').endsWith('_DELETED')).length,Trash2]];
  const ready=!loading&&!error;
  return <main className="bval-page">
    <header className="bval-top"><Link to="/admin/dashboard"><ArrowLeft size={18}/> Dashboard</Link><span><Network size={22}/> BranchVault</span></header>
    <div className="bval-content">
      <div className="bval-heading"><div><small>REPOSITORY SECURITY</small><h1>Activity Logs</h1><p>Monitor recorded changes across departments, documents, folders and accounts.</p></div><button className="bval-primary" disabled={!ready||!matching.length} onClick={()=>downloadCsv(matching)}><Download size={17}/> Export filtered CSV</button></div>
      <section className="bval-stats">{stats.map(([label,count,Icon])=><article key={label}><Icon size={23}/><strong>{ready?count.toLocaleString('en-IN'):'—'}</strong><span>{label}</span></article>)}</section>
      <section className="bval-panel">
        <div className="bval-panel-head"><div><h2>Repository audit history</h2><p>Read-only server-generated records · Times shown in {timeZone}</p></div><span className="bval-live"><ShieldCheck size={16}/> Admin only</span></div>
        <div className="bval-filters">
          <label className="bval-search"><span>Search</span><div><Search size={17}/><input value={filters.search} onChange={e=>change('search',e.target.value)} placeholder="Actor, file, folder, action or ID"/></div></label>
          <label>Category<select value={filters.category} onChange={e=>change('category',e.target.value)}><option value="all">All categories</option>{CATEGORIES.map(c=><option key={c}>{c}</option>)}</select></label>
          <label>Action<select value={filters.action} onChange={e=>change('action',e.target.value)}><option value="all">All actions</option>{actions.filter(a=>filters.category==='all'||category({action:a})===filters.category).map(a=><option value={a} key={a}>{actionLabel(a)}</option>)}</select></label>
          <label>Department<select value={filters.department} onChange={e=>change('department',e.target.value)}><option value="all">All departments</option><option value="none">No department recorded</option>{departments.map(d=><option key={d}>{d}</option>)}</select></label>
          <label>Actor role<select value={filters.role} onChange={e=>change('role',e.target.value)}><option value="all">All roles</option>{unique(logs.map(l=>l.performedByRole)).map(r=><option key={r}>{r}</option>)}</select></label>
          <label>From date<input type="date" value={filters.from} onChange={e=>change('from',e.target.value)}/></label>
          <label>To date<input type="date" value={filters.to} onChange={e=>change('to',e.target.value)}/></label>
          <button className="bval-reset" onClick={()=>{setFilters(INITIAL);setPage(1);}}><FilterX size={15}/> Clear filters</button>
        </div>
        <div className="bval-scope" role="status">{ready?`${logs.length.toLocaleString('en-IN')} latest records loaded. Filters and export apply to loaded records only.${more?' Load older records to extend the search.':''}`:'Audit history is not currently available.'}</div>
        {invalidRange&&<p className="bval-error" role="alert">From date must be on or before To date.</p>}
        {error?<div className="bval-empty"><p role="alert">{error}</p><button onClick={()=>setRetry(n=>n+1)}>Retry</button></div>:loading?<div className="bval-empty"><LoaderCircle className="bval-spin" size={27}/><span>Loading verified server records...</span></div>:!rows.length?<div className="bval-empty"><History size={34}/><strong>{logs.length?'No activities match your filters.':'No audit activities recorded yet.'}</strong></div>:<div className="bval-table-wrap"><table><thead><tr><th>Date & time</th><th>Activity</th><th>Performed by</th><th>Department</th><th>Target / location</th><th>Details</th></tr></thead><tbody>{rows.map(l=>{const Icon=icons[category(l)];return <tr key={l.id}><td>{displayDate(l.timestamp)}</td><td><span className={'bval-action '+(/DELETED|REVOKED|REJECTED|SUSPENDED/.test(l.action||'')?'bval-destructive':'')}><Icon size={16}/>{actionLabel(l.action)}</span><small>{category(l)}</small></td><td><strong>{actorName(l)}</strong><small>{l.performedByEmail||l.performedBy||'—'}</small><small>{l.performedByRole||'Role not recorded'}</small></td><td>{l.departmentId||l.departmentCode||'—'}</td><td><strong>{targetName(l)}</strong>{l.targetUserName&&l.folderName&&<small>{l.folderName}</small>}<small>{l.folderPath||l.targetUserEmail||l.folderId||'—'}</small></td><td><button onClick={()=>setSelected(l.id)} aria-label={`View ${actionLabel(l.action)} details`}><Eye size={16}/> View</button></td></tr>;})}</tbody></table></div>}
        {ready&&<div className="bval-pagination"><span>{matching.length?`${(current-1)*pageSize+1}–${Math.min(current*pageSize,matching.length)} of ${matching.length} matches`:'0 matches'}</span><label>Rows <select value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1);}}>{[15,30,50].map(n=><option key={n}>{n}</option>)}</select></label><button disabled={current<=1} onClick={()=>setPage(current-1)} aria-label="Previous page"><ChevronLeft size={17}/></button><span>Page {current} / {pages}</span><button disabled={current>=pages} onClick={()=>setPage(current+1)} aria-label="Next page"><ChevronRight size={17}/></button></div>}
        {ready&&more&&<div className="bval-load"><button onClick={()=>setCapacity(n=>n+BATCH)}>Load {BATCH} older records</button><small>Loading additional history increases Firestore reads.</small></div>}
      </section>
      <aside className="bval-note"><ShieldCheck size={22}/><p>Audit records cannot be edited or deleted from this page. Only activities logged by the existing backend are shown. Sign-in, registration, previews and downloads are not guaranteed to have audit records.</p></aside>
    </div>
    {ready&&selectedLog&&<LogDetails log={selectedLog} close={()=>setSelected(null)}/>}
  </main>;
}
