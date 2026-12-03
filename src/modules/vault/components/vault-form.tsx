"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { useAction } from "@/lib/use-action";
import { createCredentialAction, updateCredentialAction } from "../server/actions";

type Values = { siteName: string; url: string; username: string; recordDate: string; note1: string; note2: string };

export function VaultForm({ item, today, closeHref }: { item?: Values & { id: string; version: number }; today: string; closeHref: string }) {
  const router = useRouter();
  const [v, set] = useState<Values & { password: string }>({ siteName: "", url: "", username: "", recordDate: today, note1: "", note2: "", ...item, password: "" });
  const [show, setShow] = useState(false);
  const { busy, error, fields, run } = useAction(item ? updateCredentialAction : createCredentialAction, () => { router.push(closeHref, { scroll: false }); router.refresh(); });
  const field = (key: keyof Values, label: string, extra: React.ComponentProps<"input"> = {}) => (
    <Field label={label} value={v[key]} error={fields[key]} onChange={(e) => set({ ...v, [key]: e.target.value })} {...extra} />
  );
  return (
    <form method="post" noValidate autoComplete="off" className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void run(item ? { ...v, id: item.id, version: item.version } : v); }}>
      {field("siteName", "사이트명", { maxLength: 100 })}
      {field("url", "사이트 주소", { placeholder: "https://", inputMode: "url" })}
      {field("username", "아이디", { autoComplete: "off" })}
      <div className="flex items-end gap-2">
        <Field className="flex-1" label={item ? "비밀번호 (바꿀 때만 입력)" : "비밀번호"} type={show ? "text" : "password"} autoComplete="new-password"
          value={v.password} error={fields.password} onChange={(e) => set({ ...v, password: e.target.value })} />
        <Button size="sm" className="mb-1" onClick={() => setShow((s) => !s)}>{show ? "가리기" : "보이기"}</Button>
      </div>
      {field("recordDate", "일자", { type: "date" })}
      {field("note1", "비고1", { maxLength: 500 })}
      {field("note2", "비고2", { maxLength: 500 })}
      <p className="text-xs text-muted">비밀번호는 암호화해 저장합니다. 볼 때마다 감사 로그에 남습니다.</p>
      <p role="alert" className="min-h-[1.2em] text-[12.5px] text-danger">{error && !Object.keys(fields).length ? error.message : ""}</p>
      <Button type="submit" variant="primary" className="self-start" disabled={busy}>{busy ? "저장 중…" : item ? "수정 저장" : "등록"}</Button>
    </form>
  );
}
