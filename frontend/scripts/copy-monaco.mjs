// Serve Monaco from our own origin so the editor works without a CDN.
import { cpSync } from "node:fs";
cpSync("node_modules/monaco-editor/min/vs", "public/monaco/vs", { recursive: true });
