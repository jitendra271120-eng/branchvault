const { onCall, HttpsError } = require('firebase-functions/v2/https');
const c = require('./branchRepositoryCommon.cjs');
const { enforceUpload } = require('./branchSettingsPolicy.cjs');
const MAX = 10 * 1024 * 1024;
const types = Object.freeze({ pdf:'application/pdf', doc:'application/msword', docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls:'application/vnd.ms-excel', xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt:'application/vnd.ms-powerpoint', pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation', txt:'text/plain', csv:'text/csv', png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp', gif:'image/gif', zip:'application/zip', odt:'application/vnd.oasis.opendocument.text', ods:'application/vnd.oasis.opendocument.spreadsheet', odp:'application/vnd.oasis.opendocument.presentation' });
function extension(n) { return n.includes('.') ? n.split('.').pop().toLowerCase() : ''; }
function fileType(n) { const ext = extension(n); if (!Object.hasOwn(types, ext)) c.fail('invalid-argument', 'Unsupported file extension.'); return types[ext]; }
function bytes(value) {
  if (typeof value !== 'string' || !value.length || value.length > Math.ceil(MAX/3)*4 || value.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) c.fail('invalid-argument', 'Invalid file data or file exceeds 10 MB.');
  const buffer = Buffer.from(value, 'base64');
  if (!buffer.length || buffer.length > MAX || buffer.toString('base64') !== value) c.fail('invalid-argument', 'Invalid file data or file exceeds 10 MB.');
  return buffer;
}
async function readDocument(tx, a, documentId, write = true, right = write ? 'edit' : 'download') {
  const ref = c.documents.doc(c.id(documentId));
  const snap = await tx.get(ref); const d = snap.data();
  if (!d || d.isDeleted !== false) c.fail('not-found', 'Document not found or deleted.');
  const p = await c.path(tx, a, d.parentId, write, right);
  if (d.departmentId !== p.depId || d.storagePath !== `branchvault/${p.depId}/${ref.id}`) c.fail('failed-precondition', 'Invalid document record.');
  return { ref, d, p };
}
exports.branchUploadDocument = onCall(c.options, async request => {
  if (!request.auth || request.auth.token.email_verified !== true) c.fail('unauthenticated', 'Sign in with a verified email.');
  const { parentId, fileName, base64 } = request.data || {};
  const n = c.name(fileName, 180), mime = fileType(n), buffer = bytes(base64);
  const ref = c.documents.doc();
  const depId = await c.db.runTransaction(async tx => {
    const a = await c.actor(tx, request), p = await c.path(tx, a, parentId, true, 'upload');
    await enforceUpload(tx, n, buffer.length);
    await c.unique(tx, c.documents, p.leaf.id, p.depId, 'fileName', n);
    return p.depId;
  });
  const storagePath = `branchvault/${depId}/${ref.id}`;
  const object = c.bucket().file(storagePath);
  // Admin SDK writes a private object, with no Firebase download token.
  await object.save(buffer, { resumable: false, preconditionOpts: { ifGenerationMatch: 0 }, metadata: { contentType: 'application/octet-stream', cacheControl: 'private, no-store' } });
  try {
    return await c.db.runTransaction(async tx => {
      const a = await c.actor(tx, request), p = await c.path(tx, a, parentId, true, 'upload');
      if (p.depId !== depId) c.fail('failed-precondition', 'Folder department changed.');
      await enforceUpload(tx, n, buffer.length);
      await c.unique(tx, c.documents, p.leaf.id, p.depId, 'fileName', n);
      const after = { fileName: n, parentId: p.leaf.id, size: buffer.length, contentType: mime };
      const stamp = c.created(a);
      tx.create(ref, { documentId: ref.id, departmentId: depId, storagePath, ...after, uploadedBy: a.uid, uploadedByName: a.fullName, uploadedAt: stamp.createdAt, ...stamp });
      c.touch(tx, p.leaf.id);
      c.audit(tx, a, 'DOCUMENT_UPLOADED', { departmentId: depId, folderId: p.leaf.id, folderPath: p.label, documentId: ref.id, fileName: n, before: null, after });
      return { ok: true, documentId: ref.id };
    });
  } catch (err) {
    // Explicit validation failures cannot have committed. For ambiguous infrastructure
    // errors retain the object rather than risking deletion of a committed document.
    if (err instanceof HttpsError) {
      try { if (!(await ref.get()).exists) await object.delete({ ignoreNotFound: true }); }
      catch (cleanupError) { console.error('BranchVault upload cleanup required', storagePath, cleanupError); }
    } else { console.error('BranchVault upload reconciliation required', storagePath, err); }
    throw err;
  }
});
exports.branchManageDocument = onCall(c.options, async request => {
  const { action, documentId, fileName, destinationId } = request.data || {};
  if (!['rename', 'move', 'delete'].includes(action)) c.fail('invalid-argument', 'Unknown document action.');
  return c.db.runTransaction(async tx => {
    const a = await c.actor(tx, request);
    const { ref, d, p } = await readDocument(tx, a, documentId, true, action === 'rename' ? 'edit' : action);
    const before = { fileName: d.fileName, parentId: d.parentId, isDeleted: false };
    let after, event, changes, label = p.label, parents = [d.parentId];
    if (action === 'rename') {
      const n = c.name(fileName, 180);
      if (extension(n) !== extension(d.fileName)) c.fail('invalid-argument', 'Keep the original file extension.');
      if (n === d.fileName) return { ok: true, unchanged: true };
      await c.unique(tx, c.documents, d.parentId, p.depId, 'fileName', n, ref.id);
      changes = { fileName: n, ...c.updated(a) }; after = { ...before, fileName: n }; event = 'DOCUMENT_RENAMED';
    } else if (action === 'move') {
      const dest = await c.path(tx, a, destinationId, true, 'move');
      if (!dest.rights.upload) c.fail('permission-denied', 'Upload permission is required at the destination.');
      if (dest.depId !== p.depId) c.fail('permission-denied', 'Move is restricted to the same department.');
      if (dest.leaf.id === d.parentId) return { ok: true, unchanged: true };
      await c.unique(tx, c.documents, dest.leaf.id, p.depId, 'fileName', d.fileName, ref.id);
      changes = { parentId: dest.leaf.id, ...c.updated(a) }; after = { ...before, parentId: dest.leaf.id }; event = 'DOCUMENT_MOVED';
      label = dest.label; parents.push(dest.leaf.id);
    } else {
      changes = c.deleted(a); after = { ...before, isDeleted: true }; event = 'DOCUMENT_DELETED';
    }
    tx.update(ref, changes); c.touch(tx, ...parents);
    c.audit(tx, a, event, { departmentId: p.depId, folderId: after.parentId, folderPath: label, documentId: ref.id, fileName: after.fileName, before, after });
    return { ok: true };
  });
});
exports.branchDownloadDocument = onCall(c.options, async request => {
  const { documentId } = request.data || {};
  const authorize = () => c.db.runTransaction(async tx => {
    const a = await c.actor(tx, request);
    const { d } = await readDocument(tx, a, documentId, false);
    if (!Number.isInteger(d.size) || d.size < 1 || d.size > MAX) c.fail('failed-precondition', 'File size is outside the supported limit.');
    return d;
  });
  const d = await authorize();
  const object = c.bucket().file(d.storagePath);
  const [metadata] = await object.getMetadata();
  if (Number(metadata.size) !== d.size) c.fail('failed-precondition', 'Stored file size does not match its record.');
  const [buffer] = await object.download();
  const latest = await authorize();
  if (buffer.length !== latest.size || latest.storagePath !== d.storagePath) c.fail('failed-precondition', 'Document changed. Try again.');
  return { fileName: latest.fileName, contentType: fileType(latest.fileName), base64: buffer.toString('base64') };
});
