"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Money } from "@/components/money";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { formatWon, parseWon } from "@/lib/money";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { allocateOldestFirst, METHOD_LABEL, TERMS, type DocKind, type DocStatus } from "../lib";
import { registerPartnerPaymentAction } from "../server/actions";
const th = "border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-muted";
const td = "border-b border-line px-2.5 py-2";

export type OpenDoc = { id: string; docNo: string; docDate: string; dueDate: string; total: string; balance: string; status: DocStatus };

const won = (text: string) => parseWon(text) ?? 0n;

/**
 * 거래처 한 곳의 수금·지급 한 건을 입력한다. 금액을 넣으면 만기가 빠른 전표부터 채우고, 전표별 금액은 직접 고칠 수 있다.
 * 잔액이 바뀌면 부모가 key 를 바꿔 새 폼(새 idempotencyKey)으로 다시 만든다.
 */
export function PartnerPaymentForm({ kind, partnerId, docs, today, doneHref }: { kind: DocKind; partnerId: string; docs: OpenDoc[]; today: string; doneHref: string }) {
  const t = TERMS[kind];
  const router = useRouter();
  const [key] = useState(() => crypto.randomUUID());
  const open = docs.map((d) => ({ ...d, balance: BigInt(d.balance) }));
  const totalBalance = open.reduce((s, d) => s + d.balance, 0n);
  const [amount, setAmount] = useState("");
  const [rows, setRows] = useState<Record<string, string>>({});
  const { busy, error, fields, run } = useAction(registerPartnerPaymentAction, (r) => router.replace(`${doneHref}&done=${r.id}`, { scroll: false }));

  const fill = (value: bigint) => {
    const { rows: split } = allocateOldestFirst(value, open);
    setRows(Object.fromEntries(split.map((r) => [r.id, r.amount ? formatWon(r.amount) : ""])));
  };
  const onAmount = (text: string) => { setAmount(text); fill(won(text)); };
  const onRow = (id: string, text: string) => {
    const next = { ...rows, [id]: text };
    setRows(next);
    const sum = open.reduce((s, d) => s + won(next[d.id] ?? ""), 0n);
    setAmount(sum ? formatWon(sum) : "");
  };
  const sum = open.reduce((s, d) => s + won(rows[d.id] ?? ""), 0n);
  const entered = won(amount);
  const over = open.filter((d) => won(rows[d.id] ?? "") > d.balance);
  const problem = entered > totalBalance ? `${t.pay}액이 잔액 합계 ${formatWon(totalBalance)}원보다 큽니다. 잔액 이하로 입력하세요.`
    : over.length ? `${over.map((d) => d.docNo).join(", ")} 의 금액이 잔액보다 큽니다. 잔액 이하로 고치세요.`
    : "";

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (problem) return;
    const f = new FormData(e.currentTarget);
    void run({
      kind, partnerId, payDate: f.get("payDate"), method: f.get("method"), memo: f.get("memo"), idempotencyKey: key,
      allocations: open.filter((d) => won(rows[d.id] ?? "") > 0n).map((d) => ({ documentId: d.id, amount: (rows[d.id] ?? "").replace(/,/g, "") })),
    });
  };

  return (
    <form method="post" onSubmit={submit} noValidate className="flex flex-col gap-3 px-[18px] py-4" aria-label={`${t.pay} 등록`}>
      <div className="grid grid-cols-[160px_140px_minmax(0,1fr)] gap-2.5 max-[700px]:grid-cols-1">
        <Field label={`${t.pay}일`} name="payDate" type="date" max={today} defaultValue={today} error={fields.payDate} />
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">방법
          <select name="method" className="w-full rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13.5px] text-ink">{Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <Field label="메모" name="memo" maxLength={500} placeholder={`예: 11월분 ${t.pay}`} />
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Field className="w-[220px]" label={`${t.pay}액 (원)`} inputMode="numeric" value={amount} error={fields.amount}
          onChange={(e) => onAmount(e.target.value)} onBlur={(e) => { const v = parseWon(e.target.value); if (v !== null) setAmount(formatWon(v)); }} />
        <Button size="sm" onClick={() => { setAmount(formatWon(totalBalance)); fill(totalBalance); }}>잔액 전액</Button>
        <Button size="sm" onClick={() => fill(entered)}>오래된 전표부터 다시 나누기</Button>
        <span className="text-xs text-muted">금액을 넣으면 만기가 빠른 전표부터 자동으로 나눕니다. 전표별 금액은 직접 고칠 수 있습니다.</span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[13px]" data-testid="allocations">
          <thead><tr>{["전표번호", "전표일", "만기", "상태", "합계", "잔액", `이번 ${t.pay}액`, `${t.pay} 후 잔액`].map((h, i) => <th key={h} className={cn(th, i >= 4 && "text-right")}>{h}</th>)}</tr></thead>
          <tbody>
            {open.map((d) => {
              const v = won(rows[d.id] ?? "");
              const bad = v > d.balance;
              return (
                <tr key={d.id} className={cn(v > 0n && (kind === "SALES" ? "bg-ar-tint" : "bg-ap-tint"))}>
                  <td className={cn(td, "num whitespace-nowrap")}>{d.docNo}</td>
                  <td className={cn(td, "num whitespace-nowrap")}>{d.docDate}</td>
                  <td className={cn(td, "num whitespace-nowrap")}>{d.dueDate}</td>
                  <td className={td}><StatusBadge status={d.status} kind={kind} /></td>
                  <td className={cn(td, "text-right")}><Money value={BigInt(d.total)} /></td>
                  <td className={cn(td, "text-right")}><Money value={d.balance} /></td>
                  <td className={cn(td, "text-right")}>
                    <input aria-label={`${d.docNo} ${t.pay}액`} inputMode="numeric" value={rows[d.id] ?? ""} placeholder="0" aria-invalid={bad}
                      onChange={(e) => onRow(d.id, e.target.value)} onBlur={(e) => { const x = parseWon(e.target.value); if (x !== null) onRow(d.id, x ? formatWon(x) : ""); }}
                      className="num w-[130px] rounded-sm border border-line bg-surface px-2 py-1 text-right aria-invalid:border-danger" />
                  </td>
                  <td className={cn(td, "text-right", bad && "text-danger")}><Money value={d.balance - v} /></td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="bg-sunk font-bold">
            <tr>
              <td className={td} colSpan={5}>합계 {open.length}건</td>
              <td className={cn(td, "text-right")}><Money value={totalBalance} /></td>
              <td className={cn(td, "text-right")} data-testid="allocated"><Money value={sum} /></td>
              <td className={cn(td, "text-right")}><Money value={totalBalance - sum} /></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <p role="alert" className="min-h-[1.2em] text-[12.5px] text-danger">{problem || (error && !fields.amount && !fields.payDate ? error.message : "")}</p>
      <Button type="submit" variant={t.tone} className="self-start" disabled={busy || !!problem || sum === 0n}>
        {busy ? "저장 중…" : `${formatWon(sum)}원 ${t.pay} 등록`}
      </Button>
    </form>
  );
}
