const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getApps, initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
if (!getApps().length) initializeApp();
const db = getFirestore();

exports.branchManageDepartment = onCall({ region: 'us-central1', maxInstances: 5 }, async (request) => {
  if (!request.auth || request.auth.token.email_verified !== true) {
    throw new HttpsError('unauthenticated', 'Verified sign-in required.');
  }
  const { action, code, name, status } = request.data || {};
  if (!['create', 'edit', 'status'].includes(action) || typeof code !== 'string' || !/^[A-Z][A-Z0-9_-]{1,19}$/.test(code)) {
    throw new HttpsError('invalid-argument', 'Invalid department action or code.');
  }
  const departmentName = typeof name === 'string' ? name.trim() : '';
  if (['create', 'edit'].includes(action) && (!departmentName || departmentName.length > 120)) {
    throw new HttpsError('invalid-argument', 'Enter a department name (1–120 characters).');
  }
  if (action === 'status' && !['active', 'inactive'].includes(status)) {
    throw new HttpsError('invalid-argument', 'Invalid department status.');
  }
  const uid = request.auth.uid;
  const actorRef = db.collection('branch_users').doc(uid);
  const depRef = db.collection('branch_departments').doc(code);
  const folderRef = db.collection('branch_folders').doc(`dept_${code}`);
  const logRef = db.collection('branch_activity_logs').doc();
  return db.runTransaction(async (tx) => {
    const [actorSnap, depSnap, folderSnap] = await Promise.all([tx.get(actorRef), tx.get(depRef), tx.get(folderRef)]);
    const actor = actorSnap.data();
    if (!actor || actor.role !== 'admin' || actor.status !== 'approved') {
      throw new HttpsError('permission-denied', 'Only approved administrators can manage departments.');
    }
    if (typeof actor.fullName !== 'string' || !actor.fullName.trim()) {
      throw new HttpsError('failed-precondition', 'Administrator profile has no name.');
    }
    const actorName = actor.fullName.trim();
    const now = FieldValue.serverTimestamp();
    const updated = { updatedBy: uid, updatedByName: actorName, updatedAt: now };
    const created = { createdBy: uid, createdByName: actorName, createdAt: now, ...updated };
    let event, before = null, after;
    if (action === 'create') {
      if (depSnap.exists || folderSnap.exists) throw new HttpsError('already-exists', 'Department code or root folder already exists.');
      after = { departmentName, status: 'active' };
      tx.create(depRef, { departmentId: code, departmentCode: code, rootFolderId: folderRef.id, ...after, ...created });
      tx.create(folderRef, { folderId: folderRef.id, folderName: departmentName, parentId: 'root', departmentId: code, type: 'department', isDeleted: false, deletedBy: null, deletedByName: null, deletedAt: null, ...created });
      event = 'DEPARTMENT_CREATED';
    } else {
      if (!depSnap.exists || !folderSnap.exists || depSnap.data().rootFolderId !== folderRef.id || folderSnap.data().departmentId !== code || folderSnap.data().type !== 'department' || folderSnap.data().isDeleted !== false) {
        throw new HttpsError('failed-precondition', 'Department or its root folder is missing or inconsistent.');
      }
      before = { departmentName: depSnap.data().departmentName, status: depSnap.data().status };
      after = { ...before };
      if (action === 'edit') {
        if (before.departmentName === departmentName) return { ok: true, unchanged: true };
        after.departmentName = departmentName;
        tx.update(depRef, { departmentName, ...updated });
        tx.update(folderRef, { folderName: departmentName, ...updated });
        event = 'DEPARTMENT_RENAMED';
      } else {
        if (before.status === status) return { ok: true, unchanged: true };
        after.status = status;
        tx.update(depRef, { status, ...updated });
        event = status === 'active' ? 'DEPARTMENT_ACTIVATED' : 'DEPARTMENT_DEACTIVATED';
      }
    }
    tx.create(logRef, { action: event, departmentId: code, departmentCode: code, folderId: folderRef.id, folderName: after.departmentName, folderPath: `root/${code}`, performedBy: uid, performedByName: actorName, performedByRole: 'admin', performedByEmail: request.auth.token.email || null, before, after, timestamp: now });
    return { ok: true, departmentId: code, rootFolderId: folderRef.id };
  });
});
