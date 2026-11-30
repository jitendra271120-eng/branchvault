const { onCall } = require('firebase-functions/v2/https');
const { FieldValue } = require('firebase-admin/firestore');
const c = require('./branchRepositoryCommon.cjs');

exports.branchManagePermission = onCall(c.options, async request => {
  const { action, userId, folderId, permissions, includeSubfolders } = request.data || {};
  if (!['grant','revoke'].includes(action)) c.fail('invalid-argument','Unknown permission action.');
  if (typeof userId !== 'string' || !userId.length || userId.length > 128 || userId.includes('/') || ['.','..'].includes(userId)) c.fail('invalid-argument','Invalid user ID.');
  const fid = c.id(folderId);
  if(action==='grant' && (!permissions || typeof permissions!=='object' || Array.isArray(permissions) || Object.keys(permissions).length!==c.RIGHTS.length || !c.RIGHTS.every(k=>typeof permissions[k]==='boolean') || !permissions.view || typeof includeSubfolders!=='boolean')) c.fail('invalid-argument','Select valid permissions including View.');
  const ref = c.permissions.doc(c.grantId(userId,fid));
  return c.db.runTransaction(async tx=>{
    const a = await c.actor(tx,request);
    if(a.role!=='admin') c.fail('permission-denied','Only administrators can manage shared access.');
    const old = (await tx.get(ref)).data();
    const now = FieldValue.serverTimestamp();
    if(action==='revoke') {
      if(!old || old.status!=='active') return {ok:true,unchanged:true};
      tx.update(ref,{status:'revoked',revokedBy:a.uid,revokedByName:a.fullName,revokedAt:now,...c.updated(a)});
      c.audit(tx,a,'FOLDER_PERMISSION_REVOKED',{targetUid:userId,departmentId:old.departmentId,folderId:fid,folderName:old.folderName||null,before:{status:'active',permissions:old.permissions,includeSubfolders:old.includeSubfolders},after:{status:'revoked'}});
      return {ok:true};
    }
    const target = (await tx.get(c.users.doc(userId))).data();
    if(!target || target.role!=='user' || target.status!=='approved' || !target.departmentId || !target.assignedFolderId) c.fail('failed-precondition','Choose an approved user with a primary department assignment.');
    const p = await c.path(tx,a,fid,true,'view');
    if(target.departmentId===p.depId && target.assignedFolderId===p.dep.rootFolderId) c.fail('failed-precondition','This is the user’s primary department, which already has full access.');
    const after={status:'active',permissions:Object.fromEntries(c.RIGHTS.map(k=>[k,permissions[k]])),includeSubfolders};
    const before=old?{status:old.status,permissions:old.permissions,includeSubfolders:old.includeSubfolders}:null;
    tx.set(ref,{permissionId:ref.id,userId,departmentId:p.depId,folderId:fid,folderName:p.leaf.folderName,folderPath:p.label,...after,grantedBy:a.uid,grantedByName:a.fullName,grantedAt:now,revokedBy:null,revokedByName:null,revokedAt:null,...c.updated(a)},{merge:true});
    c.audit(tx,a,old?.status==='active'?'FOLDER_PERMISSION_UPDATED':'FOLDER_PERMISSION_GRANTED',{targetUid:userId,targetUserName:target.fullName||null,departmentId:p.depId,folderId:fid,folderName:p.leaf.folderName,folderPath:p.label,before,after});
    return {ok:true,permissionId:ref.id};
  });
});

// These endpoints are used by the upcoming user dashboard. Direct repository reads
// are deliberately admin-only: Firestore rules cannot traverse arbitrary ancestors.
const date = v => v?.toDate ? v.toDate().toISOString() : null;
function item(f, rights) {
  return {id:f.id,folderId:f.folderId,folderName:f.folderName,departmentId:f.departmentId,type:f.type,createdByName:f.createdByName||null,createdAt:date(f.createdAt),updatedByName:f.updatedByName||null,updatedAt:date(f.updatedAt),rights};
}
exports.branchListAccessibleRoots = onCall(c.options, async request=>c.db.runTransaction(async tx=>{
  const a=await c.actor(tx,request);
  const ids=new Set();
  if(a.role==='admin') {
    const ds=await tx.get(c.departments); for(const d of ds.docs) if(d.data().rootFolderId) ids.add(d.data().rootFolderId);
  } else {
    if(!a.departmentId||!a.assignedFolderId) c.fail('permission-denied','Primary folder assignment required.');
    ids.add(a.assignedFolderId);
    const gs=await tx.get(c.permissions.where('userId','==',a.uid));
    for(const g of gs.docs) if(g.data().status==='active') ids.add(g.data().folderId);
  }
  const roots=[];
  for(const fid of ids) {
    try {const p=await c.path(tx,a,fid,false,'view'); roots.push({...item(p.leaf,p.rights),departmentCode:p.dep.departmentCode||p.depId,primary:fid===a.assignedFolderId,departmentStatus:p.dep.status});}
    catch(e){if(!['not-found','permission-denied','failed-precondition'].includes(e.code))throw e;}
  }
  return {roots};
}));
exports.branchBrowseFolder = onCall(c.options, async request=>c.db.runTransaction(async tx=>{
  const a=await c.actor(tx,request);
  const p=await c.path(tx,a,request.data?.folderId,false,'view');
  const sub=await c.liveChildren(tx,c.folders,p.leaf.id,p.depId);
  const docs=await c.liveChildren(tx,c.documents,p.leaf.id,p.depId);
  const children=[];
  for(const snap of sub){
    const f={...snap.data(),id:snap.id};
    if(f.type!=='folder') continue;
    const levels=await c.rightsForChain(tx,a,[...p.chain,f],p.dep,p.depId);
    const rights=levels.at(-1).rights;
    if(rights.view) children.push(item(f,rights));
  }
  // Show only the contiguous visible portion of the breadcrumb.
  let start=p.chain.length-1;
  while(start>0 && p.levels[start-1].rights.view) start--;
  return {folder:item(p.leaf,p.rights),departmentStatus:p.dep.status,breadcrumb:p.chain.slice(start).map(f=>({id:f.id,folderName:f.folderName})),folders:children,documents:docs.map(s=>{const d=s.data();return {id:s.id,fileName:d.fileName,size:d.size,contentType:d.contentType,createdByName:d.createdByName||null,createdAt:date(d.createdAt),updatedByName:d.updatedByName||null,updatedAt:date(d.updatedAt)};})};
}));
