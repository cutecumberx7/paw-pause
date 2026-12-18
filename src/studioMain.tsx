import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { StudioView } from "./components/StudioView";
import { sharedPetRepository } from "./core/petRepository";
import { createTauriStudioClient } from "./core/studioClient";
import "./styles.css";

const client = createTauriStudioClient(sharedPetRepository);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <StudioView client={client} />
    </ErrorBoundary>
  </StrictMode>
);
