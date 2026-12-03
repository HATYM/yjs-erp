/**
 * .env.vercel 의 5개 값을 Vercel 프로젝트의 Production 환경 변수로 저장하고 다시 배포한다.
 * 사람이 직접 실행한다. 값은 표준 입력으로만 넘기고 화면·명령줄·기록에 남기지 않는다.
 * 사용: node scripts/push-vercel-env.mjs <프로젝트> <팀> <https://접속주소> [.env.vercel | .env.vault]
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import dotenv from "dotenv";

const DEFAULT_KEYS = ["DATABASE_URL", "DATABASE_CA_CERT", "DB_POOL_MAX", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL"];
const LOG = "push-vercel-env.log";
const [project, scope, site, file = ".env.vercel"] = process.argv.slice(2);
// 시험할 때만 가짜 도구로 바꾼다. 평소에는 버전을 고정한 공식 CLI 를 쓴다.
const CLI = process.env.YJS_FAKE_VERCEL ? `node "${process.env.YJS_FAKE_VERCEL}"` : "npx --yes vercel@68.0.0";
const steps = [];
const say = (text) => { steps.push(text); console.log(text); };

function finish(code) {
  writeFileSync(LOG, [new Date().toISOString(), `exit=${code}`, ...steps, ""].join("\n"));
  process.exit(code);
}
if (![project, scope].every((v) => /^[a-z0-9-]+$/.test(v ?? "")) || !/^https:\/\/[a-z0-9.-]+$/.test(site ?? "")) {
  say("사용법: node scripts/push-vercel-env.mjs <프로젝트> <팀> <https://접속주소>");
  finish(2);
}

let env;
if (![".env.vercel", ".env.vault"].includes(file)) { say("파일은 .env.vercel 또는 .env.vault 만 쓸 수 있습니다."); finish(2); }
try { env = dotenv.parse(readFileSync(file)); } catch { say(`${file} 을 읽지 못했습니다.`); finish(2); }
const KEYS = file === ".env.vault" ? ["VAULT_KEY"] : DEFAULT_KEYS;
const bad = KEYS.filter((k) => !env[k]);
if (bad.length) { say(`${file} 에 빠진 항목: ${bad.join(", ")}`); finish(2); }

// vercel link 가 만드는 파일이 프로젝트 폴더를 건드리지 않도록 임시 폴더에서 실행한다.
const cwd = mkdtempSync(path.join(tmpdir(), "yjs-vercel-"));
const clean = (s) => KEYS.reduce((t, k) => (env[k].length > 5 ? t.replaceAll(env[k], "***") : t), s ?? "");
const run = (args, input) => {
  const r = spawnSync(`${CLI} ${args} --cwd "${cwd}"`, {
    shell: true, encoding: "utf8", input, stdio: [input === undefined ? "inherit" : "pipe", input === undefined ? "inherit" : "pipe", input === undefined ? "inherit" : "pipe"],
  });
  return { ok: r.status === 0, out: clean(`${r.stdout ?? ""}${r.stderr ?? ""}`) };
};
const fail = (text, out = "") => { say(text); if (out) say(out.trim().slice(-600)); rmSync(cwd, { recursive: true, force: true }); finish(1); };

console.log("1/4 Vercel 로그인. 브라우저가 열리면 Chrome 에서 쓰는 Vercel 계정으로 승인하세요.");
if (!run("whoami", "").ok && !run("login").ok) fail("Vercel 로그인을 마치지 못했습니다. 다시 실행하세요.");
say("1/4 로그인됨");
const link = run(`link --yes --project ${project} --scope ${scope}`, "");
if (!link.ok) fail("2/4 프로젝트를 찾지 못했습니다. 로그인한 계정이 맞는지 확인하세요.", link.out);
say("2/4 프로젝트 연결됨");

const rl = createInterface({ input: process.stdin, output: process.stdout });
const answer = await rl.question(`${scope}/${project} 의 Production 에 변수 ${KEYS.length}개(${KEYS.join(", ")})를 저장하고 ${site} 를 다시 배포합니다. 계속하려면 yes 를 입력하세요: `);
rl.close();
if (answer.trim().toLowerCase() !== "yes") fail("취소했습니다. 저장한 것이 없습니다.");

for (const key of KEYS) {
  const r = run(`env add ${key} --environment production --project ${project} --sensitive --force --yes --scope ${scope}`, env[key]);
  if (!r.ok) fail(`3/4 ${key} 저장 실패`, r.out);
}
const list = run(`env ls --environment production --project ${project} --scope ${scope}`, "");
const absent = KEYS.filter((k) => !new RegExp(`\\b${k}\\b`).test(list.out));
if (!list.ok || absent.length) fail(`3/4 저장을 확인하지 못했습니다: ${absent.join(", ")}`, list.ok ? "" : list.out);
say(`3/4 변수 ${KEYS.length}개가 Production 에 저장됨`);

const deploy = run(`redeploy ${site} --scope ${scope}`, "");
if (!deploy.ok) fail("4/4 변수는 저장했지만 다시 배포하지 못했습니다. Claude 에게 재배포를 요청하세요.", deploy.out);
say("4/4 다시 배포함");
rmSync(cwd, { recursive: true, force: true });
finish(0);
