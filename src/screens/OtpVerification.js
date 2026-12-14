import React, { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import SafShell from "../components/saFlow/SafShell";
import LogoVideo from "../images/logo.mp4"
import LogoVideoWebm from "../images/logo.webm";
import config from "../config/config";
import { usePopup } from "../components/Popup";
import { COUNTRY_CODES } from "../utils/countryCodes";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { restoreAssociateSession } from "../utils/restoreAssociateSession";

/* COUNTRY_CODES now lives in src/utils/countryCodes.js (shared with Walk-In form). */

export default function OtpVerification() {
  const { showPopup, PopupComponent } = usePopup();
  const navigate = useNavigate();
  const location = useLocation();

  // Coming back to this screen keeps the number that was typed.
  const typed = (() => { try { return JSON.parse(sessionStorage.getItem("buyerMobile") || "{}"); } catch { return {}; } })();
  const [countryCode, setCountryCode] = useState(typed.countryCode || "+91");
  const [mobile, setMobile] = useState(typed.mobile || "");
  useEffect(() => { sessionStorage.setItem("buyerMobile", JSON.stringify({ countryCode, mobile })); }, [countryCode, mobile]);
  // Custom searchable country dropdown (native select can't search and
  // renders flag emoji unreliably across OSes).
  const [ccOpen, setCcOpen] = useState(false);
  const [ccQuery, setCcQuery] = useState("");
  const selectedCountry = COUNTRY_CODES.find((c) => c.code === countryCode) || COUNTRY_CODES[0];
  // Filter by country name or dial code (with or without the leading "+").
  const ccQ = ccQuery.trim().toLowerCase().replace(/^\+/, "");
  const ccFiltered = ccQ
    ? COUNTRY_CODES.filter(
        (c) => c.label.toLowerCase().includes(ccQ) || c.code.replace("+", "").startsWith(ccQ)
      )
    : COUNTRY_CODES;
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [showVideo, setShowVideo] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState(null);

  const handleBack = async () => {
    // If this order was started by a sales associate, the live Supabase
    // session may have been replaced by the customer's OTP (order-placing)
    // session. Backing out must DISCARD that customer session and RESTORE the
    // associate's login session, returning them to their dashboard still
    // logged in — otherwise the dashboard role check sees the customer user
    // and force-signs-out to /login. `fromAssociate` route state is lost on a
    // forward-then-back round trip, so key off the durable sessionStorage
    // breadcrumb instead.
    const startedByAssociate =
      location.state?.fromAssociate ||
      !!sessionStorage.getItem("associateSession") ||
      sessionStorage.getItem("returnToAssociate") === "true";

    if (startedByAssociate) {
      await restoreAssociateSession(navigate);
    } else {
      navigate(-1);
    }
  };

  /* ---------- SEND OTP VIA SPUR WHATSAPP ---------- */
  const sendOtpViaSpur = async (phoneNumber) => {
    const response = await fetch(
      `${config.SUPABASE_URL}/functions/v1/send-otp`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": config.SUPABASE_KEY,
          "Authorization": `Bearer ${config.SUPABASE_KEY}`,
        },
        body: JSON.stringify({ phone: phoneNumber }),
      }
    );

    // Read as text first: if anything upstream answers with an error page, the
    // store sees a plain message, never raw "Unexpected token '<'" text.
    const text = await response.text();
    let result = null;
    try { result = JSON.parse(text); } catch { result = null; }

    if (!response.ok || !result?.success) {
      const msg = typeof result?.error === "string" && !result.error.includes("<") && !/unexpected token|not valid json/i.test(result.error)
        ? result.error
        : "Couldn't send the OTP on WhatsApp right now. Please try again in a minute.";
      throw new Error(msg);
    }

    return result;
  };

  // Play video then navigate
  const navigateWithVideo = (path, state) => {
    setPendingNavigation({ path, state });
    setShowVideo(true);
  };

  const handleVideoEnd = () => {
    setShowVideo(false);
    if (pendingNavigation) {
      navigate(pendingNavigation.path, { state: pendingNavigation.state });
    }
  };

  const handleContinue = async () => {
    // Country-aware validation + E.164 normalization (libphonenumber-js).
    // Parse what the user typed against the SELECTED country code. This:
    //  - validates the number is real for that country (any country, worldwide)
    //  - strips a duplicated country code (e.g. +91 selected and "91…" typed)
    //  - produces one canonical E.164 number used for send + verify
    // Prevents OTPs going to malformed / wrong numbers.
    const rawDigits = mobile.replace(/\D/g, "");
    // Try parsing as the user typed it WITH the selected country code prefixed.
    const parsed =
      parsePhoneNumberFromString(`${countryCode}${rawDigits}`) ||
      // Fallback: maybe they already typed the full international number.
      parsePhoneNumberFromString(rawDigits.startsWith("+") ? rawDigits : `+${rawDigits}`);

    if (!parsed || !parsed.isValid()) {
      showPopup({
        title: "Invalid mobile number",
        message: "Please enter a valid mobile number for the selected country.",
        type: "warning",
        confirmText: "Ok",
      });
      return;
    }

    const phoneNumber = parsed.number; // canonical E.164, e.g. +919897670280
    setLoading(true);
    setStatusMessage("Checking...");

    try {
      // Step 1: Check if customer exists in profiles table
      const { data: existingProfile, error: profileError } = await supabase
        .from("profiles")
        .select("*")
        .eq("phone", phoneNumber)
        .single();

      if (profileError && profileError.code !== "PGRST116") {
        console.error("Profile lookup error:", profileError);
      }

      if (existingProfile) {
        // ✅ EXISTING CUSTOMER - Try to auto sign-in
        setStatusMessage("Welcome back! Signing you in...");

        // Call edge function to get magic link token
        const response = await fetch(
          `${config.SUPABASE_URL}/functions/v1/auto-signin`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "apikey": config.SUPABASE_KEY,
              "Authorization": `Bearer ${config.SUPABASE_KEY}`,
            },
            body: JSON.stringify({ phone: phoneNumber }),
          }
        );

        const result = await response.json();
        // console.log("Auto-signin response:", result);

        if (result.success && result.token) {
          // Verify the magic link token to create session
          const { data: sessionData, error: verifyError } = await supabase.auth.verifyOtp({
            token_hash: result.token,
            type: "magiclink",
          });

          if (verifyError) {
            console.error("Token verification error:", verifyError);
            // Fallback to Spur WhatsApp OTP
            setStatusMessage("Sending OTP via WhatsApp...");
          } else {
            setLoading(false);

            // Check if profile is complete (has full_name)
            if (existingProfile.full_name) {
              navigateWithVideo("/product");
            } else {
              navigateWithVideo("/userinfo", { phoneNumber });
            }
            return;
          }
        } else {
          // Fallback to Spur WhatsApp OTP
          setStatusMessage("Sending OTP via WhatsApp...");
        }
      }

      // ======= EXHIBITION ORDERS: OTP DISABLED (point 5) =======
      // Exhibition orders skip OTP verification entirely. We still capture the
      // customer (existing profile → /product, else /userinfo to collect details),
      // just without the WhatsApp OTP step.
      const isExhibitionOrder = !!sessionStorage.getItem("exhibitionOrder");
      if (isExhibitionOrder) {
        setLoading(false);
        if (existingProfile && existingProfile.full_name) {
          navigateWithVideo("/product");
        } else {
          navigateWithVideo("/userinfo", { phoneNumber });
        }
        return;
      }

      // ======= SPUR WHATSAPP OTP (replaces Twilio SMS) =======
      setStatusMessage("Sending OTP via WhatsApp...");

      try {
        await sendOtpViaSpur(phoneNumber);
      } catch (otpError) {
        setLoading(false);
        setStatusMessage("");

        // Handle rate limit (30 second cooldown)
        if (otpError.message.includes("30 seconds")) {
          showPopup({
            title: "Please wait",
            message: "Please wait 30 seconds before requesting another OTP.",
            type: "warning",
            confirmText: "Ok",
          });
        } else {
          showPopup({
            title: "Couldn't send OTP",
            message: otpError.message || "Could not send OTP. Please try again.",
            type: "error",
            confirmText: "Ok",
          });
        }
        return;
      }

      setLoading(false);
      navigateWithVideo("/otp", {
        mobile: phoneNumber,
        phoneNumber,
        countryCode,
        fromAssociate: location.state?.fromAssociate || false,
      });

    } catch (err) {
      console.error("Error:", err);
      setLoading(false);
      setStatusMessage("");
      showPopup({
        title: "Please try again",
        message: "Something went wrong.",
        type: "error",
        confirmText: "Ok",
      });
    }
  };

  // Release 39: redesigned (shared SA journey frame); OTP / sign-in logic unchanged.
  return (
    <SafShell
      step={0}
      onBack={handleBack}
      onLogo={handleBack}
      title="Customer's mobile number"
      subtitle="We'll send a one-time code on WhatsApp to confirm it's theirs."
      footer={<>By continuing, the customer agrees to our <a href="https://sheetalbatra.com/pages/privacy-policy" target="_blank" rel="noreferrer">Terms &amp; Privacy Policy</a>.</>}
    >
      {PopupComponent}
      {/* Brand animation between screens (unchanged) */}
      {showVideo && (
        <div style={{ position: "fixed", inset: 0, backgroundColor: "#ffffff", zIndex: 99999, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <video
            ref={(el) => {
              if (el) {
                el.playbackRate = 2.5;
                el.play().catch(() => handleVideoEnd());
              }
            }}
            muted
            playsInline
            onEnded={handleVideoEnd}
            style={{ width: "min(680px, 90vw)", height: "min(680px, 90vw)", objectFit: "contain" }}
          >
            <source src={LogoVideoWebm} type="video/webm" />
            <source src={LogoVideo} type="video/mp4" />
          </video>
        </div>
      )}
      <form className="saf-form" onSubmit={(e) => { e.preventDefault(); if (!loading) handleContinue(); }} noValidate>
        <div className="saf-field">
          <span className="saf-label">Mobile number</span>
          <div className="saf-phone">
            <div className="saf-cc">
              <button type="button" className="saf-cc-btn" onClick={() => { setCcOpen((v) => !v); setCcQuery(""); }} aria-haspopup="listbox" aria-expanded={ccOpen}>
                <span>{selectedCountry.flag} {selectedCountry.code}</span>
                <span aria-hidden="true">▾</span>
              </button>
              {ccOpen && (
                <>
                  <div className="saf-cc-backdrop" onClick={() => { setCcOpen(false); setCcQuery(""); }} />
                  <div className="saf-cc-menu">
                    <input className="saf-input" placeholder="Search country or code" value={ccQuery} autoFocus onChange={(e) => setCcQuery(e.target.value)} />
                    <ul className="saf-cc-list" role="listbox">
                      {ccFiltered.length === 0 && <li>No matches</li>}
                      {ccFiltered.map((c) => (
                        <li
                          key={c.code}
                          role="option"
                          aria-selected={c.code === countryCode}
                          className={c.code === countryCode ? "is-on" : ""}
                          onClick={() => { setCountryCode(c.code); setCcOpen(false); setCcQuery(""); }}
                        >
                          <span>{c.flag}</span><span>{c.label}</span><span className="saf-cc-code">{c.code}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              )}
            </div>
            <input
              className="saf-input"
              placeholder="Mobile number"
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              autoFocus
            />
          </div>
        </div>
        <button type="submit" className="saf-btn" disabled={loading}>
          {loading ? <>{(statusMessage || "Please wait").replace(/\.+$/, "")} <span className="saf-dots"><i /><i /><i /></span></> : "Continue"}
        </button>
      </form>
    </SafShell>
  );
}