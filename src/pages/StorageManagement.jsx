import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import { ArrowLeft, Network, HardDrive, Files, Trash2, Folder, Building2, AlertCircle, Search, Download, RefreshCw, LoaderCircle } from 'lucide-react';
import { db } from '../firebase';
import './StorageManagement.css';

const types = {pdf:'PDF',doc:'Word',docx:'Word',odt:'Word',xls:'Spreadsheet',xlsx:'Spreadsheet',ods:'Spreadsheet',csv:'Spreadsheet',ppt:'Presentation',pptx:'Presentation',odp:'Presentation',png:'Image',jpg:'Image',jpeg:'Image',webp:'Image',gif:'Image',txt:'Text',zip:'Archive'};
const fileType = d => types[String(d.fileName || '').split('.').pop().toLowerCase()] || 'Other';
const validSize = d => Number.isSafeInteger(d.size) && d.size >= 0;
const sizeOf = d => validSize(d) ? d.size : 0;
const fmt = n => { if (!Number.isFinite(n) || n < 0) return '—'; const units=['B','KiB','MiB','GiB','TiB']; let i=0; while(n>=1024 && i<units.length-1){n/=1024;i++;} return `${n.toLocaleString('en-IN',{maximumFractionDigits:i?2:0})} ${units[i]}`; };
const count = n => n.toLocaleString('en-IN');
const stateOf = d => d.isDeleted === true ? 'deleted' : d.isDeleted === false ? 'active' : 'unknown';
const statusName = d => d.purgePending || d.purgeState === 'pending' ? 'Purge pending' : ({deleted:'Deleted',active:'Active',unknown:'Unknown'}[stateOf(d)]);
const date = d => d?.toDate?.()?.toLocaleString('en-IN') || '—';
const missing = '__unassigned__';
const depKey = d => typeof d.departmentId==='string' && d.departmentId ? d.departmentId : missing;
const colors = ['#8054c9','#3b82a0','#d99a20','#25865a','#bd5270','#6878ba','#9b714b','#85909c','#ae7ed7'];
function totals(rows) {
  return rows.reduce((a,d)=>{const key=stateOf(d), n=sizeOf(d);a.total+=n;a[key]+=n;a[`${key}Count`]++;a.count++;if(!validSize(d))a.invalid++;return a;},{total:0,active:0,deleted:0,unknown:0,count:0,activeCount:0,deletedCount:0,unknownCount:0,invalid:0});
}
function grouped(rows, key) {
  const groups = new Map();
  for (const d of rows) { const k=key(d); if(!groups.has(k))groups.set(k,[]); groups.get(k).push(d); }
  return [...groups].map(([id,docs])=>({id,...totals(docs)})).sort((a,b)=>b.total-a.total || a.id.localeCompare(b.id));
}
function csvCell(value) {let s=String(value??'');if(/^[\s\u0000-\u001f\ufeff]*[=+\-@]/u.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
function exportCsv(rows, depName) {
  const data=[['Department ID','Department','Active files','Active bytes','Deleted files','Deleted bytes','Unknown status files','Unknown status bytes','Total files','Total recorded bytes','Invalid size records'],...rows.map(r=>[r.id===missing?'':r.id,depName(r.id),r.activeCount,r.active,r.deletedCount,r.deleted,r.unknownCount,r.unknown,r.count,r.total,r.invalid])];
  const blob=new Blob(['\ufeff'+data.map(r=>r.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob), a=document.createElement('a'); a.href=url;a.download='BranchVault-storage-summary.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function UsageBar({row,max}) {return <div className="bvsm-track" role="img" aria-label={`Active ${fmt(row.active)}, deleted ${fmt(row.deleted)}, unknown ${fmt(row.unknown)}`}>
  {['active','deleted','unknown'].map(k=><span key={k} className={`bvsm-segment-${k}`} style={{width:`${max?row[k]/max*100:0}%`}}/>)}
</div>;}
export default function StorageManagement(){
  const [sources,setSources]=useState({documents:[],departments:[]});
  const [ready,setReady]=useState({});
  const [errors,setErrors]=useState({});
  const [reload,setReload]=useState(0);
  const [department,setDepartment]=useState('all');
  const [status,setStatus]=useState('all');
  const [search,setSearch]=useState('');
  const [limit,setLimit]=useState(10);
  const [lastSync,setLastSync]=useState(null);
  useEffect(()=>{
    setReady({});setErrors({});
    let mounted=true;
    const stops=Object.keys(sources).map(key=>onSnapshot(collection(db,`branch_${key}`),{includeMetadataChanges:true},snap=>{
      if(!mounted)return;
      if(snap.metadata.fromCache || snap.metadata.hasPendingWrites){setReady(prev=>({...prev,[key]:false}));return;}
      setSources(prev=>({...prev,[key]:snap.docs.map(d=>({...d.data(),id:d.id}))}));
      setReady(prev=>({...prev,[key]:true}));setErrors(prev=>({...prev,[key]:''}));setLastSync(new Date());
    },err=>{if(!mounted)return;console.error('Storage summary',key,err);setReady(prev=>({...prev,[key]:false}));setErrors(prev=>({...prev,[key]:`Unable to read ${key}. Check your administrator access and connection.`}));}));
    return ()=>{mounted=false;stops.forEach(stop=>stop());};
  },[reload]); // Both repository collections have fixed names.
  const connected=!!(ready.documents && ready.departments);
  const deps=useMemo(()=>new Map(sources.departments.map(d=>[d.id,d])),[sources.departments]);
  const depName=id=>id===missing?'Unassigned department':deps.get(id)?.departmentName || deps.get(id)?.departmentCode || id;
  const all=useMemo(()=>totals(sources.documents),[sources.documents]);
  const byDept=useMemo(()=>{
    const rows=grouped(sources.documents,depKey), ids=new Set(rows.map(r=>r.id));
    for(const d of sources.departments)if(!ids.has(d.id))rows.push({id:d.id,...totals([])});
    return rows.sort((a,b)=>b.total-a.total||a.id.localeCompare(b.id));
  },[sources.documents,sources.departments]);
  const selectedDocs=useMemo(()=>sources.documents.filter(d=>(department==='all'||depKey(d)===department)&&(status==='all'||stateOf(d)===status)),[sources.documents,department,status]);
  const selectedTotals=useMemo(()=>totals(selectedDocs),[selectedDocs]);
  const byType=useMemo(()=>grouped(selectedDocs,fileType),[selectedDocs]);
  const largest=useMemo(()=>selectedDocs.filter(d=>validSize(d)&&[d.fileName,d.uploadedByName,d.departmentId,d.id].filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase())).sort((a,b)=>b.size-a.size||String(a.fileName).localeCompare(String(b.fileName))).slice(0,limit),[selectedDocs,search,limit]);
  const cards=[['Total recorded storage',fmt(all.total),`${count(all.count)} document records`,HardDrive],['Active files',fmt(all.active),`${count(all.activeCount)} documents`,Files],['Recycle Bin files',fmt(all.deleted),`${count(all.deletedCount)} deleted documents`,Trash2],['Departments with files',count(byDept.filter(r=>r.id!==missing&&deps.has(r.id)&&r.count>0).length),`${count(deps.size)} registered departments`,Building2]];
  return <main className="bvsm-page">
    <header className="bvsm-top"><Link to="/admin/dashboard"><ArrowLeft size={18}/> Dashboard</Link><span><Network size={22}/> BranchVault</span></header>
    <section className="bvsm-content">
      <div className="bvsm-heading"><div><small>REPOSITORY ADMINISTRATION</small><h1>Storage Management</h1><p>Monitor recorded document sizes and identify storage cleanup opportunities.</p></div><div className="bvsm-actions"><button onClick={()=>setReload(n=>n+1)}><RefreshCw size={16}/> Refresh</button><button className="bvsm-primary" disabled={!connected} onClick={()=>exportCsv(byDept,depName)}><Download size={16}/> Export CSV</button></div></div>
      <div className="bvsm-info"><AlertCircle size={20}/><div><strong>Recorded usage, not a Firebase billing meter</strong><p>Calculated from branch_documents metadata, including deleted files retained in the Recycle Bin. Actual bucket usage may differ due to missing objects, orphan uploads, Storage versions, retention or other apps. Sizes use binary units (1 MiB = 1,048,576 bytes).</p></div></div>
      {!connected ? <div className="bvsm-panel bvsm-empty">{Object.values(errors).filter(Boolean).length ? <><AlertCircle size={24}/>{Object.values(errors).filter(Boolean).join(' ')}</> : <><LoaderCircle className="bvsm-spin" size={24}/> Connecting to Firebase…</>}</div> : <>
      <div className="bvsm-sync"><span className="bvsm-dot"/> Live Firestore metadata <span>Last synced: {lastSync?.toLocaleString('en-IN')}</span></div>
      <div className="bvsm-stats">{cards.map(([name,value,sub,Icon])=><article key={name}><Icon size={23}/><span>{name}</span><strong>{value}</strong><small>{sub}</small></article>)}</div>
      {(all.invalid>0||all.unknownCount>0||byDept.some(r=>r.count&&!deps.has(r.id)))&&<div className="bvsm-warning"><AlertCircle size={18}/><span>Data quality: {all.invalid} records have missing or invalid sizes (excluded from byte totals); {all.unknownCount} have unknown deletion status; {byDept.filter(r=>r.count&&!deps.has(r.id)).reduce((n,r)=>n+r.count,0)} reference missing departments. Totals include known sizes for all records.</span></div>}
      <div className="bvsm-panels">
        <section className="bvsm-panel"><div className="bvsm-panel-head"><h2>Storage breakdown</h2><p>All repository document records</p></div><div className="bvsm-breakdown"><strong>{fmt(all.total)}</strong><UsageBar row={all} max={all.total}/><div className="bvsm-legend">{['active','deleted','unknown'].map(k=><div key={k}><span className={`bvsm-swatch bvsm-segment-${k}`}/><span>{k[0].toUpperCase()+k.slice(1)}</span><b>{fmt(all[k])}</b><small>{all.total?(all[k]/all.total*100).toFixed(1):'0.0'}%</small></div>)}</div><Link className="bvsm-link" to="/admin/recycle-bin"><Trash2 size={16}/> Review deleted files in Recycle Bin</Link></div></section>
        <section className="bvsm-panel"><div className="bvsm-panel-head"><h2>Department usage</h2><p>Ranked by recorded bytes, including deleted documents</p></div><div className="bvsm-departments">{byDept.length?byDept.map(r=><div className="bvsm-department" key={r.id}><div><span><Folder size={17} fill="#ffd36b" color="#d99a20"/> {depName(r.id)} <small>{r.id===missing?'':r.id}</small></span><b>{fmt(r.total)}</b></div><UsageBar row={r} max={byDept[0].total}/><small>{count(r.count)} files · Active {fmt(r.active)} · Deleted {fmt(r.deleted)}{r.unknownCount?` · Unknown ${fmt(r.unknown)}`:''}</small></div>):<p className="bvsm-muted">No departments or files found.</p>}</div></section>
      </div>
      <section className="bvsm-panel bvsm-detail"><div className="bvsm-panel-head"><h2>Storage analysis</h2><p>Filters below apply to file-type distribution and largest documents only.</p></div><div className="bvsm-filters"><label>Department<select value={department} onChange={e=>setDepartment(e.target.value)}><option value="all">All departments</option>{byDept.map(r=><option key={r.id} value={r.id}>{depName(r.id)}{r.id!==missing?` (${r.id})`:''}</option>)}</select></label><label>File status<select value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="deleted">Deleted</option><option value="unknown">Unknown</option></select></label><div className="bvsm-selection"><b>{fmt(selectedTotals.total)}</b><small>{count(selectedTotals.count)} matching records</small></div></div>
      <div className="bvsm-types"><h3>File type distribution</h3>{byType.length?byType.map((r,i)=><div className="bvsm-type" key={r.id}><span><i style={{background:colors[i%colors.length]}}/>{r.id}</span><div className="bvsm-track"><span style={{width:`${selectedTotals.total?r.total/selectedTotals.total*100:0}%`,background:colors[i%colors.length]}}/></div><small>{count(r.count)} files</small><b>{fmt(r.total)}</b></div>):<p className="bvsm-muted">No matching files.</p>}</div>
      <div className="bvsm-largest"><h3>Largest documents</h3><div className="bvsm-filters"><label className="bvsm-search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search filename, uploader or department…" aria-label="Search largest documents"/></label><label>Show<select value={limit} onChange={e=>setLimit(Number(e.target.value))}>{[10,25,50].map(n=><option key={n} value={n}>{n}</option>)}</select></label></div><div className="bvsm-table-wrap"><table><thead><tr><th>Document</th><th>Department</th><th>Size</th><th>Status</th><th>Uploaded by</th><th>Uploaded on</th><th>Location</th></tr></thead><tbody>{largest.map(d=><tr key={d.id}><td><strong>{d.fileName||d.id}</strong><small>{fileType(d)}</small></td><td>{depName(depKey(d))}</td><td>{fmt(d.size)}</td><td><span className={`bvsm-status ${stateOf(d)}`}>{statusName(d)}</span></td><td>{d.uploadedByName||d.createdByName||'—'}</td><td>{date(d.uploadedAt||d.createdAt)}</td><td>{stateOf(d)==='deleted'?<Link to="/admin/recycle-bin">Recycle Bin</Link>:stateOf(d)==='active'&&d.parentId?<Link to={`/admin/departments?folder=${encodeURIComponent(d.parentId)}`}>Open folder</Link>:'—'}</td></tr>)}</tbody></table>{!largest.length&&<p className="bvsm-empty">No matching documents with known sizes.</p>}</div><p className="bvsm-muted">Showing {largest.length} largest matching documents. Records with invalid size are omitted.</p></div></section>
      <div className="bvsm-footer"><Link to="/admin/documents"><Files size={17}/> Manage Documents</Link><Link to="/admin/recycle-bin"><Trash2 size={17}/> Recycle Bin</Link></div>
      </>}
    </section>
  </main>;
}
