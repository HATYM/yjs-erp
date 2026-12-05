"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { addDays, isDateString } from "@/lib/clock";
import { formatWon, parseWon } from "@/lib/money";
import { useAction } from "@/lib/use-action";
import { calcVat, formatTaxInvoiceNo, normalizeTaxInvoiceNo, TAX_LABEL, TERMS, VAT_ADJUST_LIMIT, type DocKind, type TaxType, type VatRounding } from "../lib";
import { createDocumentAction, updateDocumentAction } from "../server/actions";

type Line = { itemName: string; spec: string; quantity: string; unitPrice: string };
type Partner = { id: string; name: string; termDays: number };
export type EditDoc = { id: string; version: number; partnerId: string; docDate: string; dueDate: string; taxType: TaxType; memo: string; taxInvoiceNo: string; vat: string; paid: string; partnerLocked: boolean; lines: Line[] };

const EMPTY: Line = { itemName: "", spec: "", quantity: "1", unitPrice: "" };
const comma = (text: string) => { const v = parseWon(text); return v === null ? text : formatWon(v); };
const supplyOf = (l: Line) => {
  const price = parseWon(l.unitPrice);
  return /^\d{1,7}$/.test(l.quantity) && price !== null && price > 0n ? BigInt(l.quantity) * price : 0n;
};

export function DocumentForm({ kind, partners, today, rounding, basePath, defaultPartner = "", doc }: {
  kind: DocKind; partners: Partner[]; today: string; rounding: VatRounding; basePath: string; defaultPartner?: string; doc?: EditDoc;
}) {
  const t = TERMS[kind];
  const router = useRouter();
  const initialPartner = doc?.partnerId ?? (partners.some((p) => p.id === defaultPartner) ? defaultPartner : "");
  const term = (id: string) => partners.find((p) => p.id === id)?.termDays ?? 30;
  const [key] = useState(() => crypto.randomUUID());
  const [partnerId, setPartner] = useState(initialPartner);
  const [docDate, setDocDate] = useState(doc?.docDate ?? today);
  const [dueDate, setDue] = useState(doc?.dueDate ?? addDays(today, term(initialPartner)));
  const [dueTouched, setDueTouched] = useState(!!doc);
  const [taxType, setTax] = useState<TaxType>(doc?.taxType ?? "TAXABLE");
  const [memo, setMemo] = useState(doc?.memo ?? "");
  const [taxInvoiceNo, setTaxInvoiceNo] = useState(doc?.taxInvoiceNo ? formatTaxInvoiceNo(doc.taxInvoiceNo) : "");
  const [lines, setLines] = useState<(Line & { id: number })[]>(() => (doc?.lines ?? [EMPTY]).map((l, id) => ({ ...l, unitPrice: comma(l.unitPrice), id })));
  const [nextId, setNextId] = useState(lines.length);

  const supply = lines.reduce((s, l) => s + supplyOf(l), 0n);
  const calculated = calcVat(supply, taxType, rounding);
  const [vatText, setVatText] = useState(() => (doc && BigInt(doc.vat) !== calculated ? formatWon(BigInt(doc.vat)) : ""));
  const vatEditable = kind === "PURCHASE" && taxType === "TAXABLE";
  const vat = vatEditable && vatText.trim() ? parseWon(vatText) ?? calculated : calculated;
  const total = supply + vat;

  const { busy, error, fields, run } = useAction<{ id: string; docNo: string }>(doc ? updateDocumentAction : createDocumentAction, (d) => {
    const url = new URL(basePath, window.location.origin);
    url.searchParams.set("doc", d.id);
    router.push(url.pathname + url.search, { scroll: false });
    router.refresh();
  });

  const applyDue = (date: string, id: string) => { if (!dueTouched && isDateString(date)) setDue(addDays(date, term(id))); };
  const setLine = (id: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const body = {
      partnerId, docDate, dueDate, taxType, memo, taxInvoiceNo,
      ...(vatEditable && vatText.trim() ? { vatOverride: vatText } : {}),
      lines: lines.map(({ itemName, spec, quantity, unitPrice }) => ({ itemName, spec, quantity: Number(quantity || "0"), unitPrice })),
    };
    void run(doc ? { ...body, id: doc.id, version: doc.version } : { ...body, kind, idempotencyKey: key });
  };
  const select = "w-full rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13.5px] text-ink disabled:opacity-60";
  const label = "flex flex-col gap-1 text-xs font-medium text-muted";

  return (
    <form method="post" onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2.5 max-[560px]:grid-cols-1">
        <label className={`${label} col-span-full`}>{t.party}
          <select className={select} value={partnerId} disabled={doc?.partnerLocked} onChange={(e) => { setPartner(e.target.value); applyDue(docDate, e.target.value); }}>
            <option value="">{t.party}를 선택하세요</option>
            {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {doc?.partnerLocked && <span>{t.pay} 이력이 있어 {t.party}를 바꿀 수 없습니다.</span>}
          {fields.partnerId && <span className="text-danger">{fields.partnerId}</span>}
        </label>
        <Field label="전표일" type="date" max={today} value={docDate} error={fields.docDate} onChange={(e) => { setDocDate(e.target.value); applyDue(e.target.value, partnerId); }} />
        <Field label={`${t.pay} 만기`} type="date" min={docDate} value={dueDate} error={fields.dueDate} onChange={(e) => { setDue(e.target.value); setDueTouched(true); }} />
        <label className={label}>과세 구분
          <select className={select} value={taxType} onChange={(e) => setTax(e.target.value as TaxType)}>
            {Object.entries(TAX_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <Field label="메모" value={memo} maxLength={500} onChange={(e) => setMemo(e.target.value)} />
        <Field className="col-span-full" label="전자세금계산서 승인번호 (선택)" inputMode="numeric" maxLength={40} placeholder="예: 20261205-41000000-12345678"
          value={taxInvoiceNo} error={fields.taxInvoiceNo} onChange={(e) => setTaxInvoiceNo(e.target.value)}
          onBlur={(e) => setTaxInvoiceNo(formatTaxInvoiceNo(normalizeTaxInvoiceNo(e.target.value)))} />
      </div>

      <div className="flex flex-col gap-2.5">
        <p className="text-[13px] font-bold">품목</p>
        {lines.map((l, i) => (
          <fieldset key={l.id} className="grid grid-cols-[1fr_1fr] gap-2 rounded-md border border-line p-3">
            <legend className="px-1 text-[11px] text-muted">{i + 1}번 품목</legend>
            <Field className="col-span-full" label="품목명" placeholder="예: 올플래시 스토리지" maxLength={200} value={l.itemName} error={fields[`lines.${i}.itemName`]} onChange={(e) => setLine(l.id, { itemName: e.target.value })} />
            <Field className="col-span-full" label="규격·사양" maxLength={500} value={l.spec} onChange={(e) => setLine(l.id, { spec: e.target.value })} />
            <Field label="수량" inputMode="numeric" value={l.quantity} error={fields[`lines.${i}.quantity`]} onChange={(e) => setLine(l.id, { quantity: e.target.value.trim() })} />
            <Field label="단가 (공급가, 원)" inputMode="numeric" placeholder="0" value={l.unitPrice} error={fields[`lines.${i}.unitPrice`]}
              onChange={(e) => setLine(l.id, { unitPrice: e.target.value })} onBlur={(e) => setLine(l.id, { unitPrice: comma(e.target.value) })} />
            <span className="num self-center text-[13px]">{formatWon(supplyOf(l))}원</span>
            {lines.length > 1 && <Button size="sm" className="justify-self-end" onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))}>이 품목 빼기</Button>}
          </fieldset>
        ))}
        <Button size="sm" className="self-start" onClick={() => { setLines((ls) => [...ls, { ...EMPTY, id: nextId }]); setNextId((n) => n + 1); }}>+ 품목 추가</Button>
      </div>

      {vatEditable && <Field label={`부가세 직접 입력 (세금계산서와 다를 때만, ±${VAT_ADJUST_LIMIT}원)`} inputMode="numeric" placeholder={formatWon(calculated)} value={vatText} error={fields.vatOverride}
        onChange={(e) => setVatText(e.target.value)} onBlur={(e) => setVatText(comma(e.target.value))} />}
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 rounded-md bg-sunk px-3 py-2.5 text-[13px]" data-testid="calc">
        <dt>공급가</dt><dd className="num text-right">{formatWon(supply)}</dd>
        <dt>부가세 {taxType === "TAXABLE" ? "10%" : TAX_LABEL[taxType]}</dt><dd className="num text-right">{formatWon(vat)}</dd>
        <dt className="font-bold">합계</dt><dd className="num text-right font-bold">{formatWon(total)}</dd>
      </dl>
      {doc && total < BigInt(doc.paid) && <p className="text-[12.5px] text-danger">합계는 이미 등록된 {t.pay}액 {formatWon(BigInt(doc.paid))}원보다 작을 수 없습니다.</p>}
      <p role="alert" className="min-h-[1.2em] text-[12.5px] text-danger">{fields.lines ?? (error && Object.keys(fields).length === 0 ? error.message : "")}</p>
      <Button type="submit" variant={t.tone} className="self-start" disabled={busy}>{busy ? "저장 중…" : doc ? `${t.doc} 수정 저장` : `${t.doc} 등록 → ${t.title}에 반영`}</Button>
    </form>
  );
}
