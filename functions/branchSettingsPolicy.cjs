const c = require('./branchRepositoryCommon.cjs');
const EXTENSIONS = Object.freeze(['pdf','doc','docx','xls','xlsx','ppt','pptx','txt','csv','png','jpg','jpeg','webp','gif','zip','odt','ods','odp']);
const ref = c.db.collection('branch_settings').doc('repository');
const defaults = () => ({registrationOpen:true, uploadsEnabled:true, maxUploadMiB:10, allowedExtensions:[...EXTENSIONS], revision:0});
function validate(data) {
  if (!data || typeof data.registrationOpen !== 'boolean' || typeof data.uploadsEnabled !== 'boolean' || !Number.isInteger(data.maxUploadMiB) || data.maxUploadMiB < 1 || data.maxUploadMiB > 10 || !Array.isArray(data.allowedExtensions) || !data.allowedExtensions.length || data.allowedExtensions.length > EXTENSIONS.length || data.allowedExtensions.some(e=>!EXTENSIONS.includes(e)) || new Set(data.allowedExtensions).size !== data.allowedExtensions.length) {
    c.fail('invalid-argument','Choose a 1–10 MiB upload limit and at least one supported extension.');
  }
  return {registrationOpen:data.registrationOpen,uploadsEnabled:data.uploadsEnabled,maxUploadMiB:data.maxUploadMiB,allowedExtensions:EXTENSIONS.filter(e=>data.allowedExtensions.includes(e))};
}
function readSnapshot(snap) {
  if (!snap.exists) return defaults();
  const raw=snap.data();
  const config=validate(raw);
  if (!Number.isSafeInteger(raw.revision) || raw.revision < 1) c.fail('failed-precondition','Invalid settings revision. Contact an administrator.');
  return {...config,revision:raw.revision};
}
async function read(tx) { return readSnapshot(await tx.get(ref)); }
async function enforceUpload(tx, fileName, size) {
  const policy=await read(tx);
  if (!policy.uploadsEnabled) c.fail('failed-precondition','New uploads are paused by the administrator.');
  if (size > policy.maxUploadMiB*1024*1024) c.fail('invalid-argument',`The current upload limit is ${policy.maxUploadMiB} MiB per file.`);
  const ext=fileName.includes('.')?fileName.split('.').pop().toLowerCase():'';
  if (!policy.allowedExtensions.includes(ext)) c.fail('invalid-argument','This file extension is disabled by the administrator.');
}
module.exports={EXTENSIONS,ref,defaults,validate,readSnapshot,read,enforceUpload};
