import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const out = "../assets/vendor";
mkdirSync(out, { recursive: true });

await build({
  entryPoints: ["src/entry.tsx"],
  bundle: true,
  format: "iife",
  target: "es2018",
  jsx: "automatic",
  minify: true,
  legalComments: "none",
  define: { "process.env.NODE_ENV": '"production"' },
  outfile: `${out}/romui.js`,
});

execFileSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["tailwindcss", "-i", "src/islands.css", "-o", `${out}/shadcn.css`, "--minify"],
  { stdio: "inherit", shell: process.platform === "win32" }
);

copyFileSync("node_modules/@designcodeio/threeui/lib-dist/style.css", `${out}/threeui.css`);
console.log("UI bundles written to", out);
