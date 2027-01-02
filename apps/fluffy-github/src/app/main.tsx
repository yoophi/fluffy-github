import "./theme.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ReviewRequests } from "../pages/review-requests/review-requests";

// Copies an element with the source of its component, for a coding agent. Without its version check, which asks react-grab.com.
if (import.meta.env.DEV) void import("react-grab/core").then(({ init }) => init({ telemetry: false }));

createRoot(document.getElementById("root")!).render(<StrictMode><ReviewRequests /></StrictMode>);
