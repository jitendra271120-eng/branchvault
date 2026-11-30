import React, { useEffect, useState, useCallback, useRef } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { signOut } from "firebase/auth";
import { collection, query, where, getCountFromServer } from "firebase/firestore";
import {
  Network, LayoutDashboard, Building2, Users, UserCheck, Folder,
  FolderOpen, Files, ShieldCheck, History, Trash2, Settings,
  LogOut, Bell, Menu, X, ChevronRight, RefreshCw, AlertCircle,
  HardDrive, Plus, Clock,
} from "lucide-react";
import { auth, db } from "../firebase";
import "./AdminDashboard.css";


const menuItems = [
  {
    name: "Dashboard",
    icon: LayoutDashboard,
    path: "/admin/dashboard",
    ready: true,
  },
  {
    name: "Visual Folder Tree",
    icon: Network,
    path: "/admin/folders",
    ready: true,
  },
  {
    name: "Departments",
    icon: Building2,
    path: "/admin/departments",
    ready: true,
  },
  {
    name: "Manage Users",
    icon: Users,
    path: "/admin/users",
    ready: true,
  },
  {
    name: "Pending Approvals",
    icon: UserCheck,
    path: "/admin/approvals",
    ready: true,
  },
  {
    name: "Documents",
    icon: Files,
    path: "/admin/documents",
    ready: true,
  },
  {
    name: "Folder Permissions",
    icon: ShieldCheck,
    path: "/admin/permissions",
    ready: true,
  },
//   {
//   name: "Grant Folder Access",
//   icon: ShieldCheck,
//   path: "/admin/permissions",
//   ready: true,
// },
  {
    name: "Activity Logs",
    icon: History,
    path: "/admin/activity-logs",
    ready: true,
  },
  {
    name: "Recycle Bin",
    icon: Trash2,
    path: "/admin/recycle-bin",
    ready: true,
  },
  {
    name: "Storage Management",
    icon: HardDrive,
    path: "/admin/storage",
    ready: true,
  },
  {
    name: "Settings",
    icon: Settings,
    path: "/admin/settings",
    ready: true,
  },
];


const initialStats = {
  totalUsers: null,
  approvedUsers: null,
  pendingUsers: null,
  totalDepartments: null,
  totalFolders: null,
  totalDocuments: null,
};

const statConfig = [
  { key: "totalUsers", title: "Total Users", icon: Users, color: "purple", description: "Registered accounts" },
  { key: "approvedUsers", title: "Approved Accounts", icon: ShieldCheck, color: "green", description: "Approved user accounts" },
  { key: "pendingUsers", title: "Pending Approvals", icon: UserCheck, color: "orange", description: "Awaiting administrator approval" },
  { key: "totalDepartments", title: "Departments", icon: Building2, color: "blue", description: "Registered departments" },
  { key: "totalFolders", title: "Total Folders", icon: Folder, color: "yellow", description: "Non-deleted repository folders" },
  { key: "totalDocuments", title: "Total Documents", icon: Files, color: "pink", description: "Document module not connected" },
];

const quickActions = [
  { title: "Add Department", icon: Building2, path: "/admin/departments", ready: true },
  { title: "Approve Users", icon: UserCheck, path: "/admin/approvals" },
  { title: "Create Folder", icon: Folder, path: "/admin/folders",  ready: true },
  { title: "View Activity Logs", icon: History, path: "/admin/activity-logs" },
];

const AdminDashboard = () => {
  const navigate = useNavigate();
  const { profile } = useOutletContext();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [stats, setStats] = useState(initialStats);
  const requestId = useRef(0);

  // Load each count independently: a failed query will not hide other counts.
  const fetchDashboard = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const usersRef = collection(db, "branch_users");
      const departmentsRef = collection(db, "branch_departments");
      const foldersRef = collection(db, "branch_folders");
      const queries = [
        [
  "totalUsers",
  query(
    usersRef,
    where("status", "in", [
      "pending",
      "approved",
      "rejected",
      "suspended"
    ])
  )
],
        ["approvedUsers", query(usersRef, where("status", "==", "approved"))],
        ["pendingUsers", query(usersRef, where("status", "==", "pending"))],
        ["totalDepartments", departmentsRef],
        ["totalFolders", query(foldersRef, where("isDeleted", "==", false))],
      ];
      const results = await Promise.allSettled(
        queries.map(([, ref]) => getCountFromServer(ref))
      );
      if (id !== requestId.current) return;
      const nextStats = { ...initialStats };
      const failed = [];
      let permissionDenied = false;
      results.forEach((result, index) => {
        const key = queries[index][0];
        if (result.status === "fulfilled") {
          const count = result.value.data().count;
          nextStats[key] = Number.isFinite(count) ? count : null;
        } else {
          console.error(`Dashboard count (${key}):`, result.reason);
          failed.push(statConfig.find((item) => item.key === key)?.title || key);
          if (result.reason?.code === "permission-denied") permissionDenied = true;
        }
      });
      setStats(nextStats);
      if (failed.length) {
        setError(`Unable to load: ${failed.join(", ")}. ${permissionDenied ? "Check Firestore admin read permissions." : "Please refresh the dashboard."}`);
      }
    } catch (err) {
      if (id !== requestId.current) return;
      console.error("Dashboard error:", err);
      setStats({ ...initialStats });
      setError("Unable to load dashboard statistics. Please try again.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
    return () => { requestId.current += 1; };
  }, [fetchDashboard]);

  const handleLogout = async () => {
    if (logoutLoading) return;
    setLogoutLoading(true);
    try {
      await signOut(auth);
      navigate("/login", { replace: true });
    } catch (err) {
      console.error("Logout error:", err);
      setError("Logout failed. Please try again.");
    } finally {
      setLogoutLoading(false);
    }
  };

  const handleNavigation = (item) => {
    if (!item.ready) return;
    setSidebarOpen(false);
    navigate(item.path);
  };

  const adminName = profile?.fullName?.trim() || "Administrator";
  const initials = adminName.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();

  return (
    <div className="bva-layout">
      {sidebarOpen && <div className="bva-overlay" onClick={() => setSidebarOpen(false)} />}
      <aside className={`bva-sidebar ${sidebarOpen ? "bva-sidebar-open" : ""}`}>
        <div className="bva-brand">
          <div className="bva-brand-icon"><Network size={26} /></div>
          <div><h2>BranchVault</h2><span>ADMINISTRATOR PANEL</span></div>
          <button type="button" className="bva-mobile-close" onClick={() => setSidebarOpen(false)} aria-label="Close sidebar"><X size={22} /></button>
        </div>
        <div className="bva-sidebar-profile">
          <div className="bva-avatar">{initials}</div>
          <div className="bva-profile-details"><strong>{adminName}</strong><span>Administrator</span></div>
          <ShieldCheck size={17} />
        </div>
        <div className="bva-menu-heading">WORKSPACE</div>
        <nav className="bva-menu" aria-label="Administrator navigation">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const active = item.path === "/admin/dashboard";
            return (
              <button type="button" key={item.name} className={`bva-menu-item ${active ? "bva-active" : ""}`}
                onClick={() => handleNavigation(item)} disabled={!item.ready}
                aria-current={active ? "page" : undefined} title={item.ready ? item.name : "Module coming soon"}>
                <Icon size={19} /><span>{item.name}</span>{active && <ChevronRight size={15} />}
              </button>
            );
          })}
        </nav>
        <div className="bva-sidebar-footer">
          <button type="button" className="bva-logout-btn" onClick={handleLogout} disabled={logoutLoading}>
            <LogOut size={19} />{logoutLoading ? "Signing out..." : "Logout"}
          </button>
          <small>BranchVault © {new Date().getFullYear()}</small>
        </div>
      </aside>
      <div className="bva-workspace">
        <header className="bva-header">
          <div className="bva-header-left">
            <button type="button" className="bva-menu-toggle" onClick={() => setSidebarOpen(true)} aria-label="Open sidebar" aria-expanded={sidebarOpen}><Menu size={24} /></button>
            <span>Workspace</span><ChevronRight size={15} /><strong>Dashboard</strong>
          </div>
          <div className="bva-header-right">
            <button type="button" className="bva-icon-btn" title="Notifications module coming soon" aria-label="Notifications" disabled><Bell size={21} /></button>
            <div className="bva-header-divider" />
            <div className="bva-header-profile">
              <div className="bva-header-avatar">{initials}</div>
              <div><strong>{adminName}</strong><small>Administrator</small></div>
            </div>
          </div>
        </header>
        <main className="bva-content">
          <div className="bva-page-heading">
            <div><span className="bva-eyebrow">ADMIN OVERVIEW</span><h1>Welcome, {adminName}</h1><p>Manage your departments, users, folders and institutional documents.</p></div>
            <button type="button" className="bva-refresh-btn" onClick={fetchDashboard} disabled={loading}>
              <RefreshCw size={17} className={loading ? "bva-spin" : ""} />{loading ? "Loading Dashboard..." : "Refresh Dashboard"}
            </button>
          </div>
          {error && <div className="bva-error" role="alert"><AlertCircle size={20} /><span>{error}</span></div>}
          <section className="bva-stats-grid" aria-busy={loading}>
            {statConfig.map((item) => {
              const Icon = item.icon;
              const value = stats[item.key];
              return (
                <article className="bva-stat-card" key={item.key}>
                  <div className={`bva-stat-icon bva-${item.color}`}><Icon size={23} /></div>
                  <span className="bva-stat-title">{item.title}</span>
                  <h2>{Number.isFinite(value) ? value.toLocaleString("en-IN") : "—"}</h2>
                  <p>{item.description}</p>
                </article>
              );
            })}
          </section>
          <section className="bva-panel">
            <div className="bva-panel-header">
              <div className="bva-panel-title"><Network size={23} /><div><h2>Central Repository</h2><p>Visual department folder hierarchy</p></div></div>
              <button type="button" className="bva-primary-btn" onClick={() => navigate("/admin/departments")}><Plus size={18} />Add Department</button>
            </div>
            <div className="bva-tree-area">
              <div className="bva-root-folder"><FolderOpen size={85} fill="#FFD36B" color="#D99A20" strokeWidth={1.4} /><h3>ROOT REPOSITORY</h3><span>Central Document Repository</span></div>
              <div className="bva-root-line" />
              <div className="bva-empty-tree">
                <Building2 size={30} /><strong>Department Management</strong>
                <p>{Number.isFinite(stats.totalDepartments) ? `${stats.totalDepartments.toLocaleString("en-IN")} registered departments. ` : ""}Manage department folders from the Departments page. The full visual folder tree will be connected in a later module.</p>
                <button type="button" className="bva-primary-btn" style={{ margin: "14px auto 0" }} onClick={() => navigate("/admin/departments")}>View Departments <ChevronRight size={16} /></button>
              </div>
            </div>
          </section>
          <div className="bva-bottom-grid">
            <section className="bva-panel">
              <div className="bva-panel-header"><div className="bva-panel-title"><LayoutDashboard size={22} /><h2>Quick Actions</h2></div></div>
              <div className="bva-quick-actions">
                {quickActions.map((item) => {
                  const Icon = item.icon;
                  return <button type="button" className="bva-quick-action" key={item.title} title={item.ready ? item.title : "Module coming soon"} disabled={!item.ready} onClick={() => handleNavigation(item)}><Icon size={24} /><span>{item.title}</span></button>;
                })}
              </div>
            </section>
            <section className="bva-panel">
              <div className="bva-panel-header"><div className="bva-panel-title"><History size={22} /><h2>Recent Activity</h2></div></div>
              <div className="bva-activity-empty"><div className="bva-activity-icon"><Clock size={30} /></div><h3>Activity tracking</h3><p>Folder creation, document uploads, deletion records and user activities will appear here after the audit display module is connected.</p></div>
            </section>
          </div>
          <footer className="bva-footer">BranchVault — Department Document Management System</footer>
        </main>
      </div>
    </div>
  );
};

export default AdminDashboard;