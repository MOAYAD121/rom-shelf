import React from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

function App() {
  return <div className="p-6 text-foreground">ROM Shelf UI workspace</div>;
}

createRoot(document.getElementById("root")!).render(<App />);
