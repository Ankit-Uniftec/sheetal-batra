

import React, { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { usePopup } from "../components/Popup";
import SafShell from "../components/saFlow/SafShell";

export default function CustomerDetailForm() {
  const { showPopup, PopupComponent } = usePopup();
  const navigate = useNavigate();
  const location = useLocation();

  const phoneNumber = location.state?.phoneNumber || "";

  // Exhibition orders collect quick walk-up details, so email + DOB are
  // OPTIONAL for them (they're not required by anything downstream — profile
  // lookups key off auth id, the customer PDF needs only name+phone, and the
  // birthday discount is entered manually). The regular flow is unchanged:
  // email + DOB stay mandatory there. One flag drives both the validation and
  // the field labels so the two can't drift.
  const isExhibition = !!sessionStorage.getItem("exhibitionOrder");
  const emailRequired = !isExhibition;
  const dobRequired = !isExhibition;

  // ---------------- STATE ----------------
  // Kept for this number, so going back (or a refresh) does not lose them.
  const typed = (() => {
    try { const t = JSON.parse(sessionStorage.getItem("buyerDetails") || "{}"); return t.phoneNumber === phoneNumber ? t : {}; } catch { return {}; }
  })();
  const [fullName, setFullName] = useState(typed.fullName || "");
  const [gender, setGender] = useState(typed.gender || "Female");
  const [email, setEmail] = useState(typed.email || "");
  const [dob, setDob] = useState(typed.dob || "");
  useEffect(() => {
    sessionStorage.setItem("buyerDetails", JSON.stringify({ phoneNumber, fullName, gender, email, dob }));
  }, [phoneNumber, fullName, gender, email, dob]);
  const [loading, setLoading] = useState(false);

  // ---------------- VALIDATION ----------------
  const isValidEmail = (email) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  const saveUserInfo = async () => {
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      showPopup({
        title: "User login",
        message: "User not logged in.",
        type: "error",
        confirmText: "Ok",
      })
      // alert("User not logged in.");
      return;
    }

    // 🔴 MANDATORY FIELD CHECK
    if (!fullName.trim()) {
      showPopup({
        title: "Name Required!",
        message: "Please enter your full name.",
        type: "warning",
        confirmText: "Ok",
      })
      // alert("Please enter your full name.");
      return;
    }

    if (!gender) {
      showPopup({
        title: "Gender Required!",
        message: "Please select your gender.",
        type: "warning",
        confirmText: "Ok",
      })
      // alert("Please select your gender.");
      return;
    }

    if (emailRequired && !email.trim()) {
      showPopup({
        title: "Email Required!",
        message: "Please enter your email.",
        type: "warning",
        confirmText: "Ok",
      })
      return;
    }

    // Validate the format only when an email was actually entered (so an
    // optional, left-blank email passes, but a malformed one is still caught).
    if (email.trim() && !isValidEmail(email)) {
      showPopup({
        title: "Invalid Email",
        message: "Please enter a valid email address",
        type: "warning",
        confirmText: "Ok",
      })
      return;
    }

    if (dobRequired && !dob) {
      showPopup({
        title: "Date of birth Required!",
        message: "Please select your date of birth.",
        type: "warning",
        confirmText: "Ok",
      })
      return;
    }

    setLoading(true);

    // Normalize: keep country code intact. Only fall back to +91 when the input
    // looks like a bare 10-digit Indian number (legacy data). Never silently
    // drop digits from international numbers.
    let normalizedPhone;
    if (phoneNumber.startsWith("+")) {
      normalizedPhone = "+" + phoneNumber.replace(/\D/g, "");
    } else {
      const digits = phoneNumber.replace(/\D/g, "");
      if (digits.length === 10) {
        normalizedPhone = "+91" + digits;
      } else {
        // Already includes country code without "+" — preserve all digits
        normalizedPhone = "+" + digits;
      }
    }

    const { error } = await supabase.from("profiles").upsert({
      id: user.id,
      full_name: fullName.trim(),
      gender,
      phone: normalizedPhone,
      // Optional in the exhibition flow — store null rather than an empty string.
      email: email.trim() ? email.trim().toLowerCase() : null,
      dob: dob || null,
      created_at: new Date(),
    });

    setLoading(false);

    if (error) {
      showPopup({
        title: "Error",
        message: error.message,
        type: "error",
        confirmText: "Ok",
      })
      // alert(error.message);
      return;
    }

    showPopup({
      title: "Welcome",
      message: "Welcome to the world of Sheetal Batra",
      type: "success",
      confirmText: "Ok",
    })
    // alert("Welcome to the world of Sheetal Batra");
    navigate("/product");
  };

  // Back to the previous step (verify / mobile number).
  const handleBack = () => navigate(-1);

  // Release 39: redesigned (shared SA journey frame); saving logic unchanged.
  return (
    <SafShell step={2} onBack={handleBack} title="Customer details" subtitle="New customer: a few details for their profile and order papers." wide>
      {PopupComponent}
      <form className="saf-form" onSubmit={(e) => { e.preventDefault(); if (!loading) saveUserInfo(); }} noValidate>
        <div className="saf-grid">
          <label className="saf-field is-full">
            <span className="saf-label">Full name</span>
            <input className="saf-input" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" autoFocus placeholder="As it should appear on the order" />
          </label>

          <div className="saf-field is-full">
            <span className="saf-label">Gender</span>
            <div className="saf-seg" role="radiogroup" aria-label="Gender">
              {["Female", "Male", "Others"].map((g) => (
                <button key={g} type="button" role="radio" aria-checked={gender === g} className={gender === g ? "is-on" : ""} onClick={() => setGender(g)}>{g}</button>
              ))}
            </div>
          </div>

          <label className="saf-field">
            <span className="saf-label">Mobile</span>
            <input className="saf-input" type="text" value={phoneNumber} readOnly />
          </label>

          <label className="saf-field">
            <span className="saf-label">Date of birth {dobRequired ? "" : <em>(optional)</em>}</span>
            <input className="saf-input" type="date" value={dob} onChange={(e) => setDob(e.target.value)} max={new Date().toISOString().slice(0, 10)} />
          </label>

          <label className="saf-field is-full">
            <span className="saf-label">Email {emailRequired ? "" : <em>(optional)</em>}</span>
            <input className="saf-input" type="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
          </label>
        </div>

        <button type="submit" className="saf-btn" disabled={loading}>
          {loading ? <>Saving <span className="saf-dots"><i /><i /><i /></span></> : "Continue to products"}
        </button>
      </form>
    </SafShell>
  );
}