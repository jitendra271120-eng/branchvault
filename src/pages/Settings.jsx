import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { sendPasswordResetEmail } from 'firebase/auth';
import { ArrowLeft, Settings as SettingsIcon, ShieldCheck, UserRound, Upload, Save, RefreshCw, AlertCircle, CheckCircle2, Lock, Mail, LoaderCircle } from 'lucide-react';
import { auth } from '../firebase';
import './Settings.css';

const manage = httpsCallable(getFunctions(auth.app,'us-central1'),'branchManageSettings');
const groups = [ ['Documents',['pdf','doc','docx','odt','txt']], ['Spreadsheets',['xls','xlsx','csv','ods']], ['Presentations',['ppt','pptx','odp']], ['Images',['png','jpg','jpeg','webp','gif']], ['Archives',['zip']] ];
function Toggle({title,description,checked,onChange,disabled}) {
  return <label className="bvs-toggle"><span><strong>{title}</strong><small>{description}</small></span><input type="checkbox" checked={checked} onChange={e=>onChange(e.target.checked)} disabled={disabled}/></label>;
}
export default function Settings(){
  const [config,setConfig]=useState(null), [original,setOriginal]=useState(null), [profile,setProfile]=useState(null), [profileOriginal,setProfileOriginal]=useState(null), [supported,setSupported]=useState([]);
  const [busy,setBusy]=useState(false), [loading,setLoading]=useState(true), [error,setError]=useState(''), [notice,setNotice]=useState('');
  const lock=useRef(false), mounted=useRef(false);
  const dirty=!!config&&JSON.stringify(config)!==JSON.stringify(original);
  const profileDirty=!!profile&&JSON.stringify(profile)!==JSON.stringify(profileOriginal);
  const load=useCallback(async()=>{
    if(lock.current)return;
    lock.current=true;setLoading(true);setError('');setNotice('');
    try {const {data}=await manage({action:'get'});if(!mounted.current)return;setConfig(data.config);setOriginal(data.config);setProfile(data.profile);setProfileOriginal(data.profile);setSupported(data.supportedExtensions);}
    catch(e){if(mounted.current){setError(e.message||'Could not load settings.');setConfig(null);setOriginal(null);setProfile(null);setProfileOriginal(null);}}
    finally{lock.current=false;if(mounted.current)setLoading(false);}
  },[]);
  useEffect(()=>{mounted.current=true;load();return()=>{mounted.current=false;};},[load]);
  async function run(action, payload, apply){
    if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');
    try{const {data}=await manage({action,...payload});if(mounted.current)apply(data);}
    catch(e){if(mounted.current)setError(e.message||'Unable to save changes.');}
    finally{lock.current=false;if(mounted.current)setBusy(false);}
  }
  function change(key,value){setConfig(old=>({...old,[key]:value}));setNotice('');}
  function extension(e,checked){setConfig(old=>({...old,allowedExtensions:supported.filter(x=>x===e?checked:old.allowedExtensions.includes(x))}));setNotice('');}
  function save(e){e.preventDefault();if(!dirty||!config.allowedExtensions.length)return;run('save',{config,revision:original.revision},data=>{setConfig(data.config);setOriginal(data.config);setNotice('Repository settings saved.');});}
  function saveProfile(e){e.preventDefault();if(!profileDirty)return;run('profile',{fullName:profile.fullName,mobile:profile.mobile},data=>{setProfile(data.profile);setProfileOriginal(data.profile);setNotice('Administrator profile updated.');});}
  async function resetPassword(){
    if(lock.current||!auth.currentUser?.email||!window.confirm('Send a password reset email to your own sign-in address?'))return;
    lock.current=true;setBusy(true);setNotice('');setError('');
    try{await sendPasswordResetEmail(auth,auth.currentUser.email);if(mounted.current)setNotice('Password reset email requested. Check your inbox and spam folder.');}
    catch(e){if(mounted.current)setError(e.message||'Unable to request password reset.');}
    finally{lock.current=false;if(mounted.current)setBusy(false);}
  }
  const disabled=busy||loading;
  return <main className="bvs-page">
    <header className="bvs-top"><Link to="/admin/dashboard"><ArrowLeft size={18}/> Dashboard</Link><span><SettingsIcon size={22}/> BranchVault</span></header>
    <section className="bvs-content">
      <div className="bval-heading"><div><small>SYSTEM ADMINISTRATION</small><h1>Settings</h1><p>Manage repository policies and your administrator account.</p></div><button className="bvs-secondary" disabled={disabled} onClick={()=>{if(!(dirty||profileDirty)||window.confirm('Discard unsaved changes and refresh?'))load();}}><RefreshCw size={17}/> Refresh</button></div>
      {error&&<div role="alert" className="bvs-error"><AlertCircle size={19}/>{error}</div>}
      {notice&&<div role="status" className="bvs-success"><CheckCircle2 size={19}/>{notice}</div>}
      {loading?<div className="bvs-card bvs-loading"><LoaderCircle className="bvs-spin"/> Loading configuration...</div>:!config||!profile?<div className="bvs-card">Settings unavailable. Use Refresh to retry.</div>:<>
      <div className="bvs-summary"><article><ShieldCheck/><strong>{config.registrationOpen?'Open':'Closed'}</strong><span>New registrations{dirty?' (draft)':''}</span></article><article><Upload/><strong>{config.uploadsEnabled?'Enabled':'Paused'}</strong><span>Uploads{dirty?' (draft)':''}</span></article><article><SettingsIcon/><strong>{config.maxUploadMiB} MiB</strong><span>Per-file limit{dirty?' (draft)':''}</span></article></div>
      <form className="bvs-card" onSubmit={save}><div className="bvs-card-title"><Upload/><div><h2 style={{color:"#000"}}>Repository configuration</h2><p>Changes apply to new registrations and uploads after saving.</p></div></div>
        <Toggle title="Allow new registrations" description="Existing approved accounts retain their access. New BranchVault profiles cannot be created when closed." checked={config.registrationOpen} disabled={disabled} onChange={v=>change('registrationOpen',v)}/>
        <Toggle title="Enable document uploads" description="Pause new uploads for all users, including administrators. Existing files remain accessible according to permissions." checked={config.uploadsEnabled} disabled={disabled} onChange={v=>change('uploadsEnabled',v)}/>
        <label className="bvs-field"><strong>Maximum upload size per file</strong><select disabled={disabled} value={config.maxUploadMiB} onChange={e=>change('maxUploadMiB',Number(e.target.value))}>{Array.from({length:10},(_,i)=><option key={i+1} value={i+1}>{i+1} MiB</option>)}</select><small>Existing technical ceiling: 10 MiB (10,485,760 bytes).</small></label>
        <div className="bvs-section"><h3>Allowed file extensions</h3><p>Choose at least one. Restrictions apply to new uploads only.</p><div className="bvs-extensions">{groups.map(([label,exts])=><div key={label}><strong>{label}</strong><div className="bvs-chips">{exts.filter(e=>supported.includes(e)).map(e=><label key={e}><input type="checkbox" checked={config.allowedExtensions.includes(e)} disabled={disabled} onChange={v=>extension(e,v.target.checked)}/>.{e}</label>)}</div></div>)}</div></div>
        <div className="bvs-actions"><button type="button" className="bvs-secondary" disabled={disabled||!dirty} onClick={()=>setConfig(original)}>Discard changes</button><button type="submit" className="bvs-primary" disabled={disabled||!dirty||!config.allowedExtensions.length}><Save size={17}/> {busy?'Working...':'Save settings'}</button></div>
      </form>
      <form className="bvs-card" onSubmit={saveProfile}><div className="bvs-card-title"><UserRound/><div><h2 style={{color:"#000"}}>Administrator profile</h2><p>Manage your own display name and contact details.</p></div></div><div className="bvs-fields"><label className="bvs-field"><strong>Full name</strong><input required maxLength={100} disabled={disabled} value={profile.fullName} onChange={e=>setProfile(old=>({...old,fullName:e.target.value}))}/></label><label className="bvs-field"><strong>Mobile (optional)</strong><input type="tel" pattern="[0-9]{10}" maxLength={10} disabled={disabled} value={profile.mobile} onChange={e=>setProfile(old=>({...old,mobile:e.target.value}))}/></label><label className="bvs-field"><strong>Sign-in email</strong><input readOnly value={profile.email||''}/></label><label className="bvs-field"><strong>Role</strong><input readOnly value="Administrator"/></label></div><div className="bvs-actions"><button type="button" className="bvs-secondary" disabled={disabled||!profileDirty} onClick={()=>setProfile(profileOriginal)}>Discard changes</button><button type="submit" className="bvs-primary" disabled={disabled||!profileDirty}><Save size={17}/> Save profile</button></div></form>
      <section className="bvs-card"><div className="bvs-card-title"><Lock/><div><h2 style={{color:"#000"}}>Security & access</h2><p>Required security controls are not configurable here.</p></div></div><div className="bvs-security">{['Verified email required','Administrator approval required','Server-side folder authorization','Audit history preserved','Manual recycle bin cleanup'].map(t=><div key={t}><ShieldCheck size={18}/>{t}</div>)}</div><button className="bvs-secondary" disabled={disabled||!auth.currentUser?.email} onClick={resetPassword}><Mail size={17}/> Send password reset email</button><p className="bvs-footnote">Password reset affects your Firebase sign-in account, including other apps sharing that account.</p></section>
      </>}
    </section>
  </main>;
}
