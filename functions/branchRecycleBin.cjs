const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { FieldValue } = require('firebase-admin/firestore');
const c = require('./branchRepositoryCommon.cjs');

async function admin(tx, request) {
  const a = await c.actor(tx, request);
  if (a.role !== 'admin') c.fail('permission-denied', 'Only administrators can manage the recycle bin.');
  return a;
}
function itemRef(kind, id) {
  if (!['folder', 'document'].includes(kind)) c.fail('invalid-argument', 'Invalid item type.');
  return (kind === 'folder' ? c.folders : c.documents).doc(c.id(id));
}
function validate(kind, ref, d) {
  if (!d || d.isDeleted !== true) c.fail('not-found', 'Deleted item not found. It may already have been restored or removed.');
  c.id(d.departmentId);
  c.id(d.parentId);
  if (kind === 'folder' && (d.type !== 'folder' || d.parentId === 'root')) c.fail('failed-precondition', 'Department roots cannot be removed here.');
  if (kind === 'document' && d.storagePath !== `branchvault/${d.departmentId}/${ref.id}`) c.fail('failed-precondition', 'Invalid storage path. Contact your administrator.');
}
function details(kind, ref, d, before, after) {
  return { departmentId: d.departmentId, folderId: kind === 'folder' ? ref.id : d.parentId,
    ...(kind === 'folder' ? { folderName: d.folderName || ref.id } : { documentId: ref.id, fileName: d.fileName || ref.id }),
    before, after };
}
const prefix = kind => kind === 'folder' ? 'FOLDER' : 'DOCUMENT';
async function ensureEmpty(tx, ref) {
  const [sub, docs] = await Promise.all([
    tx.get(c.folders.where('parentId', '==', ref.id).limit(1)),
    tx.get(c.documents.where('parentId', '==', ref.id).limit(1))
  ]);
  if (!sub.empty || !docs.empty) c.fail('failed-precondition', 'This folder still contains item records, including deleted items. Restore the folder or permanently remove its deleted children first.');
}
async function readDeleted(tx, request, kind, ref) {
  const a = await admin(tx, request);
  const d = (await tx.get(ref)).data();
  validate(kind, ref, d);
  return { a, d };
}
function checkRestorable(d) {
  if (d.purgeState === 'pending') c.fail('failed-precondition', 'Permanent deletion has already started. Retry permanent deletion instead.');
}
async function restore(request, kind, ref) {
  // Confirm the private object still exists before restoring its metadata.
  // The transaction below rechecks purge state, access and the original parent.
  if (kind === 'document') {
    const { d } = await c.db.runTransaction(async tx => {
      const result = await readDeleted(tx, request, kind, ref);
      checkRestorable(result.d);
      return result;
    });
    try {
      const [metadata] = await c.bucket().file(d.storagePath).getMetadata();
      if (Number(metadata.size) !== d.size) c.fail('failed-precondition', 'Stored file size does not match the document record.');
    } catch (err) {
      if (Number(err.code) === 404) c.fail('failed-precondition', 'The stored file is missing. This document cannot be restored.');
      throw err;
    }
  }
  return c.db.runTransaction(async tx => {
    const { a, d } = await readDeleted(tx, request, kind, ref);
    checkRestorable(d);
    const p = await c.path(tx, a, d.parentId, true, kind === 'folder' ? 'createFolder' : 'upload');
    if (p.depId !== d.departmentId) c.fail('failed-precondition', 'The original parent belongs to a different department.');
    if (kind === 'folder' && p.chain.some(f => f.id === ref.id)) c.fail('failed-precondition', 'Invalid folder hierarchy.');
    const field = kind === 'folder' ? 'folderName' : 'fileName';
    const n = c.name(d[field], kind === 'folder' ? 120 : 180);
    await c.unique(tx, kind === 'folder' ? c.folders : c.documents, d.parentId, d.departmentId, field, n, ref.id);
    tx.update(ref, { isDeleted: false, deletedBy: null, deletedByName: null, deletedAt: null,
      restoredBy: a.uid, restoredByName: a.fullName, restoredAt: FieldValue.serverTimestamp(), ...c.updated(a) });
    c.touch(tx, d.parentId);
    c.audit(tx, a, `${prefix(kind)}_RESTORED`, { ...details(kind, ref, d, {isDeleted:true, parentId:d.parentId}, {isDeleted:false, parentId:d.parentId}), folderPath: kind === 'folder' ? `${p.label} / ${n}` : p.label });
    return { ok: true };
  });
}
async function purgeFolder(request, ref) {
  return c.db.runTransaction(async tx => {
    const { a, d } = await readDeleted(tx, request, 'folder', ref);
    await ensureEmpty(tx, ref);
    tx.delete(ref);
    c.audit(tx, a, 'FOLDER_PERMANENTLY_DELETED', details('folder', ref, d, {isDeleted:true, parentId:d.parentId}, null));
    return { ok: true };
  });
}
async function purgeDocument(request, ref) {
  // Persist an irreversible purge intent BEFORE touching Storage. Restore is
  // blocked after this point, and a failed operation can safely be retried.
  const storagePath = await c.db.runTransaction(async tx => {
    const { a, d } = await readDeleted(tx, request, 'document', ref);
    if (d.purgeState !== 'pending') {
      tx.update(ref, { purgeState:'pending', purgeStartedBy:a.uid, purgeStartedByName:a.fullName, purgeStartedAt:FieldValue.serverTimestamp(), ...c.updated(a) });
      c.audit(tx, a, 'DOCUMENT_PURGE_STARTED', details('document', ref, d, {isDeleted:true}, {isDeleted:true,purgeState:'pending'}));
    }
    return d.storagePath;
  });
  try {
    await c.bucket().file(storagePath).delete({ ignoreNotFound: true });
  } catch (err) {
    console.error('BranchVault Storage purge failed', ref.id, err);
    c.fail('unavailable', 'Storage deletion did not complete. The item remains locked for permanent deletion. Retry the operation.');
  }
  return c.db.runTransaction(async tx => {
    const a = await admin(tx, request);
    const d = (await tx.get(ref)).data();
    if (!d) return { ok:true, unchanged:true }; // A concurrent retry completed.
    validate('document', ref, d);
    if (d.purgeState !== 'pending' || d.storagePath !== storagePath) c.fail('failed-precondition', 'Document purge state changed.');
    tx.delete(ref);
    c.audit(tx, a, 'DOCUMENT_PERMANENTLY_DELETED', details('document', ref, d, {isDeleted:true,purgeState:'pending',parentId:d.parentId}, null));
    return { ok:true };
  });
}
exports.branchManageRecycleBin = onCall(c.options, async request => {
  const { action, kind, itemId, confirmation } = request.data || {};
  if (!['restore', 'purge'].includes(action)) c.fail('invalid-argument', 'Unknown recycle bin action.');
  if (action === 'purge' && confirmation !== 'DELETE') c.fail('invalid-argument', 'Type DELETE to confirm permanent deletion.');
  const ref = itemRef(kind, itemId);
  try {
    return await (action === 'restore' ? restore(request, kind, ref) : kind === 'folder' ? purgeFolder(request, ref) : purgeDocument(request, ref));
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error('branchManageRecycleBin failed', {action,kind,itemId}, err);
    c.fail('internal', 'Recycle bin operation could not be completed. Check Firebase function logs and refresh the page. Pending permanent deletions can be retried.');
  }
});
