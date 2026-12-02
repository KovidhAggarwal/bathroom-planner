/**
 * Publishes a new version of the desktop app. Every installed copy sees it the next time it
 * opens (with internet) and offers to update itself.
 *
 *   pnpm app:release -- --notes "Brand dropdown, PDF report"
 *
 * Before running: raise "version" in apps/desktop/src-tauri/tauri.conf.json (e.g. 0.2.0 -> 0.3.0).
 * Needs: the signing key at %USERPROFILE%\.tauri\bathroom-planner.key (KEEP A BACKUP: without it
 * no update can ever be sent to the shops again), and a GitHub login (git's saved one is used).
 */
import { execSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = "KovidhAggarwal/bathroom-planner-releases";
const HERE = dirname(fileURLToPath(import.meta.url));
const TAURI = resolve(HERE, "../src-tauri");
const KEY = process.env.BP_SIGNING_KEY ?? join(homedir(), ".tauri", "bathroom-planner.key");

const args = process.argv.slice(2);
const notesAt = args.indexOf("--notes");
const notes = notesAt >= 0 ? (args[notesAt + 1] ?? "") : "";
const skipBuild = args.includes("--skip-build");

const version = JSON.parse(readFileSync(join(TAURI, "tauri.conf.json"), "utf8")).version;
const tag = `v${version}`;
const fail = (msg) => {
  console.error(`\n${msg}`);
  process.exit(1);
};

if (!existsSync(KEY)) fail(`Signing key not found at ${KEY}`);

function githubToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  const out = execSync("git credential fill", {
    input: "protocol=https\nhost=github.com\n\n",
    encoding: "utf8",
  });
  const t = out.match(/^password=(.+)$/m)?.[1];
  if (!t) fail("No GitHub login found. Sign in to GitHub with git once, or set GITHUB_TOKEN.");
  return t;
}
const token = githubToken();
const gh = async (url, init = {}) => {
  const r = await fetch(url.startsWith("http") ? url : `https://api.github.com${url}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      ...init.headers,
    },
  });
  if (!r.ok && r.status !== 404) fail(`GitHub said ${r.status}: ${await r.text()}`);
  return r.status === 404 ? null : r.json();
};

if (await gh(`/repos/${REPO}/releases/tags/${tag}`))
  fail(`${tag} is already published. Raise "version" in tauri.conf.json first.`);

if (!skipBuild) {
  console.log(`== Building ${tag} (signed)`);
  execSync("pnpm app:build", {
    cwd: resolve(HERE, ".."),
    stdio: "inherit",
    env: {
      ...process.env,
      TAURI_SIGNING_PRIVATE_KEY: readFileSync(KEY, "utf8"),
      TAURI_SIGNING_PRIVATE_KEY_PASSWORD: process.env.BP_SIGNING_PASSWORD ?? "",
    },
  });
}

const NSIS = join(TAURI, "target/release/bundle/nsis");
const productName = JSON.parse(readFileSync(join(TAURI, "tauri.conf.json"), "utf8")).productName;
const exe = join(NSIS, `${productName}_${version}_x64-setup.exe`);
if (!existsSync(exe) || !existsSync(`${exe}.sig`)) fail(`Built files not found in ${NSIS}`);
// GitHub turns spaces in file names into dots; use our own clean name instead
const assetName = `Fitkari-${version}-Setup.exe`;
const downloadUrl = `https://github.com/${REPO}/releases/download/${tag}/${assetName}`;

const latest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": { signature: readFileSync(`${exe}.sig`, "utf8").trim(), url: downloadUrl },
  },
};
const latestFile = join(NSIS, "latest.json");
writeFileSync(latestFile, JSON.stringify(latest, null, 2));

console.log(`== Publishing ${tag} to github.com/${REPO}`);
const release = await gh(`/repos/${REPO}/releases`, {
  method: "POST",
  body: JSON.stringify({
    tag_name: tag,
    name: `Fitकारी ${version}`,
    body: `${notes || "Updates and fixes."}\n\n**New shop?** Download **${assetName}** below and run it.\nAlready installed? The app updates itself when it opens.\n\nIf Windows says "Windows protected your PC", click **More info** and then **Run anyway** (shown once, because the app is new).`,
  }),
});
const upload = async (file, name, type) => {
  const size = statSync(file).size;
  console.log(`   uploading ${name} (${(size / 1e6).toFixed(1)} MB)`);
  const url = release.upload_url.replace(/\{.*\}$/, `?name=${encodeURIComponent(name)}`);
  await gh(url, {
    method: "POST",
    headers: { "Content-Type": type, "Content-Length": String(size) },
    body: readFileSync(file),
  });
};
await upload(exe, assetName, "application/octet-stream");
await upload(`${exe}.sig`, `${assetName}.sig`, "text/plain");
await upload(latestFile, "latest.json", "application/json");

console.log(`\nDone. ${release.html_url}`);
console.log("Installed apps will offer this update the next time they open.");
