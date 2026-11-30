
import React, { useState, useRef } from "react";
import { Link } from "react-router-dom";
import { getFunctions, httpsCallable } from "firebase/functions";

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  signOut,
} from "firebase/auth";

import {
  doc,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";

import {
  Network,
  Folder,
  FolderOpen,
  ShieldCheck,
  Eye,
  EyeOff,
  CheckCircle2,
  ArrowRight,
  LoaderCircle,
  FileText,
  Users,
  History,
  UserPlus,
  AlertCircle,
} from "lucide-react";

import { auth, db } from "../firebase";
import "./Register.css";

const initialForm = {
  fullName: "",
  employeeId: "",
  email: "",
  mobile: "",
  requestedDepartment: "",
  designation: "",
  password: "",
  confirmPassword: "",
};

const departments = [
  "BCA",
  "CSE",
  "AIML",
  "MBA",
  "MCA",
  "ME",
  "Administration",
  "Other",
];

const designations = [
  "HOD",
  "Professor",
  "Associate Professor",
  "Assistant Professor",
  "Lab Assistant",
  "Administrative Staff",
  "Other",
];

const Register = () => {
  const [form, setForm] = useState(initialForm);

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [verificationMessage, setVerificationMessage] =
    useState("");

  const submitLock = useRef(false);

  // Handle input changes
  const handleChange = (e) => {
    const { name, value } = e.target;

    setForm((prev) => ({
      ...prev,
      [name]:
        name === "mobile"
          ? value.replace(/\D/g, "").slice(0, 10)
          : value,
    }));

    setError("");
  };

  // User registration
  const handleRegister = async (e) => {
    e.preventDefault();

    if (submitLock.current) return;

    setError("");

    const fullName = form.fullName.trim();
    const employeeId = form.employeeId.trim();
    const email = form.email.trim().toLowerCase();

    if (
      !fullName ||
      !employeeId ||
      !email ||
      !form.mobile ||
      !form.requestedDepartment ||
      !form.designation ||
      !form.password ||
      !form.confirmPassword
    ) {
      setError("Please complete all required fields.");
      return;
    }

    if (!/^[0-9]{10}$/.test(form.mobile)) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }

    if (form.password.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }

    if (form.password !== form.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (!auth || !db) {
      setError("Firebase configuration is missing.");
      return;
    }

    submitLock.current = true;
    setLoading(true);

    let user = null;

    try {
      const checkRegistration = httpsCallable(
        getFunctions(auth.app, "us-central1"),
        "branchRegistrationStatus"
      );
      const { data } = await checkRegistration();
      if (data?.registrationOpen !== true) {
        setError("New registrations are currently closed. Contact the administrator.");
        return;
      }

      // Step 1: Create Firebase Authentication account
      try {
        const userCredential =
          await createUserWithEmailAndPassword(
            auth,
            email,
            form.password
          );

        user = userCredential.user;
      } catch (err) {
        // Recover incomplete registrations safely
        if (err.code !== "auth/email-already-in-use") {
          throw err;
        }

        const existingCredential =
          await signInWithEmailAndPassword(
            auth,
            email,
            form.password
          );

        user = existingCredential.user;
      }

      // Step 2: Create Firestore profile
      const userRef = doc(db, "branch_users", user.uid);

      const profileCreated = await runTransaction(
        db,
        async (transaction) => {
          const existingProfile =
            await transaction.get(userRef);

          if (existingProfile.exists()) {
            return false;
          }

          transaction.set(userRef, {
            uid: user.uid,

            fullName: fullName,
            employeeId: employeeId,
            email: user.email,
            mobile: form.mobile,

            requestedDepartment: form.requestedDepartment,
            designation: form.designation,

            role: "user",
            status: "pending",

            departmentId: null,
            assignedFolderId: null,

            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          return true;
        }
      );

      if (!profileCreated) {
        setError(
          "This account is already registered. Please sign in."
        );
        return;
      }

      // Step 3: Send email verification
      if (!user.emailVerified) {
        try {
          await sendEmailVerification(user);

          setVerificationMessage(
            "A verification link has been sent to your email. Please check your inbox and spam folder."
          );
        } catch {
          setVerificationMessage(
            "Your account has been created, but the verification email could not be sent. Please contact the administrator."
          );
        }
      } else {
        setVerificationMessage(
          "Your email address is already verified."
        );
      }

      setRegisteredEmail(user.email);
      setSuccess(true);
      setForm(initialForm);
    } catch (err) {
      console.error("Registration error:", err);

      switch (err.code) {
        case "auth/email-already-in-use":
          setError("This email address is already registered.");
          break;

        case "auth/invalid-credential":
        case "auth/wrong-password":
          setError(
            "Unable to register with this email. If you already have an account, please sign in."
          );
          break;

        case "auth/invalid-email":
          setError("Please enter a valid email address.");
          break;

        case "auth/weak-password":
          setError("Please choose a stronger password.");
          break;

        case "auth/network-request-failed":
          setError("Network error. Please try again.");
          break;

        case "auth/too-many-requests":
          setError("Too many attempts. Please try again later.");
          break;

        case "auth/operation-not-allowed":
          setError(
            "Email/password authentication is not enabled in Firebase."
          );
          break;

        case "permission-denied":
          setError(
            "Registration is not permitted. Contact the administrator; if registration reopens, retry using the same email and password."
          );
          break;

        default:
          setError(
            "Registration failed. Please try again."
          );
      }
    } finally {
      if (user) {
        try {
          await signOut(auth);
        } catch (err) {
          console.error("Sign-out error:", err);
          setError(
            "Unable to sign out. Please close this page if you are using a shared device."
          );
        }
      }

      setLoading(false);
      submitLock.current = false;
    }
  };

  return (
    <main className="bv-register">

      {/* LEFT BRAND PANEL */}
      <section className="bv-brand-panel">

        <div className="bv-brand-logo">
          <div className="bv-logo-icon">
            <Network size={28} />
          </div>

          <div>
            <h2>BranchVault</h2>
            <span>Document Management System</span>
          </div>
        </div>

        <div className="bv-brand-content">

          <div className="bv-tag">
            CENTRAL DOCUMENT REPOSITORY
          </div>

          <h1>
            One Repository.
            <br />
            <span>Every Department.</span>
          </h1>

          <p>
            Organize, manage and secure departmental documents
            through an intelligent visual folder hierarchy.
          </p>

          {/* VISUAL FOLDER TREE */}
          <div className="bv-tree-container">

            <div className="bv-tree-root">
              <FolderOpen
                size={52}
                fill="#FFD36B"
                color="#D99A20"
              />
              <strong>Root Repository</strong>
            </div>

            <div className="bv-tree-stem"></div>

            <div className="bv-tree-branches">

              {["BCA", "CSE", "AIML"].map((department) => (
                <div
                  className="bv-tree-branch"
                  key={department}
                >
                  <div className="bv-branch-stem"></div>

                  <Folder
                    size={42}
                    fill="#FFD36B"
                    color="#D99A20"
                  />

                  <strong>{department}</strong>

                  <div className="bv-subfolder">
                    <FileText size={15} />
                    Documents
                  </div>
                </div>
              ))}

            </div>
          </div>

          {/* PROJECT FEATURES */}
          <div className="bv-features">

            <div className="bv-feature">
              <ShieldCheck size={20} />
              <span>Secure department access</span>
            </div>

            <div className="bv-feature">
              <Users size={20} />
              <span>Multi-user collaboration</span>
            </div>

            <div className="bv-feature">
              <History size={20} />
              <span>Complete activity tracking</span>
            </div>

          </div>
        </div>

        <footer className="bv-footer">
          © {new Date().getFullYear()} BranchVault.
          All rights reserved.
        </footer>

      </section>

      {/* RIGHT REGISTRATION PANEL */}
      <section className="bv-form-panel">
        <div className="bv-form-wrapper">

          {success ? (

            /* SUCCESS SCREEN */
            <div className="bv-success-card">

              <div className="bv-success-icon">
                <CheckCircle2 size={55} />
              </div>

              <h2>Registration Successful!</h2>

              <p>
                Your BranchVault account has been created.
              </p>

              <div className="bv-status-box">
                <span>Account Status</span>
                <strong>Pending Approval</strong>
              </div>

              <p>{verificationMessage}</p>

              <strong>{registeredEmail}</strong>

              <p>
                The administrator will verify your account
                and assign your departmental folder.
              </p>

              {error && (
                <div className="bv-error" role="alert">
                  {error}
                </div>
              )}

              <Link to="/login" className="bv-submit-btn">
                Continue to Login
                <ArrowRight size={19} />
              </Link>

            </div>

          ) : (

            <>
              <div className="bv-form-icon">
                <UserPlus size={25} />
              </div>

              <div className="bv-step">
                GET STARTED
              </div>

              <h2>Create your account</h2>

              <p className="bv-form-description">
                Register to access your assigned departmental
                repository.
              </p>

              {error && (
                <div className="bv-error" role="alert">
                  <AlertCircle size={19} />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleRegister}>

                <fieldset
                  className="bv-form-grid"
                  disabled={loading}
                >

                  {/* FULL NAME */}
                  <div className="bv-form-group">
                    <label htmlFor="fullName">
                      Full Name <span>*</span>
                    </label>

                    <input
                      id="fullName"
                      type="text"
                      name="fullName"
                      placeholder="Enter full name"
                      value={form.fullName}
                      onChange={handleChange}
                      autoComplete="name"
                      maxLength={100}
                      required
                    />
                  </div>

                  {/* EMPLOYEE ID */}
                  <div className="bv-form-group">
                    <label htmlFor="employeeId">
                      Employee ID <span>*</span>
                    </label>

                    <input
                      id="employeeId"
                      type="text"
                      name="employeeId"
                      placeholder="Enter employee ID"
                      value={form.employeeId}
                      onChange={handleChange}
                      maxLength={50}
                      required
                    />
                  </div>

                  {/* EMAIL */}
                  <div className="bv-form-group">
                    <label htmlFor="email">
                      Official Email <span>*</span>
                    </label>

                    <input
                      id="email"
                      type="email"
                      name="email"
                      placeholder="name@example.com"
                      value={form.email}
                      onChange={handleChange}
                      autoComplete="email"
                      maxLength={254}
                      required
                    />
                  </div>

                  {/* MOBILE */}
                  <div className="bv-form-group">
                    <label htmlFor="mobile">
                      Mobile Number <span>*</span>
                    </label>

                    <input
                      id="mobile"
                      type="tel"
                      name="mobile"
                      placeholder="Enter mobile number"
                      value={form.mobile}
                      onChange={handleChange}
                      maxLength={10}
                      inputMode="numeric"
                      pattern="[0-9]{10}"
                      autoComplete="tel-national"
                      required
                    />
                  </div>

                  {/* DEPARTMENT */}
                  <div className="bv-form-group">
                    <label htmlFor="department">
                      Department <span>*</span>
                    </label>

                    <select
                      id="department"
                      name="requestedDepartment"
                      value={form.requestedDepartment}
                      onChange={handleChange}
                      required
                    >
                      <option value="">
                        Select Department
                      </option>

                      {departments.map((department) => (
                        <option
                          key={department}
                          value={department}
                        >
                          {department}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* DESIGNATION */}
                  <div className="bv-form-group">
                    <label htmlFor="designation">
                      Designation <span>*</span>
                    </label>

                    <select
                      id="designation"
                      name="designation"
                      value={form.designation}
                      onChange={handleChange}
                      required
                    >
                      <option value="">
                        Select Designation
                      </option>

                      {designations.map((designation) => (
                        <option
                          key={designation}
                          value={designation}
                        >
                          {designation}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* PASSWORD */}
                  <div className="bv-form-group">
                    <label htmlFor="password">
                      Password <span>*</span>
                    </label>

                    <div className="bv-password-wrapper">

                      <input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        name="password"
                        placeholder="Create password"
                        value={form.password}
                        onChange={handleChange}
                        autoComplete="new-password"
                        minLength={8}
                        required
                      />

                      <button
                        type="button"
                        className="bv-password-toggle"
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

                  {/* CONFIRM PASSWORD */}
                  <div className="bv-form-group">
                    <label htmlFor="confirmPassword">
                      Confirm Password <span>*</span>
                    </label>

                    <div className="bv-password-wrapper">

                      <input
                        id="confirmPassword"
                        type={showConfirm ? "text" : "password"}
                        name="confirmPassword"
                        placeholder="Confirm password"
                        value={form.confirmPassword}
                        onChange={handleChange}
                        autoComplete="new-password"
                        minLength={8}
                        required
                      />

                      <button
                        type="button"
                        className="bv-password-toggle"
                        aria-label={
                          showConfirm
                            ? "Hide confirmation password"
                            : "Show confirmation password"
                        }
                        onClick={() =>
                          setShowConfirm(!showConfirm)
                        }
                      >
                        {showConfirm ? (
                          <EyeOff size={19} />
                        ) : (
                          <Eye size={19} />
                        )}
                      </button>

                    </div>
                  </div>

                </fieldset>

                {/* APPROVAL NOTICE */}
                <div className="bv-approval-notice">
                  <ShieldCheck size={24} />

                  <div>
                    <strong>
                      Administrator Approval Required
                    </strong>

                    <p>
                      Your account will remain pending until
                      the administrator verifies your details
                      and assigns your department folder.
                    </p>
                  </div>
                </div>

                {/* REGISTER BUTTON */}
                <button
                  type="submit"
                  className="bv-submit-btn"
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <LoaderCircle
                        size={21}
                        className="bv-spinner"
                      />
                      Creating Account...
                    </>
                  ) : (
                    <>
                      Create Account
                      <ArrowRight size={21} />
                    </>
                  )}
                </button>

              </form>

              <div className="bv-login-link">
                Already have an account?{" "}
                <Link to="/login">Sign In</Link>
              </div>

              <div className="bv-secure-text">
                <ShieldCheck size={15} />
                Secure and protected registration
              </div>

            </>
          )}

        </div>
      </section>
    </main>
  );
};

export default Register;