import "./theme.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ReviewRequests } from "../pages/review-requests/review-requests";

createRoot(document.getElementById("root")!).render(<StrictMode><ReviewRequests /></StrictMode>);
