import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

/** 把三处版本号临时改为 <当前版本>-dev.<短sha>，用于分支/测试构建（不改 git 状态）。 */
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const base = String(pkg.version ?? "").replace(/-dev\.[0-9a-f]+$/i, "");
const sha = execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { encoding: "utf8" }).trim();
const dev = `${base}-dev.${sha}`;

for (const file of ["package.json", "komari-theme.json"]) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  data.version = dev;
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
lock.version = dev;
if (lock.packages && lock.packages[""]) lock.packages[""].version = dev;
writeFileSync("package-lock.json", JSON.stringify(lock, null, 2) + "\n");
console.log(`dev version: ${dev}`);
