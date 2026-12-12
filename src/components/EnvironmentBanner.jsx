import { isProdEnvironment, isUatEnvironment } from "../utils/appEnvironment";

// EnvironmentBanner: a red "STAGING" tag on every page of any build that is NOT
// pointed at the live Supabase project, so nobody mistakes the staging (test
// database) site for the live one. Live builds render nothing.
// pointer-events: none, so it never blocks a click on the page underneath.
export default function EnvironmentBanner() {
  if (isProdEnvironment) return null;
  return (
    <div
      role="status"
      style={{
        position: "fixed",
        top: 0,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 100000,
        pointerEvents: "none",
        background: "#c62828",
        color: "#fff",
        font: "600 12px/1 system-ui, sans-serif",
        letterSpacing: "0.08em",
        padding: "5px 14px",
        borderRadius: "0 0 8px 8px",
        boxShadow: "0 2px 6px rgba(0,0,0,0.25)",
      }}
    >
      {isUatEnvironment ? "STAGING · TEST DATA" : "TEST BUILD · NOT LIVE"}
    </div>
  );
}
