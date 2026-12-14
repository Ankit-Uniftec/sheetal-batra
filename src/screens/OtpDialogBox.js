import React, { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import config from "../config/config";
import { usePopup } from "../components/Popup";
import SafShell from "../components/saFlow/SafShell";
import { restoreAssociateSession } from "../utils/restoreAssociateSession";

// Release 39 (stage 1): redesigned, plus fixes:
//  - the code can be pasted / filled by the phone (WhatsApp auto-fill) into any
//    box, number keypad on tablets, and it continues by itself at the 6th digit;
//  - the logo (leaving the order) restores the SA's own login (it used to go to
//    the dashboard with the customer session still live → SA signed out);
//  - a correct code whose customer sign-in could not be created now STOPS with
//    a message (it used to carry on, so the order would sit under the SA).
// The send / verify calls are unchanged.

const LEN = 6;

export default function OtpDialogBox() {
  const { showPopup, PopupComponent } = usePopup();
  const location = useLocation();
  const navigate = useNavigate();

  const phoneNumber = location.state?.phoneNumber || location.state?.mobile;

  const [time, setTime] = useState(30);
  const [loading, setLoading] = useState(false);
  const [otp, setOtp] = useState(Array(LEN).fill(""));
  const inputRefs = useRef([]);
  const submittedRef = useRef("");

  /* ---------- TIMER ---------- */
  useEffect(() => {
    const timer = setInterval(() => setTime((prev) => (prev > 0 ? prev - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => { inputRefs.current[0]?.focus(); }, []);

  /* ---------- OTP INPUT ---------- */
  // Put a run of digits into the boxes from `start` (typing, paste, auto-fill).
  const fillFrom = (start, digits) => {
    const updated = [...otp];
    let i = start;
    for (const d of digits) {
      if (i >= LEN) break;
      updated[i] = d;
      i += 1;
    }
    setOtp(updated);
    inputRefs.current[Math.min(i, LEN - 1)]?.focus();
    return updated;
  };

  const handleChange = (value, index) => {
    const digits = value.replace(/\D/g, "");
    if (!digits) {
      const updated = [...otp];
      updated[index] = "";
      setOtp(updated);
      return;
    }
    const updated = fillFrom(index, digits.length > 1 ? digits : digits.slice(-1));
    maybeSubmit(updated);
  };

  const handlePaste = (e, index) => {
    const digits = (e.clipboardData?.getData("text") || "").replace(/\D/g, "");
    if (!digits) return;
    e.preventDefault();
    maybeSubmit(fillFrom(index, digits));
  };

  const handleKeyDown = (e, index) => {
    if (e.key === "Backspace" && otp[index] === "" && index > 0) inputRefs.current[index - 1].focus();
    if (e.key === "ArrowLeft" && index > 0) inputRefs.current[index - 1].focus();
    if (e.key === "ArrowRight" && index < LEN - 1) inputRefs.current[index + 1].focus();
  };

  const maybeSubmit = (digits) => {
    const code = digits.join("");
    if (code.length === LEN && /^\d+$/.test(code) && submittedRef.current !== code && !loading) {
      submittedRef.current = code;
      verifyOTP(code);
    }
  };

  /* ---------- VERIFY OTP VIA SPUR EDGE FUNCTION ---------- */
  const verifyOTP = async (codeArg) => {
    const code = codeArg || otp.join("");

    if (code.length !== LEN) {
      showPopup({ title: "Code incomplete", message: "Enter all 6 digits of the code.", type: "warning", confirmText: "Ok" });
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`${config.SUPABASE_URL}/functions/v1/verify-otp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": config.SUPABASE_KEY,
          "Authorization": `Bearer ${config.SUPABASE_KEY}`,
        },
        body: JSON.stringify({ phone: phoneNumber, code }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        setLoading(false);
        submittedRef.current = "";
        showPopup({ title: "Code not accepted", message: result.error || "The code is wrong or has expired. Check it, or send a new one.", type: "error", confirmText: "Ok" });
        return;
      }

      // The customer's sign-in for this order. Without it the order would be
      // saved under the SA's account, so stop instead of carrying on.
      const { error: sessionError } = result.token
        ? await supabase.auth.verifyOtp({ token_hash: result.token, type: "magiclink" })
        : { error: new Error("No sign-in token was returned.") };

      if (sessionError) {
        console.error("Session creation error:", sessionError);
        setLoading(false);
        submittedRef.current = "";
        showPopup({
          title: "Could not sign the customer in",
          message: "The code was right, but the customer's sign-in could not be created. Please send a new code and try again.",
          type: "error",
          confirmText: "Ok",
        });
        return;
      }

      setLoading(false);
      if (result.hasProfile) navigate("/product");
      else navigate("/userinfo", { state: { phoneNumber } });
    } catch (err) {
      console.error("Verify error:", err);
      setLoading(false);
      submittedRef.current = "";
      showPopup({ title: "Something went wrong", message: "Please try again.", type: "error", confirmText: "Ok" });
    }
  };

  /* ---------- RESEND OTP VIA SPUR WHATSAPP ---------- */
  const resendOTP = async () => {
    if (time !== 0) return;
    setLoading(true);
    try {
      const response = await fetch(`${config.SUPABASE_URL}/functions/v1/send-otp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": config.SUPABASE_KEY,
          "Authorization": `Bearer ${config.SUPABASE_KEY}`,
        },
        body: JSON.stringify({ phone: phoneNumber }),
      });
      const result = await response.json();
      setLoading(false);

      if (!response.ok || !result.success) {
        showPopup({ title: "Code not sent", message: result.error || "Failed to resend the code.", type: "error", confirmText: "Ok" });
        return;
      }

      setTime(30);
      setOtp(Array(LEN).fill(""));
      submittedRef.current = "";
      inputRefs.current[0]?.focus();
      showPopup({ title: "Code sent", message: "A new code has been sent on WhatsApp.", type: "success", confirmText: "Ok" });
    } catch (err) {
      console.error("Resend error:", err);
      setLoading(false);
      showPopup({ title: "Code not sent", message: "Failed to resend the code. Please try again.", type: "error", confirmText: "Ok" });
    }
  };

  // Back = change the number (previous screen). The logo leaves the order:
  // restore the SA's own login first, exactly like the mobile-number screen.
  const handleBack = () => navigate(-1);
  const handleLeave = async () => {
    const startedByAssociate =
      location.state?.fromAssociate ||
      !!sessionStorage.getItem("associateSession") ||
      sessionStorage.getItem("returnToAssociate") === "true";
    if (startedByAssociate) await restoreAssociateSession(navigate);
    else navigate(-1);
  };

  return (
    <SafShell
      step={1}
      onBack={handleBack}
      onLogo={handleLeave}
      title="Enter the code"
      subtitle={<>We sent a 6-digit code on WhatsApp to <b>{phoneNumber}</b>.</>}
    >
      {PopupComponent}
      <form className="saf-form" onSubmit={(e) => { e.preventDefault(); if (!loading) verifyOTP(); }} noValidate>
        <div className="saf-otp" role="group" aria-label="One-time code">
          {otp.map((v, i) => (
            <input
              key={i}
              ref={(el) => (inputRefs.current[i] = el)}
              value={v}
              inputMode="numeric"
              autoComplete={i === 0 ? "one-time-code" : "off"}
              pattern="[0-9]*"
              maxLength={i === 0 ? LEN : 1}
              aria-label={`Digit ${i + 1}`}
              onChange={(e) => handleChange(e.target.value, i)}
              onPaste={(e) => handlePaste(e, i)}
              onKeyDown={(e) => handleKeyDown(e, i)}
              onFocus={(e) => e.target.select()}
              disabled={loading}
            />
          ))}
        </div>

        <button type="submit" className="saf-btn" disabled={loading}>
          {loading ? <>Checking <span className="saf-dots"><i /><i /><i /></span></> : "Continue"}
        </button>

        <div className="saf-resend">
          {time > 0 ? (
            <span>You can send a new code in {time}s</span>
          ) : (
            <button type="button" className="saf-btn-quiet" onClick={resendOTP} disabled={loading}>Send a new code</button>
          )}
          <button type="button" className="saf-btn-quiet" onClick={handleBack} disabled={loading}>Change number</button>
        </div>
      </form>
    </SafShell>
  );
}
