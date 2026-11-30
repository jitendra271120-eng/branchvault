const { HttpsError } = require('firebase-functions/v2/https');
const { getApps, initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
if (!getApps().length) initializeApp();
const db = getFirestore();
const folders = db.collection('branch_folders');
const documents = db.collection('branch_documents');
const departments = db.collection('branch_departments');
const users = db.collection('branch_users');
const logs = db.collection('branch_activity_logs');
const permissions = db.collection('branch_folder_permissions');
const { createHash } = require('node:crypto');
const RIGHTS = ['view','download','upload','createFolder','edit','move','delete'];
const grantId = (uid, folderId) => createHash('sha256').update(JSON.stringify([uid,folderId])).digest('hex');
const fullRights = () => Object.fromEntries(RIGHTS.map(k=>[k,true]));
const emptyRights = () => Object.fromEntries(RIGHTS.map(k=>[k,false]));
const options = { region: 'us-central1', maxInstances: 5, memory: '512MiB', concurrency: 2, timeoutSeconds: 120 };
function fail(code, message) { throw new HttpsError(code, message); }
function id(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) fail('invalid-argument', 'Invalid item ID.');
  return value;
}
function name(value, max = 120) {
  const result = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  if (!result || result.length > max || /[\\/\x00-\x1f\x7f]/.test(result) || result === '.' || result === '..') fail('invalid-argument', `Enter a valid name (1–${max} characters, no slashes).`);
  return result;
}
async function actor(tx, request) {
  if (!request.auth || request.auth.token.email_verified !== true) fail('unauthenticated', 'Sign in with a verified email.');
  const uid = request.auth.uid;
  const snap = await tx.get(users.doc(uid));
  const p = snap.data();
  if (!p || p.status !== 'approved' || !['admin', 'user'].includes(p.role)) fail('permission-denied', 'Approved account required.');
  if (typeof p.fullName !== 'string' || !p.fullName.trim()) fail('failed-precondition', 'Your profile is missing a full name.');
  return { ...p, uid, fullName: p.fullName.trim(), email: request.auth.token.email || null };
}
async function department(tx, a, departmentId, write) {
  const snap = await tx.get(departments.doc(id(departmentId)));
  const d = snap.data();
  if (!d) fail('not-found', 'Department not found.');
  if (a.role !== 'admin' && (d.status !== 'active' || !a.departmentId || !a.assignedFolderId)) fail('permission-denied', 'Active department and assigned account required.');
  if (write && d.status !== 'active') fail('failed-precondition', 'Inactive departments are read-only.');
  return d;
}
// Validate the entire ancestry, including the canonical department root.
async function path(tx, a, folderId, write = true, right = write ? 'edit' : 'view') {
  let current = id(folderId), depId, dep;
  const chain = [], seen = new Set();
  while (true) {
    if (seen.size >= 100 || seen.has(current)) fail('failed-precondition', 'Invalid folder hierarchy.');
    seen.add(current);
    const snap = await tx.get(folders.doc(current));
    const f = snap.data();
    if (!f || f.isDeleted !== false) fail('not-found', 'Folder not found or deleted.');
    if (!dep) { depId = f.departmentId; dep = await department(tx, a, depId, write); }
    if (f.departmentId !== depId) fail('failed-precondition', 'Invalid department hierarchy.');
    chain.unshift({ ...f, id: snap.id });
    if (current === dep.rootFolderId) {
      if (f.type !== 'department' || f.parentId !== 'root') fail('failed-precondition', 'Invalid root folder.');
      break;
    }
    if (f.type !== 'folder' || f.parentId === 'root') fail('failed-precondition', 'Invalid nested folder.');
    current = id(f.parentId);
  }
  const levels = await rightsForChain(tx, a, chain, dep, depId);
  const { rights, inherited } = levels[levels.length-1];
  if (right && !rights[right]) fail('permission-denied', 'You do not have '+right+' permission for this folder.');
  return { chain, leaf: chain[chain.length - 1], dep, depId, rights, inherited, levels, label: chain.map(f => f.folderName).join(' / ') };
}
// Grants are additive. Inheritance follows the current validated folder ancestry.
async function rightsForChain(tx, a, chain, dep, depId) {
  if (a.role === 'admin' || (a.departmentId === depId && a.assignedFolderId === dep.rootFolderId)) {
    return chain.map(()=>({rights:fullRights(), inherited:fullRights()}));
  }
  const snaps = await Promise.all(chain.map(f=>tx.get(permissions.doc(grantId(a.uid,f.id)))));
  let inherited = emptyRights();
  return chain.map((f,i)=>{
    const g = snaps[i].data();
    const valid = g && g.status==='active' && g.userId===a.uid && g.folderId===f.id && g.departmentId===depId && g.permissions?.view===true;
    const rights = {...inherited};
    if(valid) for(const k of RIGHTS) if(g.permissions[k]===true) rights[k]=true;
    if(valid && g.includeSubfolders===true) inherited={...rights};
    // Do not propagate non-inherited rights from a different grant.
    return {rights, inherited:{...inherited}};
  });
}
async function liveChildren(tx, collection, parentId, departmentId) {
  const snap = await tx.get(collection.where('parentId', '==', parentId));
  return snap.docs.filter(d => d.data().departmentId === departmentId && d.data().isDeleted === false);
}
async function unique(tx, collection, parentId, depId, field, value, exclude = '') {
  const rows = await liveChildren(tx, collection, parentId, depId);
  if (rows.some(d => d.id !== exclude && String(d.data()[field]).normalize('NFC').toLowerCase() === value.toLowerCase())) fail('already-exists', 'An item with that name already exists in this folder.');
}
function updated(a) { return { updatedBy: a.uid, updatedByName: a.fullName, updatedAt: FieldValue.serverTimestamp() }; }
function created(a) { return { createdBy: a.uid, createdByName: a.fullName, createdAt: FieldValue.serverTimestamp(), ...updated(a), isDeleted: false, deletedBy: null, deletedByName: null, deletedAt: null }; }
function deleted(a) { return { isDeleted: true, deletedBy: a.uid, deletedByName: a.fullName, deletedAt: FieldValue.serverTimestamp(), ...updated(a) }; }
// Every child mutation touches its parent, serializing concurrent child changes.
function touch(tx, ...ids) { for (const p of new Set(ids)) tx.update(folders.doc(p), { childrenVersion: FieldValue.increment(1) }); }
function audit(tx, a, action, data) {
  tx.create(logs.doc(), { action, performedBy: a.uid, performedByName: a.fullName, performedByRole: a.role, performedByEmail: a.email, timestamp: FieldValue.serverTimestamp(), ...data });
}
function bucket() { return process.env.BRANCH_STORAGE_BUCKET ? getStorage().bucket(process.env.BRANCH_STORAGE_BUCKET) : getStorage().bucket(); }
module.exports = { db, folders, documents, departments, users, permissions, RIGHTS, grantId, rightsForChain, options, fail, id, name, actor, path, liveChildren, unique, updated, created, deleted, touch, audit, bucket };
