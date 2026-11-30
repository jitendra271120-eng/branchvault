
import { useEffect, useState } from "react";

import {
  Navigate,
  Outlet,
} from "react-router-dom";

import {
  onIdTokenChanged,
  signOut,
} from "firebase/auth";

import {
  doc,
  onSnapshot,
} from "firebase/firestore";

import { auth, db } from "../firebase";

const ProtectedRoute = ({ allowedRoles = [] }) => {
  const [session, setSession] = useState({
    loading: true,
    user: null,
    profile: null,
    error: "",
  });

  const [logoutError, setLogoutError] = useState("");

  useEffect(() => {
    let unsubscribeProfile = null;
    let active = true;
    let generation = 0;

    const unsubscribeAuth = onIdTokenChanged(
      auth,
      (user) => {
        if (!active) return;

        const currentGeneration = ++generation;

        if (unsubscribeProfile) {
          unsubscribeProfile();
          unsubscribeProfile = null;
        }

        if (!user) {
          setSession({
            loading: false,
            user: null,
            profile: null,
            error: "",
          });

          return;
        }

        setSession({
          loading: true,
          user,
          profile: null,
          error: "",
        });

        if (!user.emailVerified) {
          setSession({
            loading: false,
            user,
            profile: null,
            error: "Please verify your email address.",
          });

          return;
        }

        const userRef = doc(
          db,
          "branch_users",
          user.uid
        );

        // Listen for account and permission changes
        unsubscribeProfile = onSnapshot(
          userRef,
          { includeMetadataChanges: true },

          (snapshot) => {
            if (
              !active ||
              currentGeneration !== generation
            ) return;

            // Do not grant access using cached permissions
            if (
              snapshot.metadata.fromCache ||
              snapshot.metadata.hasPendingWrites
            ) {
              setSession({
                loading: false,
                user,
                profile: null,
                error:
                  "Unable to verify current permissions. Connecting to server...",
              });

              return;
            }

            if (!snapshot.exists()) {
              setSession({
                loading: false,
                user,
                profile: null,
                error: "User profile not found.",
              });

              return;
            }

            setSession({
              loading: false,
              user,
              profile: snapshot.data(),
              error: "",
            });
          },

          (error) => {
            if (
              !active ||
              currentGeneration !== generation
            ) return;

            console.error(error);

            setSession({
              loading: false,
              user,
              profile: null,
              error: "Unable to verify account permissions.",
            });
          }
        );
      }
    );

    return () => {
      active = false;
      generation++;

      unsubscribeAuth();

      if (unsubscribeProfile) {
        unsubscribeProfile();
      }
    };
  }, []);

  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      setLogoutError("Unable to sign out. Please retry.");
    }
  };

  if (session.loading) {
    return (
      <div style={styles.container}>
        <div style={styles.card}>
          <h2 style={{ color: "#8054c9" }}>
            BranchVault
          </h2>

          <p>Verifying your account...</p>
        </div>
      </div>
    );
  }

  if (!session.user) {
    return <Navigate to="/login" replace />;
  }

  const { profile } = session;

  let accessError = session.error;

  if (!accessError) {
    if (!profile) {
      accessError = "User profile not found.";
    } else if (profile.status !== "approved") {
      accessError =
        "Your account is not approved or active.";
    } else if (
      !["admin", "user"].includes(profile.role)
    ) {
      accessError = "Invalid account role.";
    } else if (
      profile.role === "user" &&
      (!profile.departmentId || !profile.assignedFolderId)
    ) {
      accessError =
        "No department folder has been assigned.";
    }
  }

  if (accessError) {
    return (
      <div style={styles.container}>
        <div style={styles.card}>
          <h2 style={{ color: "#8054c9" }}>
            Access Restricted
          </h2>

          <p>{accessError}</p>

          {logoutError && (
            <p role="alert">{logoutError}</p>
          )}

          <button
            style={styles.button}
            onClick={handleLogout}
          >
            Back to Login
          </button>
        </div>
      </div>
    );
  }

  // Prevent unauthorized role access
  if (
    allowedRoles.length > 0 &&
    !allowedRoles.includes(profile.role)
  ) {
    return (
      <Navigate
        to={
          profile.role === "admin"
            ? "/admin/dashboard"
            : "/user/dashboard"
        }
        replace
      />
    );
  }

  return (
    <Outlet
      context={{
        user: session.user,
        profile,
      }}
    />
  );
};

const styles = {
  container: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#f8f7fc",
    fontFamily: 'Inter, "Segoe UI", sans-serif',
  },

  card: {
    padding: "35px",
    textAlign: "center",
    background: "#ffffff",
    borderRadius: "16px",
    border: "1px solid #e9e4f1",
    maxWidth: "440px",
    margin: "20px",
  },

  button: {
    background: "#8054c9",
    color: "#ffffff",
    border: "none",
    padding: "12px 24px",
    borderRadius: "8px",
    cursor: "pointer",
  },
};

export default ProtectedRoute;
