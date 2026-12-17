import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PuttySandbox } from "./PuttySandbox";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <PuttySandbox />
  </StrictMode>,
);
