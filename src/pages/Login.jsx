
import React, { useState, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";

import {
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  signOut,
} from "firebase/auth";

import {
  doc,
  getDocFromServer,
} from "firebase/firestore";

import {
  Network,
  Folder,
  FolderOpen,
  ShieldCheck,
  Mail,
  LockKeyhole,
  Eye,
  EyeOff,
  ArrowRight,
  LoaderCircle,
  AlertCircle,
  CheckCircle2,
  LogIn,
  History,
  Users,
} from "lucide-react";

import { auth, db } from "../firebase";
import "./Login.css";

const Login = () => {
  const navigate = useNavigate();
  const actionLock = useRef(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [canResend, setCanResend] = useState(false);

  // Clear messages when input changes
  const clearMessages = () => {
    setError("");
    setMessage("");
    setCanResend(false);
  };

  // Login and email verification
  const handleLogin = async (e, resend = false) => {
    e.preventDefault();

    if (actionLock.current) return;

    setError("");
    setMessage("");
    setCanResend(false);

    if (!email.trim() || !password) {
      setError("Please enter your email and password.");
      return;
    }

    actionLock.current = true;
    setLoading(true);

    let user = null;
    let allowSession = false;

    try {
      // STEP 1: Firebase Authentication
      const userCredential =
        await signInWithEmailAndPassword(
          auth,
          email.trim().toLowerCase(),
          password
        );

      user = userCredential.user;

      // Refresh verification status
      await user.reload();
      await user.getIdToken(true);

      // STEP 2: Check email verification
      if (!user.emailVerified) {
        setCanResend(true);

        if (resend) {
          await sendEmailVerification(user);

          setMessage(
            "Verification link sent. Please check your inbox and spam folder."
          );
        } else {
          setError(
            "Your email is not verified. Please verify your email before logging in."
          );
        }

        return;
      }

      // STEP 3: Fetch user profile from the canonical collection
      const userRef = doc(db, "branch_users", user.uid);
      const userSnapshot = await getDocFromServer(userRef);

      console.log("Firestore Project:", db.app.options.projectId);
      console.log("Collection Path:", userRef.path);
      console.log("Profile Exists:", userSnapshot.exists());

      if (!userSnapshot.exists()) {
        setError(
          "Profile not found in branch_users. Please ask the administrator to check or migrate your registration record."
        );
        return;
      }

      const userData = userSnapshot.data();

      // STEP 4: Check account status
      if (userData.status === "pending") {
        setError(
          "Your account is pending administrator approval. Please contact your administrator."
        );
        return;
      }

      if (userData.status === "rejected") {
        setError(
          "Your registration has been rejected. Please contact the administrator."
        );
        return;
      }

      if (userData.status === "suspended") {
        setError(
          "Your account has been suspended. Please contact the administrator."
        );
        return;
      }

      if (userData.status !== "approved") {
        setError("Your account is not active.");
        return;
      }

      // STEP 5: Admin login
      if (userData.role === "admin") {
        allowSession = true;

        navigate("/admin/dashboard", {
          replace: true,
        });

        return;
      }

      // STEP 6: Department user login
      if (userData.role === "user") {
        if (
          !userData.departmentId ||
          !userData.assignedFolderId
        ) {
          setError(
            "No department folder has been assigned to your account. Please contact the administrator."
          );

          return;
        }

        allowSession = true;

        navigate("/user/dashboard", {
          replace: true,
        });

        return;
      }

      setError("Invalid account role.");

    } catch (err) {
      console.error("Login error:", err);

      switch (err.code) {
        case "auth/invalid-credential":
        case "auth/user-not-found":
        case "auth/wrong-password":
          setError("Incorrect email or password.");
          break;

        case "auth/invalid-email":
          setError("Please enter a valid email address.");
          break;

        case "auth/user-disabled":
          setError("Your account has been disabled.");
          break;

        case "auth/too-many-requests":
          setError(
            "Too many attempts. Please try again later."
          );
          break;

        case "auth/network-request-failed":
          setError(
            "Network error. Please check your internet connection."
          );
          break;

        case "permission-denied":
          setError(
            "Unable to access your profile. Please contact the administrator."
          );
          break;

        default:
          setError(
            "Unable to complete your request. Please try again."
          );
      }

    } finally {
      // Sign out users who are not authorized
      if (user && !allowSession) {
        try {
          await signOut(auth);
        } catch (err) {
          console.error("Sign-out error:", err);

          setError(
            "Unable to close your session. Please close this page if using a shared device."
          );
        }
      }

      setLoading(false);
      actionLock.current = false;
    }
  };

  // Forgot Password
  const handleForgotPassword = async () => {
    if (actionLock.current) return;

    clearMessages();

    const cleanEmail = email.trim().toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError(
        "Please enter a valid registered email address first."
      );
      return;
    }

    actionLock.current = true;
    setLoading(true);

    const resetMessage =
      "If an account exists for this email, a password reset link will be sent. Please check your inbox and spam folder.";

    try {
      await sendPasswordResetEmail(auth, cleanEmail);

      setMessage(resetMessage);

    } catch (err) {
      console.error("Password reset error:", err);

      if (err.code === "auth/user-not-found") {
        setMessage(resetMessage);

      } else if (
        err.code === "auth/too-many-requests"
      ) {
        setError(
          "Too many requests. Please try again later."
        );

      } else {
        setError(
          "Unable to send the password reset link. Please try again."
        );
      }

    } finally {
      setLoading(false);
      actionLock.current = false;
    }
  };

  return (
    <main className="bvl-page">

      {/* LEFT BRAND SECTION */}
      <section className="bvl-brand">

        <div className="bvl-logo">

          <div className="bvl-logo-icon">
            <Network size={28} />
          </div>

          <div>
            <h2>BranchVault</h2>
            <span>Document Management System</span>
          </div>

        </div>

        <div className="bvl-brand-content">

          <div className="bvl-tag">
            CENTRAL DOCUMENT REPOSITORY
          </div>

          <h1>
            Your Documents.
            <br />
            <span>One Secure Place.</span>
          </h1>

          <p>
            Access your departmental documents,
            manage folders and collaborate securely
            through a centralized repository.
          </p>

          {/* VISUAL FOLDER TREE */}
          <div className="bvl-tree">

            <div className="bvl-root">
              <FolderOpen
                size={62}
                fill="#FFD36B"
                color="#D99A20"
              />

              <strong>Root Repository</strong>
            </div>

            <div className="bvl-tree-line"></div>

            <div className="bvl-branches">

              {["Department A", "Department B", "Department C"].map(
                (department) => (
                  <div
                    className="bvl-branch"
                    key={department}
                  >
                    <div className="bvl-branch-line"></div>

                    <Folder
                      size={43}
                      fill="#FFD36B"
                      color="#D99A20"
                    />

                    <strong>{department}</strong>
                  </div>
                )
              )}

            </div>

          </div>

          <div className="bvl-features">

            <div>
              <ShieldCheck size={21} />
              Secure department access
            </div>

            <div>
              <Users size={21} />
              Centralized collaboration
            </div>

            <div>
              <History size={21} />
              Complete activity tracking
            </div>

          </div>

        </div>

        <footer className="bvl-footer">
          © {new Date().getFullYear()} BranchVault.
          All rights reserved.
        </footer>

      </section>

      {/* RIGHT LOGIN SECTION */}
      <section className="bvl-form-section">

        <div className="bvl-form-wrapper">

          <div className="bvl-form-icon">
            <LogIn size={29} />
          </div>

          <div className="bvl-welcome-tag">
            WELCOME BACK
          </div>

          <h2>Sign in to BranchVault</h2>

          <p className="bvl-description">
            Enter your credentials to access your
            assigned departmental repository.
          </p>

          {/* ERROR MESSAGE */}
          {error && (
            <div className="bvl-error" role="alert">
              <AlertCircle size={20} />
              <span>{error}</span>
            </div>
          )}

          {/* SUCCESS MESSAGE */}
          {message && (
            <div className="bvl-success" role="status">
              <CheckCircle2 size={20} />
              <span>{message}</span>
            </div>
          )}

          <form onSubmit={handleLogin}>

            {/* EMAIL FIELD */}
            <div className="bvl-form-group">

              <label htmlFor="loginEmail">
                Email Address
              </label>

              <div className="bvl-input-wrapper">

                <Mail size={19} className="bvl-input-icon" />

                <input
                  id="loginEmail"
                  type="email"
                  placeholder="Enter your email address"
                  value={email}
                  autoComplete="email"
                  disabled={loading}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearMessages();
                  }}
                  required
                />

              </div>

            </div>

            {/* PASSWORD FIELD */}
            <div className="bvl-form-group">

              <label htmlFor="loginPassword">
                Password
              </label>

              <div className="bvl-input-wrapper">

                <LockKeyhole
                  size={19}
                  className="bvl-input-icon"
                />

                <input
                  id="loginPassword"
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  value={password}
                  autoComplete="current-password"
                  disabled={loading}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    clearMessages();
                  }}
                  required
                />

                <button
                  type="button"
                  className="bvl-password-toggle"
                  aria-label={
                    showPassword
                      ? "Hide password"
                      : "Show password"
                  }
                  onClick={() =>
                    setShowPassword(!showPassword)
                  }
                >
                  {showPassword ? (
                    <EyeOff size={19} />
                  ) : (
                    <Eye size={19} />
                  )}
                </button>

              </div>

            </div>

            {/* FORGOT PASSWORD */}
            <div className="bvl-forgot-row">

              <button
                type="button"
                className="bvl-text-btn"
                onClick={handleForgotPassword}
                disabled={loading}
              >
                Forgot Password?
              </button>

            </div>

            {/* LOGIN BUTTON */}
            <button
              type="submit"
              className="bvl-submit-btn"
              disabled={loading}
            >
              {loading ? (
                <>
                  <LoaderCircle
                    size={21}
                    className="bvl-spinner"
                  />
                  Please wait...
                </>
              ) : (
                <>
                  Sign In
                  <ArrowRight size={21} />
                </>
              )}
            </button>

            {/* RESEND VERIFICATION */}
            {canResend && (
              <button
                type="button"
                className="bvl-resend-btn"
                disabled={loading}
                onClick={(e) =>
                  handleLogin(e, true)
                }
              >
                <Mail size={18} />
                Resend Verification Email
              </button>
            )}

          </form>

          {/* REGISTER LINK */}
          <div className="bvl-register-link">
            Don't have an account?{" "}
            <Link to="/register">
              Create Account
            </Link>
          </div>

          {/* SECURITY NOTICE */}
          <div className="bvl-security-notice">

            <ShieldCheck size={25} />

            <div>
              <strong>Protected Repository</strong>

              <p>
                Access is restricted to approved users
                and their assigned departmental folders.
              </p>
            </div>

          </div>

          <div className="bvl-secure-footer">
            <LockKeyhole size={13} />
            Secure authentication powered by Firebase
          </div>

        </div>

      </section>

    </main>
  );
};

export default Login;