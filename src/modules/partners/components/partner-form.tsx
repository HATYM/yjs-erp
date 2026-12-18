"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { useAction } from "@/lib/use-action";
import { formatBizNo, hasValidCheckDigit, normalizeBizNo } from "../lib";
import { createPartnerAction, updatePartnerAction } from "../server/actions";

export type PartnerValues = { name: string; bizNo: string; ceo: string; contact: string; phone: string; email: string; address: string; memo: string; isSales: boolean; isPurchase: boolean; isActive: boolean; termDays: number; sourcing?: string };
const EMPTY: PartnerValues = { name: "", bizNo: "", ceo: "", contact: "", phone: "", email: "", address: "", memo: "", isSales: false, isPurchase: false, isActive: true, termDays: 30, sourcing: "" };

export function PartnerForm({ partner, closeHref }: { partner?: PartnerValues & { id: string; version: number }; closeHref: string }) {
  const router = useRouter();
  const [v, set] = useState({ ...EMPTY, ...partner, bizNo: formatBizNo(partner?.bizNo ?? ""), termDays: String(partner?.termDays ?? 30) });
  const { busy, error, fields, run } = useAction(partner ? updatePartnerAction : createPartnerAction, () => { router.push(closeHref, { scroll: false }); router.refresh(); });
  const digits = normalizeBizNo(v.bizNo);
  const input = (key: "name" | "ceo" | "contact" | "phone" | "email" | "address" | "memo", label: string, wide = false) => (
    <Field label={label} className={wide ? "col-span-full" : ""} value={v[key]} error={fields[key]} onChange={(e) => set({ ...v, [key]: e.target.value })} />
  );
  const check = (key: "isSales" | "isPurchase" | "isActive", label: string) => (
    <label className="flex items-center gap-1.5 text-[13.5px]"><input type="checkbox" checked={v[key]} onChange={(e) => set({ ...v, [key]: e.target.checked })} />{label}</label>
  );
  return (
    <form method="post" noValidate className="flex flex-col gap-4" onSubmit={(e) => {
      e.preventDefault();
      void run({ ...v, termDays: /^\d+$/.test(v.termDays) ? Number(v.termDays) : Number.NaN });
    }}>
      <div className="grid grid-cols-2 gap-2.5 max-[560px]:grid-cols-1">
        {input("name", "상호", true)}
        <div>
          <Field label="사업자번호" placeholder="123-45-67890" value={v.bizNo} error={fields.bizNo} onChange={(e) => set({ ...v, bizNo: e.target.value })} onBlur={() => digits && set({ ...v, bizNo: formatBizNo(digits) })} />
          {digits && !hasValidCheckDigit(digits) && <p className="mt-1 text-[12.5px] text-ap">국세청 검증번호와 맞지 않습니다. 번호를 다시 확인하세요. (저장은 가능)</p>}
        </div>
        <Field label="결제조건 (일)" inputMode="numeric" value={v.termDays} error={fields.termDays} onChange={(e) => set({ ...v, termDays: e.target.value.trim() })} />
        <fieldset className="col-span-full flex flex-wrap gap-4"><legend className="mb-1 text-xs font-medium text-muted">거래처 유형 (복수 선택)</legend>
          {check("isSales", "매출처")}{check("isPurchase", "매입처")}
          {fields.type && <p className="w-full text-[12.5px] text-danger">{fields.type}</p>}
        </fieldset>
        {v.isPurchase && (
          <fieldset className="col-span-full flex flex-wrap items-center gap-4"><legend className="mb-1 text-xs font-medium text-muted">매입처 소싱 구분 (견적요청 업체 선택 묶음에 쓰입니다)</legend>
            {([["국내", "국내 업체 (국내 재고 운영)"], ["해외", "해외 업체 (해외 소싱)"], ["", "정하지 않음"]] as const).map(([val, label]) => (
              <label key={label} className="flex items-center gap-1.5 text-[13.5px]"><input type="radio" name="sourcing" checked={(v.sourcing ?? "") === val} onChange={() => set({ ...v, sourcing: val })} />{label}</label>
            ))}
            {fields.sourcing && <p className="w-full text-[12.5px] text-danger">{fields.sourcing}</p>}
          </fieldset>
        )}
        {input("ceo", "대표자")}{input("contact", "담당자")}{input("phone", "연락처")}{input("email", "이메일")}{input("address", "주소", true)}{input("memo", "메모", true)}
        {partner && <div className="col-span-full">{check("isActive", "사용 중")}<p className="text-xs text-muted">해제하면 새 전표에서 선택할 수 없습니다. 기존 전표와 잔액은 그대로 남습니다.</p></div>}
      </div>
      <p role="alert" className="min-h-[1.2em] text-[12.5px] text-danger">{error && !Object.keys(fields).length ? error.message : ""}</p>
      <Button type="submit" variant="primary" className="self-start" disabled={busy}>{busy ? "저장 중…" : partner ? "거래처 수정 저장" : "거래처 등록"}</Button>
    </form>
  );
}
