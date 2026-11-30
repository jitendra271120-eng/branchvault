import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Register from './pages/Register';
import Login from './pages/Login';
import ProtectedRoute from './components/ProtectedRoute';
import AdminDashboard from './pages/AdminDashboard';
import ManageDepartments from './pages/ManageDepartments';
import ManageUsers from './pages/ManageUsers';
import PendingApprovals from './pages/PendingApprovals';
import FolderPermissions from './pages/FolderPermissions';
import UserDashboard from './pages/UserDashboard';
import VisualFolderTree from './pages/VisualFolderTree';
import ManageDocuments from './pages/ManageDocuments';
import ActivityLogs from './pages/ActivityLogs';
import RecycleBin from "./pages/RecycleBin";
import StorageManagement from "./pages/StorageManagement";
import Settings from "./pages/Settings";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="/register" element={<Register />} />
        <Route path="/login" element={<Login />} />
        <Route element={<ProtectedRoute allowedRoles={['admin']} />}>
          <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="/admin/dashboard" element={<AdminDashboard />} />
          <Route path="/admin/folders" element={<VisualFolderTree />} />
          <Route path="/admin/documents" element={<ManageDocuments />} />
          <Route path="/admin/activity-logs" element={<ActivityLogs />} />
          <Route path="/admin/departments" element={<ManageDepartments />} />
          <Route path="/admin/users" element={<ManageUsers />} />
          <Route path="/admin/approvals" element={<PendingApprovals />} />
          <Route path="/admin/pending-approvals" element={<Navigate to="/admin/approvals" replace />} />
          <Route path="/admin/permissions" element={<FolderPermissions />} />
          <Route
            path="/admin/recycle-bin"
            element={<RecycleBin />}
          />
          <Route
            path="/admin/storage"
            element={<StorageManagement />}
          />
          <Route
            path="/admin/settings"
            element={<Settings />}
          />
        </Route>
        <Route element={<ProtectedRoute allowedRoles={['user']} />}>
          <Route path="/user" element={<Navigate to="/user/dashboard" replace />} />
          <Route path="/user/dashboard" element={<UserDashboard />} />
        </Route>
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
