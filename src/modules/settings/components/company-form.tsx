"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { useAction } from "@/lib/use-action";
import { updateCompanyAction } from "../server/actions";

export function CompanyForm({ company }: { company: { name: string; bizNo: string; ceo: string; vatRounding: "FLOOR" | "ROUND" } }) {
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const [v, set] = useState(company);
  const change = (patch: Partial<typeof v>) => { setSaved(false); set({ ...v, ...patch }); };
  const { busy, error, fields, run } = useAction(updateCompanyAction, () => { setSaved(true); router.refresh(); });
  return (
    <form method="post" noValidate onSubmit={(e) => { e.preventDefault(); setSaved(false); void run(v); }} className="flex max-w-[420px] flex-col gap-3 p-[18px]">
      <Field label="상호" value={v.name} error={fields.name} onChange={(e) => change({ name: e.target.value })} />
      <Field label="사업자번호" placeholder="123-45-67890" value={v.bizNo} error={fields.bizNo} onChange={(e) => change({ bizNo: e.target.value })} />
      <Field label="대표자" value={v.ceo} error={fields.ceo} onChange={(e) => change({ ceo: e.target.value })} />
      <label className="flex flex-col gap-1 text-xs font-medium text-muted">부가세 원 미만 처리
        <select className="rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13.5px] text-ink" value={v.vatRounding} onChange={(e) => change({ vatRounding: e.target.value as "FLOOR" | "ROUND" })}>
          <option value="FLOOR">절사 (버림)</option><option value="ROUND">반올림</option>
        </select>
        <span>바꾼 뒤 새로 등록하는 전표부터 적용됩니다. 기존 전표는 등록 당시 방식을 유지합니다.</span>
      </label>
      <p role="status" className="min-h-[1.2em] text-[12.5px]">{saved ? <span className="text-ok">저장했습니다.</span> : <span className="text-danger">{error && !Object.keys(fields).length ? error.message : ""}</span>}</p>
      <Button type="submit" variant="primary" className="self-start" disabled={busy}>자사 정보 저장</Button>
    </form>
  );
}
