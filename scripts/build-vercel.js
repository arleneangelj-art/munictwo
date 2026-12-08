"use strict";

const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const outputDirectory = path.join(projectRoot, "dist");
const requiredFiles = ["index.html", "app.js", "offline-merge.js", "styles.css"];
const imageExtensions = new Set([".avif", ".gif", ".ico", ".jpeg", ".jpg", ".png", ".svg", ".webp"]);

for (const file of requiredFiles) {
  const sourcePath = path.join(projectRoot, file);
  if (!fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
    throw new Error(`Required website file is missing: ${file}`);
  }
}

const imageFiles = fs.readdirSync(projectRoot, { withFileTypes: true })
  .filter((entry) => entry.isFile() && imageExtensions.has(path.extname(entry.name).toLowerCase()))
  .map((entry) => entry.name);
const filesToCopy = [...requiredFiles, ...imageFiles];

fs.rmSync(outputDirectory, { recursive: true, force: true });
fs.mkdirSync(outputDirectory, { recursive: true });

for (const file of filesToCopy) {
  fs.copyFileSync(path.join(projectRoot, file), path.join(outputDirectory, file));
}

console.log(`Built static website in dist (${filesToCopy.length} files).`);
