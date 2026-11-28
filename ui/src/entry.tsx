import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { Island, publishIsland, type IslandState } from "./islands/Island";
import { NavDock } from "./islands/NavDock";

let dockRoot: Root | null = null;
let islandRoot: Root | null = null;
let navigate: (view: string) => void = () => undefined;

function mount() {
  if (dockRoot) return;
  const dock = document.getElementById("romui-dock");
  if (dock) {
    dockRoot = createRoot(dock);
    dockRoot.render(<NavDock onNavigate={(view) => navigate(view)} />);
  }
  const island = document.getElementById("romui-island");
  if (island) {
    islandRoot = createRoot(island);
    islandRoot.render(<Island onNavigate={(view) => navigate(view)} />);
  }
}

function setNavigate(handler: (view: string) => void) {
  navigate = handler;
}

function update(state: IslandState) {
  publishIsland(state);
}

const api = { mount, update, setNavigate };
(window as unknown as { ROMUI: typeof api }).ROMUI = api;
export default api;
