import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { settleSignIn, staffEmail } from "../lib/tabLogin";
import { HOME_OF_ROLE, leaveSignInIfSignedIn, rememberStaff } from "../utils/staffHome";
import { usePopup } from "../components/Popup";
import SafShell from "../components/saFlow/SafShell";

export default function SALogin() {
  const { showPopup, PopupComponent } = usePopup();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  // Already signed in: no form, straight to the dashboard.
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    let off = false;
    leaveSignInIfSignedIn((to, opts) => { if (!off) navigate(to, opts); })
      .catch(() => false)
      .then((left) => { if (!off && !left) setChecking(false); });
    return () => { off = true; };
  }, [navigate]);

  const handleLogin = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      showPopup({
        title: "Email and Password Required!",
        message: "Please enter email and password.",
        type: "warning",
        confirmText: "Ok",
      })
      return;
    }

    setLoading(true);
    const before = staffEmail(); // who this tab belonged to

    try {
      const { data: authData, error: authError } =
        await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });

      if (authError) {
        showPopup({
          title: "Invalid Credentials",
          message: "Please enter valid credentials.",
          type: "warning",
          confirmText: "Ok",
        })
        return;
      }

      settleSignIn(normalizedEmail, before);

      const { data: userRecord, error: roleError } = await supabase
        .from("salesperson")
        .select("role")
        .eq("email", normalizedEmail)
        .single();

      if (roleError || !userRecord) {
        showPopup({
          title: "Role not found",
          message: "Could not determine your role. Please contact admin.",
          type: "error",
          confirmText: "Ok",
        })
        return;
      }

      const home = HOME_OF_ROLE[userRecord.role];
      if (home) {
        await rememberStaff(userRecord.role, authData.user);
        navigate(home, { replace: true }); // Back must not return to the sign-in form
      } else {
        showPopup({
          title: "Unknown role",
          message: "Access is Denied.",
          type: "warning",
          confirmText: "Ok",
        })
      }
    } catch (err) {
      console.error("Login failed:", err);
      showPopup({
        title: "Something went wrong",
        message: "An unexpected error occurred. Please try again.",
        type: "error",
        confirmText: "Ok",
      })
    } finally {
      setLoading(false);
    }
  };

  if (checking) return <div className="saf-wait" role="status" aria-label="Loading"><span className="route-dots"><i /><i /><i /></span></div>;

  // Release 39: redesigned (shared SA journey frame); sign-in logic unchanged.
  return (
    <SafShell title="Staff sign in" subtitle="Sign in with your Sheetal Batra work email.">
      {PopupComponent}
      <form className="saf-form" onSubmit={(e) => { e.preventDefault(); if (!loading) handleLogin(); }} noValidate>
        <label className="saf-field">
          <span className="saf-label">Email</span>
          <input
            className="saf-input"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            placeholder="name@sheetalbatra.com"
            value={email}
            onChange={(e) => setEmail(e.target.value.toLowerCase())}
          />
        </label>
        <label className="saf-field">
          <span className="saf-label">Password</span>
          <span className="saf-input-wrap">
            <input
              className="saf-input"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button type="button" className="saf-reveal" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"}>
              {showPassword ? "Hide" : "Show"}
            </button>
          </span>
        </label>
        <button type="submit" className="saf-btn" disabled={loading}>
          {loading ? <>Signing in <span className="saf-dots"><i /><i /><i /></span></> : "Sign in"}
        </button>
      </form>
    </SafShell>
  );
}