"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { MAX_PRODUCT_UPLOAD } from "../schema";
import { addProductAction, deleteProductsAction, updateProductAction, uploadContactsAction, uploadProductsAction } from "../server/actions";

type Row = { id: string; pn: string; description: string; source: string; created: string; updated: string };
const th = "border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-muted";
const td = "border-b border-line px-2.5 py-1.5 [overflow-wrap:anywhere]";

export const readBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(file);
});

const UPLOADS = {
  products: {
    action: uploadProductsAction, aria: "품목 엑셀 파일", template: "/api/delivery/template/products", all: "/api/delivery/products",
    hint: "엑셀 양식(SKU(P/N)·Description 열) 또는 ERP 품목 엑셀(품목코드·품목명 열). 같은 P/N 은 Description 을 갱신하고, 파일에 없는 품목은 그대로 둡니다.",
    done: (r: { rows: number; added: number; updated?: number }) => `${r.rows}개 품목 등록/갱신 완료 (새로 등록 ${r.added}, 갱신 ${r.updated ?? 0})`,
  },
  contacts: {
    action: uploadContactsAction, aria: "거래처 엑셀 파일", template: "/api/delivery/template/contacts", all: "/api/delivery/contacts",
    hint: "엑셀 양식(회사명·주소·담당자·직함·연락처 열)에 입력해 올리세요. 다섯 칸 모두 필수이고 연락처는 010-1234-5678 (숫자만 써도 됨). 다섯 칸이 모두 같은 거래처는 건너뜁니다.",
    done: (r: { rows: number; added: number; existed?: number; invalid?: number; invalidRows?: number[] }) =>
      `${r.rows}개 중 ${r.added}개 새로 등록 (이미 있음 ${r.existed ?? 0})${r.invalid ? ` · 빈 칸·연락처 형식 때문에 건너뛴 줄 ${r.invalid}개(${r.invalidRows?.join(", ")}${r.invalid > (r.invalidRows?.length ?? 0) ? " 등" : ""}번째 줄)` : ""}`,
  },
} as const;

/** 엑셀 양식 내려받기 · 엑셀 올리기 · 전체 엑셀 */
export function UploadBox({ kind }: { kind: keyof typeof UPLOADS }) {
  const u = UPLOADS[kind];
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const [key, setKey] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const up = useAction(u.action as typeof uploadProductsAction, (r) => { setMsg(u.done(r)); setKey((k) => k + 1); router.refresh(); });
  async function pick(f: File | undefined) {
    setMsg("");
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) return setMsg("엑셀 파일(.xlsx)만 올릴 수 있습니다.");
    if (f.size > MAX_PRODUCT_UPLOAD) return setMsg("파일이 너무 큽니다(2MB까지). 나눠서 올리세요.");
    await up.run({ name: f.name, file: await readBase64(f) });
  }
  return (
    <div className="flex flex-col gap-1.5 px-[18px] py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="sm"><a href={u.template}>엑셀 양식</a></Button>
        <Button size="sm" variant="primary" disabled={up.busy} onClick={() => input.current?.click()}>{up.busy ? "올리는 중…" : "엑셀 업로드"}</Button>
        <input ref={input} key={key} type="file" accept=".xlsx" aria-label={u.aria} disabled={up.busy} onChange={(e) => void pick(e.target.files?.[0])} className="sr-only" tabIndex={-1} />
        <Button asChild size="sm"><a href={u.all}>전체 Excel 다운로드</a></Button>
      </div>
      <p className="text-xs text-muted">{u.hint}</p>
      <p role="status" className={cn("min-h-[1.2em] text-[12.5px]", up.error ? "text-danger" : "text-ok")}>{up.busy ? "올리는 중…" : up.error?.message ?? msg}</p>
    </div>
  );
}

export function ProductForm({ item, cancelHref }: { item: { id: string; pn: string; description: string } | null; cancelHref: string }) {
  const router = useRouter();
  const [key, setKey] = useState(0);
  const save = useAction(item ? updateProductAction : addProductAction, () => { setKey((k) => k + 1); router.push(cancelHref); router.refresh(); });
  return (
    <form key={`${item?.id ?? "new"}-${key}`} noValidate className="flex flex-wrap items-start gap-2 px-[18px] py-3"
      onSubmit={(e) => { e.preventDefault(); void save.run({ ...Object.fromEntries(new FormData(e.currentTarget)), ...(item && { id: item.id }) }); }}>
      <strong className="mt-6 text-[13px]">{item ? "품목 수정" : "신규 등록"}</strong>
      <Field label="P/N" name="pn" defaultValue={item?.pn} error={save.fields.pn} className="w-[220px]" />
      <Field label="Description" name="description" defaultValue={item?.description} error={save.fields.description} className="min-w-[280px] flex-1" />
      <Button type="submit" variant="primary" className="mt-[22px]" disabled={save.busy}>저장</Button>
      {item && <Button asChild className="mt-[22px]"><Link href={cancelHref}>취소</Link></Button>}
      {save.error && !Object.keys(save.fields).length && <p role="alert" className="w-full text-[12.5px] text-danger">{save.error.message}</p>}
    </form>
  );
}

export function ProductTable({ rows, editBase }: { rows: Row[]; editBase: string }) {
  const editHref = (id: string) => `${editBase}${editBase.includes("?") ? "&" : "?"}edit=${id}`;
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState("");
  const del = useAction(deleteProductsAction, (r) => { setMsg(`${r.count}개 품목 삭제 완료`); setPicked(new Set()); router.refresh(); });
  const remove = (ids: string[]) => { if (confirm("선택한 품목을 삭제하시겠습니까? 과거 납품확인서는 유지됩니다.")) void del.run({ ids }); };
  const all = rows.length > 0 && rows.every((r) => picked.has(r.id));
  return (
    <>
      <div className="flex items-center gap-2 px-[18px] pb-2">
        <Button size="sm" variant="danger" disabled={!picked.size || del.busy} onClick={() => remove([...picked])}>선택 삭제</Button>
        <span role="status" className={cn("text-[12.5px]", del.error ? "text-danger" : "text-ok")}>{del.error?.message ?? msg}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px]" data-testid="products">
          <thead><tr>
            <th className={th}><input type="checkbox" aria-label="현재 페이지 전체 선택" checked={all} onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
            {["P/N", "Description", "등록 구분", "등록일", "수정일", "관리"].map((h) => <th key={h} className={th}>{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7} className="p-7 text-center text-muted">조회된 품목이 없습니다.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}><input type="checkbox" aria-label={`${r.pn} 선택`} checked={picked.has(r.id)} onChange={(e) => { const s = new Set(picked); if (e.target.checked) s.add(r.id); else s.delete(r.id); setPicked(s); }} /></td>
                <td className={td}>{r.pn}</td><td className={td}>{r.description}</td>
                <td className={cn(td, "whitespace-nowrap")}>{r.source}</td><td className={cn(td, "num whitespace-nowrap")}>{r.created}</td><td className={cn(td, "num whitespace-nowrap")}>{r.updated}</td>
                <td className={cn(td, "whitespace-nowrap")}>
                  <div className="flex gap-1"><Button asChild size="sm"><Link href={editHref(r.id)} aria-label={`${r.pn} 수정`}>수정</Link></Button>
                    <Button size="sm" variant="danger" aria-label={`${r.pn} 삭제`} disabled={del.busy} onClick={() => remove([r.id])}>삭제</Button></div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
