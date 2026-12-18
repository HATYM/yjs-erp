import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import nodemailer, { type Transporter } from "nodemailer";

type Env = Record<string, string | undefined>;

/** 회사 메일(Google Workspace) SMTP. 값은 Vercel 환경 변수에만 둔다. 비밀번호는 Google 앱 비밀번호 */
export const SMTP_KEYS = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "MAIL_FROM"] as const;

export const missingMailConfig = (env: Env = process.env): string[] => SMTP_KEYS.filter((k) => !env[k]?.trim());

/**
 * 메일을 어떻게 보낼지. smtp: 실제 발송. outbox: 테스트(E2E)가 코드를 읽도록 파일로 남긴다(Vercel 에서는 쓰지 않음).
 * console: 개발 서버 터미널에 출력. none: 설정이 빠져 보낼 수 없다.
 */
export function mailMode(env: Env = process.env): "smtp" | "outbox" | "console" | "none" {
  if (missingMailConfig(env).length === 0) return "smtp";
  if (env.MAIL_OUTBOX_DIR && !env.VERCEL) return "outbox";
  if (env.NODE_ENV === "development") return "console";
  return "none";
}

export const MAIL_NOT_CONFIGURED = "인증 코드 메일을 보낼 수 없습니다. 관리자가 Vercel 에 SMTP_HOST·SMTP_PORT·SMTP_USER·SMTP_PASS·MAIL_FROM 을 넣었는지 확인하세요.";

export function otpMail(code: string, minutes: number) {
  return {
    subject: `[용진솔루션] 로그인 인증 코드 ${code}`,
    text: [
      "용진솔루션 통합 업무 시스템 로그인 인증 코드입니다.",
      "",
      `인증 코드: ${code}`,
      "",
      `${minutes}분 안에 로그인 화면에 입력하세요.`,
      "직접 로그인하지 않았다면 비밀번호가 알려졌을 수 있습니다. 비밀번호를 바꾸고 관리자에게 알려 주세요.",
    ].join("\n"),
  };
}

export type MailAttachment = { filename: string; content: Buffer; contentType?: string };
/**
 * html·첨부·답장 주소(replyTo)·보내는 사람 이름(fromName)은 선택. 본문 글(text)은 html 을 못 보는 메일 프로그램용으로 항상 넣는다.
 * fromName 을 주면 받는 쪽에 그 이름으로 보인다(주소는 MAIL_FROM 그대로).
 */
type Message = { to: string; subject: string; text: string; html?: string; replyTo?: string; fromName?: string; attachments?: MailAttachment[] };

/** 보내는 사람 머리글. MAIL_FROM("이름 <주소>" 또는 주소)의 주소에 fromName 을 붙인다. 이름이 없으면 MAIL_FROM 그대로 */
export function fromHeader(mailFrom: string, fromName?: string): string | { name: string; address: string } {
  const from = mailFrom.trim();
  const name = fromName?.replace(/[\r\n<>"]/g, " ").trim();
  if (!name) return from;
  return { name, address: (/<([^>]+)>/.exec(from)?.[1] ?? from).trim() };
}

const store = globalThis as unknown as { yjsMailer?: { key: string; transport: Transporter } };

/** 메일 한 통을 보낸다. 실패하면 원인을 담은 오류를 던진다(오류 메시지에 비밀번호·코드는 넣지 않는다) */
export async function sendMail(msg: Message, env: Env = process.env): Promise<void> {
  const mode = mailMode(env);
  if (mode === "none") throw new Error(MAIL_NOT_CONFIGURED);
  if (mode === "outbox") {
    const dir = env.MAIL_OUTBOX_DIR!;
    await mkdir(dir, { recursive: true });
    const attachments = msg.attachments?.map((a) => ({ filename: a.filename, contentType: a.contentType, base64: a.content.toString("base64") }));
    await writeFile(join(dir, `${msg.to.toLowerCase()}.json`), JSON.stringify({ ...msg, attachments, at: Date.now() }));
    return;
  }
  if (mode === "console") {
    console.info(`[개발 메일] 받는 사람 ${msg.to} · ${msg.subject}`);
    return;
  }
  const port = Number(env.SMTP_PORT);
  const key = [env.SMTP_HOST, port, env.SMTP_USER, env.SMTP_PASS].join("\n");
  if (store.yjsMailer?.key !== key) store.yjsMailer = { key, transport: nodemailer.createTransport({
    host: env.SMTP_HOST!.trim(),
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user: env.SMTP_USER!.trim(), pass: env.SMTP_PASS!.replace(/\s/g, "") },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  }) };
  try {
    await store.yjsMailer.transport.sendMail({
      from: fromHeader(env.MAIL_FROM!, msg.fromName), to: msg.to, subject: msg.subject, text: msg.text,
      ...(msg.html && { html: msg.html }), ...(msg.replyTo && { replyTo: msg.replyTo }), ...(msg.attachments && { attachments: msg.attachments }),
    });
  } catch (e) {
    const code = (e as { code?: string }).code;
    throw new Error(code === "EAUTH"
      ? "메일 서버 로그인에 실패했습니다. 관리자가 SMTP_USER 와 Google 앱 비밀번호(SMTP_PASS)를 확인하세요."
      : `메일 서버에 연결하지 못했습니다(${code ?? "알 수 없음"}). 잠시 후 다시 시도하고, 계속되면 관리자가 SMTP 설정을 확인하세요.`);
  }
}
