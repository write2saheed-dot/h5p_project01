#!/usr/bin/env node
/**
 * Static checks for tracking wiring (run before deploy).
 * Usage: node scripts/validate-tracking-setup.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const required = [
  "assets/tracking/config.js",
  "assets/tracking/courses.js",
  "assets/tracking/auth.js",
  "assets/tracking/api.js",
  "assets/tracking/h5p-bridge.js",
  "login.html",
  "dashboard.html",
  "assign.html",
  "supabase/migrations/20251227100000_initial_schema.sql",
  "supabase/functions/h5p-finished/index.ts",
];

let failed = false;
for (const rel of required) {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) {
    console.error("Missing:", rel);
    failed = true;
  }
}

const config = fs.readFileSync(
  path.join(root, "assets/tracking/config.js"),
  "utf8",
);
if (config.includes("YOUR_PROJECT_REF") || config.includes("YOUR_SUPABASE")) {
  console.warn(
    "WARN: assets/tracking/config.js still has placeholders (expected until Supabase is configured).",
  );
}

const lessons = fs
  .readdirSync(root)
  .filter((f) => f.endsWith(".html") && f !== "index.html" && f !== "physics.html")
  .filter((f) =>
    !["login.html", "dashboard.html", "assign.html"].includes(f)
  );

for (const lesson of lessons) {
  const html = fs.readFileSync(path.join(root, lesson), "utf8");
  if (!html.includes("h5p-bridge.js")) {
    console.error("Lesson not wired:", lesson);
    failed = true;
  }
}

const coursesJs = fs.readFileSync(
  path.join(root, "assets/tracking/courses.js"),
  "utf8",
);
const courseKeys = [...coursesJs.matchAll(/^\s*"?([a-z0-9-]+)"?\s*:/gm)].map(
  (m) => m[1],
);

for (const lesson of lessons) {
  const slug = lesson.replace(/\.html$/, "");
  if (!courseKeys.includes(slug)) {
    console.error("No courses.js entry for", slug);
    failed = true;
  }
}

if (failed) {
  process.exit(1);
}

console.log("Tracking setup files and lesson wiring look OK.");