import { readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const result = await build({
  entryPoints: ["game.js"],
  bundle: true,
  write: false,
  minify: true,
  format: "iife",
  target: ["chrome110", "edge110", "firefox115"],
  legalComments: "inline",
});

const html = await readFile("page.html", "utf8");
const javascript = result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
await writeFile("switchback-signal.html", html.replace("/* GAME_BUNDLE */", () => javascript));

