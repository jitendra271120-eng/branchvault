const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getAuth } = require('firebase-admin/auth');
const { FieldValue } = require('firebase-admin/firestore');
const { getApps, initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
if (!getApps().length) initializeApp();
const db = getFirestore();
const options = { region: 'us-central1', maxInstances: 5, timeoutSeconds: 120, memory: '512MiB' };
function fail(code, message) { throw new HttpsError(code, message); }
async function actor(tx, request) {
  if (!request.auth || request.auth.token.email_verified !== true) fail('unauthenticated', 'Sign in with a verified email.');
  const uid = request.auth.uid;
  const p = (await tx.get(db.collection('branch_users').doc(uid))).data();
  if (!p || p.status !== 'approved' || p.role !== 'admin') fail('permission-denied', 'Approved administrator required.');
  if (typeof p.fullName !== 'string' || !p.fullName.trim()) fail('failed-precondition', 'Administrator profile is missing a full name.');
  return { uid, role: 'admin', fullName: p.fullName.trim(), email: request.auth.token.email || null };
}
function audit(tx, a, action, data) {
  tx.create(db.collection('branch_activity_logs').doc(), { action, performedBy: a.uid, performedByName: a.fullName, performedByRole: a.role, performedByEmail: a.email, timestamp: FieldValue.serverTimestamp(), ...data });
}

// All account changes and their audit records commit atomically.
exports.branchManageUser = onCall(options, async (request) => {
  const { action, targetUid, departmentCode, confirmation } = request.data || {};
  const assignmentActions = ['approve', 'assign', 'reactivate'];
  if (![...assignmentActions, 'reject', 'suspend', 'unassign', 'delete'].includes(action)) {
    fail('invalid-argument', 'Invalid user management action.');
  }
  if (typeof targetUid !== 'string' || !targetUid.length || targetUid.length > 128 || targetUid.includes('/') || ['.', '..'].includes(targetUid)) {
    fail('invalid-argument', 'Invalid target user ID.');
  }
  if (assignmentActions.includes(action) && (typeof departmentCode !== 'string' || !/^[A-Z][A-Z0-9_-]{1,19}$/.test(departmentCode))) {
    fail('invalid-argument', 'Select a valid department.');
  }
  if (action === 'delete' && confirmation !== 'DELETE') fail('invalid-argument', 'Type DELETE to confirm account deletion.');
  let stage = 'administrator check';
  try {
  return await db.runTransaction(async tx => {
    stage = 'administrator check';
    const admin = await actor(tx, request);
    if (admin.role !== 'admin' || admin.uid === targetUid) fail('permission-denied', 'Only an approved administrator can manage other users.');
    stage = 'user profile check';
    const targetRef = db.collection('branch_users').doc(targetUid);
    const target = (await tx.get(targetRef)).data();
    if (!target || target.role !== 'user' || target.uid !== targetUid) fail('not-found', 'Valid departmental user profile not found.');
    if (action === 'delete' && target.status === 'deleted') return { ok: true, unchanged: true };
    const allowed = { delete: ['pending', 'approved', 'rejected', 'suspended'], approve: ['pending', 'rejected'], reject: ['pending'], suspend: ['approved'], reactivate: ['suspended'], assign: ['approved'], unassign: ['approved'] };
    if (!allowed[action].includes(target.status)) fail('failed-precondition', 'Account status has changed. Refresh and try again.');
    const before = {
      status: target.status, departmentId: target.departmentId || null,
      departmentName: target.departmentName || null, assignedFolderId: target.assignedFolderId || null,
      assignedFolderName: target.assignedFolderName || null,
    };
    let after = { ...before };
    const now = FieldValue.serverTimestamp();
    const extra = { updatedBy: admin.uid, updatedByName: admin.fullName, updatedAt: now };
    if (assignmentActions.includes(action)) {
      stage = 'department and root folder check';
      const dep = (await tx.get(db.collection('branch_departments').doc(departmentCode))).data();
      if (!dep || dep.status !== 'active' || typeof dep.rootFolderId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(dep.rootFolderId)) fail('failed-precondition', 'Choose an active department with a valid root folder.');
      const root = (await tx.get(db.collection('branch_folders').doc(dep.rootFolderId))).data();
      if (!root || root.isDeleted !== false || root.type !== 'department' || root.parentId !== 'root' || root.departmentId !== departmentCode) fail('failed-precondition', 'Department root folder is missing or invalid.');
      // Verify actual Firebase Authentication state, not a client-written flag.
      stage = 'Firebase Authentication lookup';
      let account;
      try { account = await getAuth().getUser(targetUid); }
      catch (err) {
        if (err.code === 'auth/user-not-found') fail('failed-precondition', 'The Firebase Authentication account is missing. Check that the profile document ID matches the Authentication UID.');
        if (err.code === 'auth/insufficient-permission' || err.code === 'auth/invalid-credential' || err.code === 7 || err.code === 'PERMISSION_DENIED') {
          console.error('branchManageUser Auth lookup failed:', err);
          fail('failed-precondition', 'The server cannot read Firebase Authentication users. Administrator must check the Cloud Function runtime service account permissions.');
        }
        throw err;
      }
      if (!account.emailVerified || account.disabled || !account.email || account.email !== target.email) fail('failed-precondition', 'The user must verify their registered email and have an enabled Authentication account.');
      after = { status: 'approved', departmentId: departmentCode, departmentName: dep.departmentName || departmentCode, assignedFolderId: dep.rootFolderId, assignedFolderName: root.folderName || dep.departmentName || departmentCode };
      if (action === 'assign' && Object.keys(after).every(k => before[k] === after[k])) return { ok: true, unchanged: true };
      Object.assign(extra, { assignedBy: admin.uid, assignedByName: admin.fullName, assignedAt: now });
      if (action === 'approve') Object.assign(extra, { approvedBy: admin.uid, approvedByName: admin.fullName, approvedAt: now });
      if (action === 'reactivate') Object.assign(extra, { reactivatedBy: admin.uid, reactivatedByName: admin.fullName, reactivatedAt: now });
    } else if (action === 'delete') {
      // Keep a UID-keyed tombstone to prevent stale Auth tokens or re-registration
      // from recreating the profile. All repository authorizers require approved.
      // Do not delete the project-wide Firebase Auth user or institutional files.
      after = { status: 'deleted', departmentId: null, departmentName: null, assignedFolderId: null, assignedFolderName: null };
      Object.assign(extra, { isDeleted: true, deletedBy: admin.uid, deletedByName: admin.fullName, deletedAt: now });
    } else if (action === 'reject') {
      after = { status: 'rejected', departmentId: null, departmentName: null, assignedFolderId: null, assignedFolderName: null };
      Object.assign(extra, { rejectedBy: admin.uid, rejectedByName: admin.fullName, rejectedAt: now });
    } else if (action === 'suspend') {
      after.status = 'suspended';
      Object.assign(extra, { suspendedBy: admin.uid, suspendedByName: admin.fullName, suspendedAt: now });
    } else {
      if (!before.departmentId && !before.assignedFolderId) return { ok: true, unchanged: true };
      Object.assign(after, { departmentId: null, departmentName: null, assignedFolderId: null, assignedFolderName: null });
      Object.assign(extra, { unassignedBy: admin.uid, unassignedByName: admin.fullName, unassignedAt: now });
    }
    const events = { delete: 'USER_DELETED', approve: 'USER_APPROVED', reject: 'USER_REJECTED', suspend: 'USER_SUSPENDED', reactivate: 'USER_REACTIVATED', assign: 'USER_FOLDER_ASSIGNED', unassign: 'USER_FOLDER_UNASSIGNED' };
    stage = 'user update and audit transaction';
    tx.update(targetRef, { ...after, ...extra });
    audit(tx, admin, events[action], { targetUid, targetUserName: target.fullName || null, targetUserEmail: target.email || null, departmentId: after.departmentId || before.departmentId, folderId: after.assignedFolderId || before.assignedFolderId, before, after });
    return { ok: true };
  });
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error('branchManageUser unexpected failure', { action, stage, code: err?.code, message: err?.message, stack: err?.stack });
    if (err?.code === 7 || err?.code === 'PERMISSION_DENIED' || err?.code === 'permission-denied') {
      fail('failed-precondition', 'Server permission error during ' + stage + '. Check the function runtime service account and Firebase logs.');
    }
    fail('internal', 'User management failed during ' + stage + '. Check branchManageUser Cloud Function logs.');
  }
});