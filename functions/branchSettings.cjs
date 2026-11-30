const { onCall } = require('firebase-functions/v2/https');
const c = require('./branchRepositoryCommon.cjs');
const p = require('./branchSettingsPolicy.cjs');
const profile = a => ({fullName:a.fullName,email:a.email,uid:a.uid,role:a.role,mobile:a.mobile || ''});
exports.branchManageSettings = onCall(c.options, async request => {
  const data=request.data || {};
  if (!['get','save','profile'].includes(data.action)) c.fail('invalid-argument','Unknown settings action.');
  return c.db.runTransaction(async tx=>{
    const a=await c.actor(tx,request);
    if (a.role !== 'admin') c.fail('permission-denied','Administrator access required.');
    const before=await p.read(tx);
    if (data.action==='get') return {config:before,profile:profile(a),supportedExtensions:p.EXTENSIONS};
    if (data.action==='save') {
      const config=p.validate(data.config);
      if (data.revision!==before.revision) c.fail('aborted','Settings changed. Refresh before saving again.');
      const after={...config,revision:before.revision+1};
      tx.set(p.ref,{...after,...c.updated(a)});
      c.audit(tx,a,'SETTINGS_UPDATED',{before,after});
      return {config:after,profile:profile(a),supportedExtensions:p.EXTENSIONS};
    }
    const fullName=typeof data.fullName==='string'?data.fullName.trim().normalize('NFC'):'';
    const mobile=typeof data.mobile==='string'?data.mobile.trim():'';
    if (!fullName || fullName.length>100 || /[\x00-\x1f\x7f]/.test(fullName) || (mobile && !/^[0-9]{10}$/.test(mobile))) c.fail('invalid-argument','Enter a valid name and optional 10-digit mobile number.');
    const old={fullName:a.fullName,mobile:a.mobile||''};
    const after={fullName,mobile};
    tx.update(c.users.doc(a.uid),{...after,...c.updated(a)});
    c.audit(tx,a,'USER_ADMIN_PROFILE_UPDATED',{targetUid:a.uid,targetUserName:fullName,before:old,after});
    return {config:before,profile:profile({...a,...after}),supportedExtensions:p.EXTENSIONS};
  });
});
// Public preflight exposes only whether new BranchVault profile registration is open.
// Firestore rules independently enforce it when creating the profile.
exports.branchRegistrationStatus = onCall({...c.options,maxInstances:3}, async () => {
  const config=p.readSnapshot(await p.ref.get());
  return {registrationOpen:config.registrationOpen};
});
