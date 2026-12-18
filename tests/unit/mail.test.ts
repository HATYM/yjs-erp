import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fromHeader, mailMode, missingMailConfig, otpMail, sendMail } from "@/lib/mail";

const smtp = { SMTP_HOST: "smtp.gmail.com", SMTP_PORT: "465", SMTP_USER: "noreply@example.test", SMTP_PASS: "x", MAIL_FROM: "용진솔루션 <noreply@example.test>" };

describe("메일 설정", () => {
  it("다섯 값이 모두 있어야 SMTP 로 보낸다", () => {
    expect(mailMode(smtp)).toBe("smtp");
    expect(missingMailConfig({ ...smtp, SMTP_PASS: " " })).toEqual(["SMTP_PASS"]);
    expect(mailMode({ ...smtp, SMTP_PASS: "", NODE_ENV: "production" })).toBe("none");
  });
  it("테스트 파일함은 Vercel 에서 쓰지 않는다", () => {
    expect(mailMode({ MAIL_OUTBOX_DIR: "x", NODE_ENV: "production" })).toBe("outbox");
    expect(mailMode({ MAIL_OUTBOX_DIR: "x", VERCEL: "1", NODE_ENV: "production" })).toBe("none");
    expect(mailMode({ NODE_ENV: "development" })).toBe("console");
  });
  it("설정이 없으면 원인과 해결 방법", async () => {
    await expect(sendMail({ to: "a@example.test", subject: "s", text: "t" }, { NODE_ENV: "production" })).rejects.toThrow(/Vercel 에 SMTP_HOST/);
  });
  it("인증 코드 메일 문구", () => {
    const m = otpMail("012345", 5);
    expect(m.subject).toBe("[용진솔루션] 로그인 인증 코드 012345");
    expect(m.text).toContain("인증 코드: 012345");
    expect(m.text).toContain("5분 안에");
  });
  it("파일함에 받는 사람별로 남긴다", async () => {
    const dir = mkdtempSync(join(tmpdir(), "yjs-mail-"));
    try {
      await sendMail({ to: "A@Example.test", subject: "s", text: "t" }, { MAIL_OUTBOX_DIR: dir });
      expect(JSON.parse(readFileSync(join(dir, "a@example.test.json"), "utf8"))).toMatchObject({ to: "A@Example.test", subject: "s", text: "t" });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("보내는 사람 이름", () => {
  it("MAIL_FROM 의 주소에 보낸 직원 이름을 붙인다", () => {
    expect(fromHeader("noreply@example.test", "홍길동")).toEqual({ name: "홍길동", address: "noreply@example.test" });
    expect(fromHeader("용진솔루션 <noreply@example.test>", "홍길동")).toEqual({ name: "홍길동", address: "noreply@example.test" });
    expect(fromHeader(" 용진솔루션 <noreply@example.test> ")).toBe("용진솔루션 <noreply@example.test>");
    expect(fromHeader("noreply@example.test", "  ")).toBe("noreply@example.test");
    expect(fromHeader("noreply@example.test", "홍\r\n<길동>")).toEqual({ name: "홍   길동", address: "noreply@example.test" });
  });
});
