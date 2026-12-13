"use client";
import { useState } from "react";
import { hardNavigate } from "@/lib/hard-navigate";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";

const post = (path: string, body: unknown) =>
  fetch(`/api/auth${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
const read = async (res: Response) => (await res.json().catch(() => ({}))) as { code?: string; message?: string; twoFactorRedirect?: boolean };

const OFFLINE = "서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.";
const SERVER = "서버에 문제가 생겼습니다. 잠시 후 다시 시도하세요.";

/** 인증 코드 단계 오류: 원인과 다음에 할 일 */
function codeError(status: number, code?: string, message?: string) {
  if (code === "INVALID_CODE") return "인증 코드가 맞지 않습니다. 메일의 6자리 숫자를 확인하고 다시 입력하세요.";
  if (code === "OTP_HAS_EXPIRED") return "인증 코드가 만료되었습니다. ‘코드 다시 받기’를 누르세요.";
  if (code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE") return "코드를 여러 번 틀렸습니다. ‘코드 다시 받기’로 새 코드를 받으세요.";
  if (code === "INVALID_TWO_FACTOR_COOKIE") return "로그인 확인 시간이 지났습니다. ‘처음으로’를 눌러 비밀번호부터 다시 입력하세요.";
  if (status === 429) return "요청이 너무 많습니다. 1분 뒤에 다시 시도하세요.";
  if (status === 403) return "사용이 중지된 계정입니다. 관리자에게 문의하세요.";
  if (status === 502 || status === 503) return message ?? SERVER; // 메일 발송 실패·설정 누락: 서버가 원인과 해결 방법을 보낸다
  if (status >= 500) return SERVER;
  return "인증하지 못했습니다. ‘처음으로’를 눌러 다시 로그인하세요.";
}

export function LoginForm() {
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"password" | "code">("password");
  // 코드 칸은 제어 입력(숫자만). 비밀번호 칸과 DOM 을 공유하면 입력한 비밀번호가 그대로 보이므로 form 에 key 를 따로 준다.
  const [code, setCode] = useState("");

  async function sendCode(to: string) {
    const res = await post("/two-factor/send-otp", {});
    if (!res) return setError(OFFLINE);
    if (!res.ok) { const j = await read(res); return setError(codeError(res.status, j.code, j.message)); }
    setInfo(`${to} 로 인증 코드를 보냈습니다. 메일이 보이지 않으면 스팸함도 확인하세요.`);
  }

  async function signIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const to = String(form.get("email") ?? "");
    setBusy(true);
    setError("");
    const res = await post("/sign-in/email", { email: to, password: form.get("password") });
    if (res?.ok) {
      if ((await read(res)).twoFactorRedirect) {
        setEmail(to);
        setCode("");
        setStep("code");
        await sendCode(to);
        return setBusy(false);
      }
      return hardNavigate("/");
    }
    setBusy(false);
    setError(
      !res ? OFFLINE
      : res.status === 429 ? "로그인 시도가 너무 많습니다. 1분 뒤에 다시 시도하세요."
      : res.status === 403 ? "사용이 중지된 계정입니다. 관리자에게 문의하세요."
      : res.status >= 500 ? SERVER
      : "이메일 또는 비밀번호가 맞지 않습니다. 확인하고 다시 입력하세요.");
  }

  async function verify(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (code.length !== 6) return setError("인증 코드는 숫자 6자리입니다. 메일의 코드를 그대로 입력하세요.");
    setBusy(true);
    setError("");
    const res = await post("/two-factor/verify-otp", { code });
    if (res?.ok) return hardNavigate("/");
    setBusy(false);
    if (!res) return setError(OFFLINE);
    const j = await read(res);
    setError(codeError(res.status, j.code, j.message));
  }

  async function resend() {
    setBusy(true);
    setError("");
    setInfo("");
    await sendCode(email);
    setBusy(false);
  }

  function restart() { setStep("password"); setCode(""); setError(""); setInfo(""); }

  if (step === "code")
    return (
      <form key="code" method="post" onSubmit={verify} className="flex flex-col gap-3" aria-label="인증 코드 입력" autoComplete="off">
        <p role="status" className="text-[13px] text-muted">{info || "메일로 인증 코드를 보내는 중입니다…"}</p>
        <Field label="메일로 받은 인증 코드" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="숫자 6자리" required autoFocus
          value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
        <p role="alert" className="min-h-[1.2em] text-[12.5px] text-danger">{error}</p>
        <Button type="submit" variant="primary" disabled={busy}>{busy ? "확인 중…" : "확인"}</Button>
        <div className="flex gap-2">
          <Button className="flex-1" disabled={busy} onClick={() => void resend()}>코드 다시 받기</Button>
          <Button className="flex-1" disabled={busy} onClick={restart}>처음으로</Button>
        </div>
        <p className="text-xs text-muted">코드는 5분 동안 쓸 수 있고, 로그인할 때마다 새로 받습니다.</p>
      </form>
    );

  return (
    <form key="password" method="post" onSubmit={signIn} className="flex flex-col gap-3">
      <Field label="이메일" name="email" type="email" autoComplete="username" required defaultValue={email} />
      <Field label="비밀번호" name="password" type="password" autoComplete="current-password" required />
      <p role="alert" className="min-h-[1.2em] text-[12.5px] text-danger">{error}</p>
      <Button type="submit" variant="primary" disabled={busy}>{busy ? "로그인 중…" : "로그인"}</Button>
    </form>
  );
}
