"use client";
import { useState } from "react";
import { hardNavigate } from "@/lib/hard-navigate";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";

export function LoginForm() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    const res = await fetch("/api/auth/sign-in/email", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
    }).catch(() => null);
    if (res?.ok) return hardNavigate("/");
    setBusy(false);
    setError(
      !res ? "서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요."
      : res.status === 429 ? "로그인 시도가 너무 많습니다. 1분 뒤에 다시 시도하세요."
      : res.status === 403 ? "사용이 중지된 계정입니다. 관리자에게 문의하세요."
      : res.status >= 500 ? "서버에 문제가 생겼습니다. 잠시 후 다시 시도하세요."
      : "이메일 또는 비밀번호가 맞지 않습니다. 확인하고 다시 입력하세요.");
  }
  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-3">
      <Field label="이메일" name="email" type="email" autoComplete="username" required />
      <Field label="비밀번호" name="password" type="password" autoComplete="current-password" required />
      <p role="alert" className="min-h-[1.2em] text-[12.5px] text-danger">{error}</p>
      <Button type="submit" variant="primary" disabled={busy}>{busy ? "로그인 중…" : "로그인"}</Button>
    </form>
  );
}
