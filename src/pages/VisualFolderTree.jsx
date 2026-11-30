import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import { ArrowLeft, Network, Folder, FolderOpen, ChevronDown, ChevronRight, Search, Info, X, RefreshCw, LoaderCircle, Building2, AlertCircle, Plus } from 'lucide-react';
import { db } from '../firebase';
import { buildTree, filterTree } from './visualTreeModel.mjs';
import './VisualFolderTree.css';

const formatDate = value => value?.toDate ? value.toDate().toLocaleString('en-IN') : '—';
const folderUrl = id => `/admin/departments?folder=${encodeURIComponent(id)}`;
const emptyFeed = { rows: [], ready:false, error:'' };

function useServerCollection(name, refresh) {
  const [feed,setFeed] = useState(emptyFeed);
  useEffect(()=>{
    setFeed(emptyFeed);
    return onSnapshot(collection(db,name), {includeMetadataChanges:true}, snap=>{
      // Do not present cached or locally pending data as current admin data.
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) {
        setFeed({rows:[],ready:false,error:''}); return;
      }
      setFeed({rows:snap.docs.map(d=>({...d.data(),id:d.id})),ready:true,error:''});
    }, err=>{
      console.error(name,err);
      setFeed({rows:[],ready:false,error:`Unable to read ${name}. Check your connection and administrator permissions.`});
    });
  },[name,refresh]);
  return feed;
}

function FolderNode({ node, expanded, forced, matches, onToggle, onDetails }) {
  const hasChildren=node.children.length>0;
  const isOpen=hasChildren && (forced || expanded.has(node.id));
  const root=node.depth===0;
  return <li className={`bvt-node ${root?'bvt-department':''}`}>
    <article className={`bvt-thumb ${matches?.has(node.id)?'bvt-match':''}`}>
      <div className="bvt-thumb-top">
        <span className={`bvt-state ${node.department.status==='active'?'bvt-live':''}`}>{root ? node.department.status || 'Unknown' : 'Folder'}</span>
        {hasChildren && <button type="button" className="bvt-toggle" onClick={()=>onToggle(node.id)} disabled={forced} aria-expanded={isOpen} aria-label={`${isOpen?'Collapse':'Expand'} ${node.folderName}`} title={forced?'Search expands matching branches':isOpen?'Collapse branch':'Expand branch'}>{isOpen?<ChevronDown size={17}/>:<ChevronRight size={17}/>}</button>}
      </div>
      <Link className="bvt-open" to={folderUrl(node.id)} aria-label={`Open ${node.path.join(' / ')}`}>
        {isOpen?<FolderOpen size={root?49:38} fill="#ffd36b" color="#d99a20" strokeWidth={1.7}/>:<Folder size={root?49:38} fill="#ffd36b" color="#d99a20" strokeWidth={1.7}/>}
        <span className="bvt-name">{root ? node.department.departmentCode || node.department.id : node.folderName || node.id}</span>
        {root && <span className="bvt-subtitle">{node.department.departmentName || node.folderName}</span>}
      </Link>
      <div className="bvt-meta"><span>Created by {node.createdByName || '—'}</span><span>{hasChildren ? `${node.children.length} ${forced?'matching ':''}subfolder${node.children.length===1?'':'s'}`:'No visible subfolders'}</span></div>
      <div className="bvt-actions"><button type="button" onClick={()=>onDetails(node.id)}><Info size={14}/> View details</button><Link to={folderUrl(node.id)}>Open <ChevronRight size={14}/></Link></div>
    </article>
    {isOpen && <ul className="bvt-children">{node.children.map(child=><FolderNode key={child.id} node={child} expanded={expanded} forced={forced} matches={matches} onToggle={onToggle} onDetails={onDetails}/>)}</ul>}
  </li>;
}

export default function VisualFolderTree() {
  const [refresh,setRefresh]=useState(0);
  const deps=useServerCollection('branch_departments',refresh);
  const folders=useServerCollection('branch_folders',refresh);
  const [search,setSearch]=useState('');
  const [status,setStatus]=useState('all');
  const [expanded,setExpanded]=useState(()=>new Set());
  const [initialized,setInitialized]=useState(false);
  const [selected,setSelected]=useState(null);
  const dialog=useRef(null);
  const ready=deps.ready && folders.ready;
  const error=deps.error || folders.error;
  const tree=useMemo(()=>buildTree(deps.rows,folders.rows),[deps.rows,folders.rows]);
  const filtered=useMemo(()=>filterTree(tree,search,status),[tree,search,status]);
  const searching=Boolean(search.trim());
  const details=ready ? tree.nodes.get(selected) : null;
  useEffect(()=>{
    if(ready && !initialized){setExpanded(new Set(tree.roots.map(r=>r.id)));setInitialized(true);}
  },[ready,initialized,tree]);
  useEffect(()=>{
    const d=dialog.current;
    if(details && !d.open) d.showModal();
    if(!details && d.open) d.close();
    if(selected && !details) setSelected(null);
  },[details,selected]);
  function toggle(id){setExpanded(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next;});}
  function reload(){setSelected(null);setRefresh(v=>v+1);}
  const stats=[['Departments',deps.rows.length,Building2],['Active departments',deps.rows.filter(d=>d.status==='active').length,Network],['Nested folders',tree.nodes.size-tree.roots.length,Folder],['Total linked folders',tree.nodes.size,FolderOpen]];
  return <main className="bvt-page">
    <header className="bvt-top"><Link to="/admin/dashboard"><ArrowLeft size={18}/> Dashboard</Link><span><Network size={22}/> BranchVault</span></header>
    <section className="bvt-content">
      <div className="bvt-heading"><div><small>REPOSITORY OVERVIEW</small><h1>Visual Folder Tree</h1><p>Explore every department and nested folder in one centralized view.</p></div><div className="bvt-heading-actions"><Link className="bvt-primary" to="/admin/departments"><Plus size={17}/> Manage departments</Link><button type="button" onClick={reload}><RefreshCw size={17}/> Refresh</button></div></div>
      <div className="bvt-stats">{stats.map(([label,n,Icon])=><article key={label}><Icon size={23}/><strong>{ready?n.toLocaleString('en-IN'):'—'}</strong><span>{label}</span></article>)}</div>
      {error && <p role="alert" className="bvt-alert"><AlertCircle size={18}/>{error}</p>}
      {ready && (tree.unlinked>0 || tree.missingRoots>0) && <p role="status" className="bvt-alert"><AlertCircle size={18}/> {tree.unlinked} non-deleted folder record(s) and {tree.missingRoots} department root(s) are not linked to a valid hierarchy. They are excluded from the tree; check the affected Firestore records.</p>}
      <section className="bvt-panel">
        <div className="bvt-panel-head"><div><h2>Central Repository</h2><p>Click a folder to open its contents. Use the arrow to expand or collapse a branch.</p></div><span className="bvt-live-label">{ready?'Live repository':'Connecting'}</span></div>
        <div className="bvt-toolbar"><label className="bvt-search"><Search size={18}/><input aria-label="Search folders" placeholder="Search folder, department or creator..." value={search} onChange={e=>setSearch(e.target.value)}/>{search&&<button type="button" aria-label="Clear search" onClick={()=>setSearch('')}><X size={16}/></button>}</label><select aria-label="Department status" value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All departments</option><option value="active">Active</option><option value="inactive">Inactive</option></select><button type="button" disabled={!ready||searching} onClick={()=>setExpanded(new Set(tree.nodes.keys()))}>Expand all</button><button type="button" disabled={!ready||searching} onClick={()=>setExpanded(new Set())}>Collapse all</button></div>
        {ready&&<p className="bvt-summary">{searching?`${filtered.matchIds.size} matching folders · ${filtered.shown.size} visible including ancestors`:`${filtered.roots.length} departments · ${filtered.shown.size} linked folders`}</p>}
        {!ready?<div className="bvt-empty">{error?<><AlertCircle size={35}/> Repository unavailable.</>:<><LoaderCircle className="bvt-spin" size={32}/> Connecting to Firestore...</>}</div>:!filtered.roots.length?<div className="bvt-empty"><Folder size={48} color="#d99a20"/><strong>{tree.roots.length?'No folders match the current filter.':'No department folders yet.'}</strong><Link to="/admin/departments">Manage departments</Link></div>:<div className="bvt-scroll"><div className="bvt-canvas"><div className="bvt-root"><FolderOpen size={63} fill="#ffd36b" color="#d99a20" strokeWidth={1.6}/><strong>ROOT REPOSITORY</strong><span>Central document repository</span></div><div className="bvt-stem"/><ul className="bvt-branches">{filtered.roots.map(node=><FolderNode key={node.id} node={node} expanded={expanded} forced={searching} matches={searching?filtered.matchIds:null} onToggle={toggle} onDetails={setSelected}/>)}</ul></div></div>}
      </section>
      <p className="bvt-footnote">Deleted folders are excluded. Inactive department branches remain visible to administrators; their contents are read-only.</p>
    </section>
    <dialog ref={dialog} className="bvt-dialog" aria-labelledby="bvt-detail-title" onCancel={e=>{e.preventDefault();setSelected(null);}} onClick={e=>{if(e.target===e.currentTarget)setSelected(null);}}>
      {details&&<div className="bvt-modal"><div className="bvt-modal-head"><div><small>FOLDER INFORMATION</small><h2 id="bvt-detail-title">{details.folderName || details.id}</h2></div><button type="button" aria-label="Close details" onClick={()=>setSelected(null)}><X size={21}/></button></div><dl>{[['Department',details.department.departmentCode||details.department.id],['Department status',details.department.status],['Folder path',details.path.join(' / ')],['Folder ID',details.id],['Parent ID',details.parentId],['Subfolders',details.children.length],['Created by',details.createdByName],['Created on',formatDate(details.createdAt)],['Updated by',details.updatedByName],['Updated on',formatDate(details.updatedAt)]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value??'—'}</dd></div>)}</dl><div className="bvt-modal-actions"><button type="button" onClick={()=>setSelected(null)}>Close</button><Link className="bvt-primary" to={folderUrl(details.id)}><FolderOpen size={17}/> Open folder</Link></div></div>}
    </dialog>
  </main>;
}
