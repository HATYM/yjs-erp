"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { formatWon, parseWon } from "@/lib/money";
import { useAction } from "@/lib/use-action";
import { METHOD_LABEL, quickAmounts, TERMS, type DocKind } from "../lib";
import { cancelPaymentAction, deleteDocumentAction, registerPaymentAction, updatePaymentMemoAction } from "../server/actions";

const comma = (text: string) => { const v = parseWon(text); return v === null ? text : formatWon(v); };

/** 잔액이 바뀌면 부모가 key 를 바꿔 새 폼(새 idempotencyKey)으로 다시 만든다 */
export function PaymentForm({ kind, documentId, total, balance, docDate, today }: { kind: DocKind; documentId: string; total: string; balance: string; docDate: string; today: string }) {
  const t = TERMS[kind];
  const router = useRouter();
  const [key] = useState(() => crypto.randomUUID());
  const quick = quickAmounts(BigInt(total), BigInt(balance));
  const [amount, setAmount] = useState(formatWon(BigInt(balance)));
  const { busy, error, fields, run } = useAction(registerPaymentAction, () => router.refresh());
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run({ documentId, payDate: f.get("payDate"), method: f.get("method"), memo: f.get("memo"), amount, idempotencyKey: key });
  };
  return (
    <form method="post" onSubmit={submit} noValidate className="flex flex-col gap-2.5" aria-label={`${t.pay} 등록`}>
      <p className="text-[13px] font-bold">{t.pay} 등록 <span className="font-normal text-muted">· 잔액 안에서 여러 번 나눠 등록할 수 있습니다</span></p>
      <div className="grid grid-cols-2 gap-2.5 max-[560px]:grid-cols-1">
        <Field label={`${t.pay}일`} name="payDate" type="date" min={docDate} max={today} defaultValue={today} error={fields.payDate} />
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">방법
          <select name="method" className="w-full rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13.5px] text-ink">{Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <Field className="col-span-full" label={`${t.pay}액 (원)`} inputMode="numeric" value={amount} error={fields.amount} onChange={(e) => setAmount(e.target.value)} onBlur={(e) => setAmount(comma(e.target.value))} />
        <div className="col-span-full flex flex-wrap gap-1.5">
          <Button size="sm" onClick={() => setAmount(formatWon(quick.full))}>잔액 전액</Button>
          <Button size="sm" onClick={() => setAmount(formatWon(quick.half))}>절반</Button>
          <Button size="sm" disabled={quick.thirtyPercent === null} onClick={() => quick.thirtyPercent !== null && setAmount(formatWon(quick.thirtyPercent))}>합계의 30%</Button>
        </div>
        <Field className="col-span-full" label="메모" name="memo" maxLength={500} placeholder={`예: 2차 ${t.pay}`} />
      </div>
      <p role="alert" className="min-h-[1.2em] text-[12.5px] text-danger">{error && !fields.amount && !fields.payDate ? error.message : ""}</p>
      <Button type="submit" variant={t.tone} className="self-start" disabled={busy}>{busy ? "저장 중…" : `${t.pay} 등록`}</Button>
    </form>
  );
}

export function PaymentActions({ kind, paymentId, memo }: { kind: DocKind; paymentId: string; memo: string }) {
  const t = TERMS[kind];
  const router = useRouter();
  const [mode, setMode] = useState<"" | "memo" | "cancel">("");
  const done = () => { setMode(""); router.refresh(); };
  const cancel = useAction(cancelPaymentAction, done);
  const edit = useAction(updatePaymentMemoAction, done);
  const action = mode === "cancel" ? cancel : edit;
  if (!mode) return (
    <div className="flex justify-end gap-1">
      <Button size="sm" onClick={() => setMode("memo")}>메모 수정</Button>
      <Button size="sm" variant="danger" onClick={() => setMode("cancel")}>{t.pay} 취소</Button>
    </div>
  );
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = String(new FormData(e.currentTarget).get("text"));
    void action.run(mode === "cancel" ? { paymentId, reason: text } : { paymentId, memo: text });
  };
  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-2">
      <Field label={mode === "cancel" ? "취소 사유 (필수)" : "메모"} name="text" autoFocus maxLength={500} defaultValue={mode === "memo" ? memo : ""} error={action.fields.reason ?? action.error?.message} />
      <div className="flex gap-1">
        <Button size="sm" type="submit" variant={mode === "cancel" ? "danger" : "default"} disabled={action.busy}>{mode === "cancel" ? `${t.pay} 취소 확정` : "메모 저장"}</Button>
        <Button size="sm" onClick={() => setMode("")}>그만두기</Button>
      </div>
    </form>
  );
}

export function DeleteDocument({ id, version, docNo, closeHref }: { id: string; version: number; docNo: string; closeHref: string }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const { busy, error, run } = useAction(deleteDocumentAction, () => { router.push(closeHref, { scroll: false }); router.refresh(); });
  return (
    <>
      {armed
        ? <><Button size="sm" variant="danger" disabled={busy} onClick={() => void run({ id, version })}>{docNo} 삭제 확정</Button><Button size="sm" onClick={() => setArmed(false)}>그만두기</Button></>
        : <Button size="sm" variant="danger" onClick={() => setArmed(true)}>전표 삭제</Button>}
      {error && <p role="alert" className="w-full text-[12.5px] text-danger">{error.message}</p>}
    </>
  );
}
