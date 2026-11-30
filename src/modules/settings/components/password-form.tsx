"use client";
import { useState } from "react";
import { hardNavigate } from "@/lib/hard-navigate";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import type { ActionResult } from "@/lib/action-core";
import { changePasswordAction } from "../server/actions";

export function PasswordForm() {
  const [result, setResult] = useState<ActionResult<null> | null>(null);
  const [busy, setBusy] = useState(false);
  const fields = result && !result.ok ? result.fields : undefined;
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    const r = await changePasswordAction(Object.fromEntries(form)).catch(() =>
      ({ ok: false, code: "NETWORK", message: "서버에 연결하지 못했습니다. 다시 시도하세요." }) as const);
    if (r.ok) return hardNavigate("/");
    setBusy(false);
    setResult(r);
  }
  return (
    <form method="post" onSubmit={submit} className="flex max-w-[360px] flex-col gap-3 p-[18px]">
      <Field label="현재 비밀번호" name="current" type="password" autoComplete="current-password" required error={fields?.current} />
      <Field label="새 비밀번호 (10자 이상)" name="next" type="password" autoComplete="new-password" required minLength={10} error={fields?.next} />
      <Field label="새 비밀번호 확인" name="confirm" type="password" autoComplete="new-password" required error={fields?.confirm} />
      <p role="alert" className="min-h-[1.2em] text-[12.5px] text-danger">{result && !result.ok && !fields ? result.message : ""}</p>
      <Button type="submit" variant="primary" disabled={busy}>비밀번호 변경</Button>
    </form>
  );
}
