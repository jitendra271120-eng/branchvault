const { onCall } = require('firebase-functions/v2/https');
const c = require('./branchRepositoryCommon.cjs');
exports.branchManageFolder = onCall(c.options, async request => {
  const { action, folderId, parentId, destinationId, folderName } = request.data || {};
  if (!['create', 'rename', 'move', 'delete'].includes(action)) c.fail('invalid-argument', 'Unknown folder action.');
  const ref = action === 'create' ? c.folders.doc() : c.folders.doc(c.id(folderId));
  const newName = ['create', 'rename'].includes(action) ? c.name(folderName) : null;
  return c.db.runTransaction(async tx => {
    const a = await c.actor(tx, request);
    if (action === 'create') {
      const p = await c.path(tx, a, parentId, true, 'createFolder');
      await c.unique(tx, c.folders, p.leaf.id, p.depId, 'folderName', newName);
      const after = { folderName: newName, parentId: p.leaf.id };
      tx.create(ref, { folderId: ref.id, ...after, departmentId: p.depId, type: 'folder', ...c.created(a) });
      c.touch(tx, p.leaf.id);
      c.audit(tx, a, 'FOLDER_CREATED', { departmentId: p.depId, folderId: ref.id, folderName: newName, folderPath: `${p.label} / ${newName}`, before: null, after });
      return { ok: true, folderId: ref.id };
    }
    const p = await c.path(tx, a, ref.id, true, action === 'rename' ? 'edit' : action);
    const f = p.leaf;
    if (f.type !== 'folder') c.fail('failed-precondition', 'Manage department roots from Department details.');
    const before = { folderName: f.folderName, parentId: f.parentId, isDeleted: false };
    let after, event, label = p.label, parents = [f.parentId], changes;
    if (action === 'rename') {
      if (newName === f.folderName) return { ok: true, unchanged: true };
      await c.unique(tx, c.folders, f.parentId, p.depId, 'folderName', newName, ref.id);
      changes = { folderName: newName, ...c.updated(a) };
      after = { ...before, folderName: newName }; event = 'FOLDER_RENAMED';
      label = [...p.chain.slice(0,-1).map(x=>x.folderName), newName].join(' / ');
    } else if (action === 'move') {
      const dest = await c.path(tx, a, destinationId, true, 'move');
      if (!p.inherited.move || !dest.inherited.move || !dest.rights.createFolder) c.fail('permission-denied', 'Moving a folder requires inherited move access at both locations and create-folder access at the destination.');
      if (dest.depId !== p.depId) c.fail('permission-denied', 'Move is restricted to the same department.');
      if (dest.chain.some(x => x.id === ref.id)) c.fail('invalid-argument', 'A folder cannot be moved inside itself or its descendants.');
      if (dest.leaf.id === f.parentId) return { ok: true, unchanged: true };
      await c.unique(tx, c.folders, dest.leaf.id, p.depId, 'folderName', f.folderName, ref.id);
      changes = { parentId: dest.leaf.id, ...c.updated(a) };
      after = { ...before, parentId: dest.leaf.id }; event = 'FOLDER_MOVED';
      label = `${dest.label} / ${f.folderName}`; parents.push(dest.leaf.id);
    } else {
      const [sub, files] = await Promise.all([c.liveChildren(tx, c.folders, ref.id, p.depId), c.liveChildren(tx, c.documents, ref.id, p.depId)]);
      if (sub.length || files.length) c.fail('failed-precondition', 'Move or delete the contents first. Only empty folders can be deleted.');
      changes = c.deleted(a); after = { ...before, isDeleted: true }; event = 'FOLDER_DELETED';
    }
    tx.update(ref, changes);
    c.touch(tx, ...parents);
    c.audit(tx, a, event, { departmentId: p.depId, folderId: ref.id, folderName: after.folderName, folderPath: label, before, after });
    return { ok: true, folderId: ref.id };
  });
});
