
const validId = (v) =>
  typeof v === "string" &&
  /^[A-Za-z0-9_-]{1,128}$/.test(v);

const byName = (a, b) =>
  String(a.folderName || a.id).localeCompare(
    String(b.folderName || b.id),
    undefined,
    { numeric: true }
  );

// =============================================
// BUILD COMPLETE FOLDER TREE
// =============================================

export function buildTree(departments, folders) {
  // Exclude deleted folders
  const live = folders.filter(
    (f) => f.isDeleted === false
  );

  const lookup = new Map(
    live
      .filter((f) => validId(f.id))
      .map((f) => [f.id, f])
  );

  const children = new Map();

  // Group folders according to their parent ID
  for (const f of lookup.values()) {
    if (!children.has(f.parentId)) {
      children.set(f.parentId, []);
    }

    children.get(f.parentId).push(f);
  }

  // Sort folders alphabetically
  for (const list of children.values()) {
    list.sort(byName);
  }

  const nodes = new Map();
  const roots = [];

  // Sort departments alphabetically
  const sortedDepartments = [...departments].sort(
    (a, b) =>
      String(a.departmentCode || a.id).localeCompare(
        String(b.departmentCode || b.id)
      )
  );

  for (const dep of sortedDepartments) {
    const root = lookup.get(dep.rootFolderId);

    // Validate department root folder
    if (
      !validId(dep.id) ||
      !root ||
      root.type !== "department" ||
      root.parentId !== "root" ||
      root.departmentId !== dep.id ||
      nodes.has(root.id)
    ) {
      continue;
    }

    // Recursively build nested folders
    function visit(f, depth, parentPath) {
      // Prevent circular references and excessive depth
      if (nodes.has(f.id) || depth >= 100) {
        return null;
      }

      const n = {
        ...f,

        department: dep,

        depth,

        path: [
          ...parentPath,
          f.folderName || f.id,
        ],

        children: [],
      };

      nodes.set(n.id, n);

      // Process child folders
      for (const child of children.get(f.id) || []) {
        // Prevent invalid cross-department hierarchy
        if (
          child.type !== "folder" ||
          child.departmentId !== dep.id
        ) {
          continue;
        }

        const next = visit(
          child,
          depth + 1,
          n.path
        );

        if (next) {
          n.children.push(next);
        }
      }

      return n;
    }

    roots.push(visit(root, 0, []));
  }

  return {
    roots,

    nodes,

    unlinked: live.length - nodes.size,

    missingRoots: departments.length - roots.length,
  };
}

// =============================================
// SEARCH AND FILTER FOLDER TREE
// =============================================

export function filterTree(tree, search, status) {
  const term = search.trim().toLocaleLowerCase();

  const matchIds = new Set();
  const shown = new Set();

  // Recursively search folder hierarchy
  function visit(n) {
    const own =
      !term ||
      [
        n.folderName,
        n.department.departmentCode,
        n.department.departmentName,
        n.createdByName,
        n.updatedByName,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase()
        .includes(term);

    if (own) {
      matchIds.add(n.id);
    }

    const kids = n.children
      .map(visit)
      .filter(Boolean);

    // Hide folders that do not match the search
    // and do not contain matching subfolders
    if (!own && !kids.length) {
      return null;
    }

    shown.add(n.id);

    return {
      ...n,
      children: kids,
    };
  }

  // Filter departments according to status
  const roots = tree.roots
    .filter(
      (n) =>
        status === "all" ||
        n.department.status === status
    )
    .map(visit)
    .filter(Boolean);

  return {
    roots,
    shown,
    matchIds,
  };
}
