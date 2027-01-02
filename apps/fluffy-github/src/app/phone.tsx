import "./theme.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Phone } from "../pages/phone/phone";

createRoot(document.getElementById("root")!).render(<StrictMode><Phone /></StrictMode>);
