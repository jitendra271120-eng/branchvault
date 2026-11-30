
export const text = value =>
  value == null ? '' : String(value);

// =============================================
// ACTION LABEL
// =============================================

export const actionLabel = value =>
  text(value || 'Unknown action')
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());

// =============================================
// ACTIVITY CATEGORY
// =============================================

export function category(log) {
  const action = text(log.action);

  if (action.startsWith('FOLDER_PERMISSION_'))
    return 'Permissions';

  if (action.startsWith('DEPARTMENT_'))
    return 'Departments';

  if (action.startsWith('DOCUMENT_'))
    return 'Documents';

  if (action.startsWith('FOLDER_'))
    return 'Folders';

  if (action.startsWith('USER_'))
    return 'Users';

  return 'Other';
}

// =============================================
// DATE AND TIME FORMATTING
// =============================================

export function dateValue(value) {
  const d =
    value?.toDate?.() ??
    (value instanceof Date ? value : null);

  return d instanceof Date &&
    Number.isFinite(d.getTime())
    ? d
    : null;
}

export function dateKey(value) {
  const d = dateValue(value);

  if (!d) return '';

  return `${d.getFullYear()}-${String(
    d.getMonth() + 1
  ).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export const displayDate = value =>
  dateValue(value)?.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }) || '—';

// =============================================
// ACTOR AND TARGET INFORMATION
// =============================================

export const actorName = log =>
  log.performedByName ||
  log.performedByEmail ||
  log.performedBy ||
  'Unknown actor';

export const targetName = log =>
  log.fileName ||
  log.targetUserName ||
  log.folderName ||
  log.departmentName ||
  log.targetUserEmail ||
  log.documentId ||
  log.targetUid ||
  log.folderId ||
  log.departmentId ||
  '—';

// =============================================
// SEARCH AND FILTER ACTIVITY LOGS
// =============================================

export function filterLogs(logs, filters) {
  const term = text(filters.search)
    .trim()
    .toLowerCase();

  return logs.filter(log => {
    const day = dateKey(log.timestamp);

    // Category filter
    if (
      filters.category !== 'all' &&
      category(log) !== filters.category
    ) {
      return false;
    }

    // Action filter
    if (
      filters.action !== 'all' &&
      log.action !== filters.action
    ) {
      return false;
    }

    // Department filter
    if (
      filters.department !== 'all' &&
      (
        filters.department === 'none'
          ? !!log.departmentId
          : log.departmentId !== filters.department
      )
    ) {
      return false;
    }

    // User role filter
    if (
      filters.role !== 'all' &&
      log.performedByRole !== filters.role
    ) {
      return false;
    }

    // Date range filter
    if ((filters.from || filters.to) && !day) {
      return false;
    }

    if (filters.from && day < filters.from) {
      return false;
    }

    if (filters.to && day > filters.to) {
      return false;
    }

    // Search all relevant activity fields
    return (
      !term ||
      [
        log.id,
        log.action,
        actionLabel(log.action),
        actorName(log),
        log.performedBy,
        log.performedByEmail,
        log.targetUid,
        log.targetUserName,
        log.targetUserEmail,
        log.fileName,
        log.documentId,
        log.folderName,
        log.folderId,
        log.folderPath,
        log.departmentId,
        log.departmentCode,
        log.departmentName,
        JSON.stringify(log.before ?? null),
        JSON.stringify(log.after ?? null),
      ]
        .map(text)
        .join(' ')
        .toLowerCase()
        .includes(term)
    );
  });
}

// =============================================
// SAFE CSV CELL FORMATTING
// =============================================

// Prevent spreadsheet formula injection
// from user-controlled audit fields.

export function csvCell(value) {
  let s = text(value);

  if (
    /^[\s\u0000-\u001f\ufeff]*[=+\-@]/u.test(s) ||
    /^[\t\r\n]/.test(s)
  ) {
    s = "'" + s;
  }

  return '"' + s.replace(/"/g, '""') + '"';
}

// =============================================
// EXPORT ACTIVITY LOGS TO CSV
// =============================================

export function buildCsv(logs) {
  const columns = [
    'Log ID',
    'Timestamp (UTC)',
    'Local time',
    'Action',
    'Category',
    'Performed by',
    'Actor UID',
    'Actor email',
    'Role',
    'Department ID',
    'Target',
    'Target UID',
    'Target email',
    'Folder ID',
    'Folder path',
    'Document ID',
    'Before',
    'After',
  ];

  const rows = logs.map(l => [
    l.id,
    dateValue(l.timestamp)?.toISOString(),
    displayDate(l.timestamp),
    l.action,
    category(l),
    actorName(l),
    l.performedBy,
    l.performedByEmail,
    l.performedByRole,
    l.departmentId,
    targetName(l),
    l.targetUid,
    l.targetUserEmail,
    l.folderId,
    l.folderPath,
    l.documentId,
    JSON.stringify(l.before ?? null),
    JSON.stringify(l.after ?? null),
  ]);

  return (
    '\ufeff' +
    [columns, ...rows]
      .map(row => row.map(csvCell).join(','))
      .join('\r\n')
  );
}
