"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { AddressSearch } from "./address-search";
import { formatPhone, PHONE_PREFIX } from "../lib";
import { addContactAction, addSenderAction, deleteContactsAction, deleteSenderAction, updateContactAction, updateSenderAction } from "../server/actions";

type Contact = { id: string; company: string; address: string; name: string; title: string; phone: string; source: string; updated: string };
type Sender = { id: string; name: string; phone: string; sortOrder: number };
const th = "border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-muted";
const td = "border-b border-line px-2.5 py-1.5 [overflow-wrap:anywhere]";
const withEdit = (base: string, key: string, id: string) => `${base}${base.includes("?") ? "&" : "?"}${key}=${id}`;

/** item: 수정할 거래처. from: 복사해 새로 등록할 거래처(값만 채우고 등록으로 저장). */
export function ContactForm({ item, from = null, cancelHref }: { item: Contact | null; from?: Contact | null; cancelHref: string }) {
  const init = item ?? from;
  const router = useRouter();
  const [key, setKey] = useState(0);
  const [address, setAddress] = useState(init?.address ?? "");
  const [phone, setPhone] = useState(init?.phone || PHONE_PREFIX);
  const save = useAction(item ? updateContactAction : addContactAction, () => { setKey((k) => k + 1); setAddress(""); setPhone(PHONE_PREFIX); router.push(cancelHref); router.refresh(); });
  const form = useRef<HTMLFormElement>(null);
  // 주소 검색 창의 [저장]: 고른 주소(null 이면 지금 주소)로 다른 칸과 함께 저장한다
  function saveWith(next: string | null) {
    if (!form.current) return;
    const data = Object.fromEntries(new FormData(form.current));
    void save.run({ ...data, address: next ?? address, ...(item && { id: item.id }) });
  }
  return (
    <form ref={form} key={`${item?.id ?? "new"}-${key}`} noValidate className="flex flex-wrap items-start gap-2 px-[18px] py-3" aria-label="거래처 입력"
      onSubmit={(e) => { e.preventDefault(); saveWith(null); }}>
      <Field label="회사명" name="company" required defaultValue={init?.company} error={save.fields.company} className="w-[220px]" />
      <div className="flex min-w-[300px] flex-1 items-end gap-1.5">
        <Field label="주소" name="address" required value={address} onChange={(e) => setAddress(e.target.value)} error={save.fields.address} className="flex-1" />
        <AddressSearch onPick={setAddress} onSave={saveWith} current={address} label={item ? "주소 검색·저장" : "주소 검색"} />
      </div>
      <Field label="담당자" name="name" required defaultValue={init?.name} error={save.fields.name} className="w-[120px]" />
      <Field label="직함" name="title" required defaultValue={init?.title} error={save.fields.title} className="w-[100px]" />
      <Field label="연락처" name="phone" required value={phone} inputMode="numeric" placeholder="010-1234-5678" onChange={(e) => setPhone(formatPhone(e.target.value))} error={save.fields.phone} className="w-[150px]" />
      {!item && <Button type="submit" variant="primary" className="mt-[22px]" disabled={save.busy}>등록</Button>}
      {init && <Button asChild className="mt-[22px]"><Link href={cancelHref}>취소</Link></Button>}
      {from && <p className="w-full text-xs font-medium text-ink">{from.company} {from.name} 거래처를 복사했습니다. 바꿀 칸을 고친 뒤 등록하세요.</p>}
      {item && <p className="w-full text-xs font-medium text-ink">수정한 내용은 [주소 검색·저장] 창에서 저장합니다. 주소를 바꾸지 않으면 창 아래 [현재 주소 그대로 저장]을 누르세요.</p>}
      <p className="w-full text-xs text-muted">다섯 칸 모두 필수입니다. 연락처는 숫자만 입력하면 010-1234-5678 처럼 자동으로 - 가 붙습니다.</p>
      {save.error && !Object.keys(save.fields).length && <p role="alert" className="w-full text-[12.5px] text-danger">{save.error.message}</p>}
    </form>
  );
}

export function ContactTable({ rows, editBase, canDelete }: { rows: Contact[]; editBase: string; canDelete: boolean }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState("");
  const del = useAction(deleteContactsAction, (r) => { setMsg(`${r.count}개 거래처 삭제 완료`); setPicked(new Set()); router.refresh(); });
  const remove = (ids: string[]) => { if (confirm("선택한 거래처를 삭제하시겠습니까? 과거 납품확인서는 유지됩니다.")) void del.run({ ids }); };
  const all = rows.length > 0 && rows.every((r) => picked.has(r.id));
  return (
    <>
      {canDelete && (
        <div className="flex items-center gap-2 px-[18px] pb-2">
          <Button size="sm" variant="danger" disabled={!picked.size || del.busy} onClick={() => remove([...picked])}>선택 삭제</Button>
          <span role="status" className={cn("text-[12.5px]", del.error ? "text-danger" : "text-ok")}>{del.error?.message ?? msg}</span>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px]" data-testid="contacts">
          <thead><tr>
            {canDelete && <th className={th}><input type="checkbox" aria-label="현재 페이지 전체 선택" checked={all} onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th>}
            {["회사명", "주소", "담당자", "직함", "연락처", "등록 구분", "수정일", "관리"].map((h) => <th key={h} className={th}>{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={9} className="p-7 text-center text-muted">조회된 거래처가 없습니다. 위에서 등록하거나 엑셀 양식으로 올리세요.</td></tr>}
            {rows.map((r) => {
              const who = [r.company, r.name].filter(Boolean).join(" ");
              return (
                <tr key={r.id}>
                  {canDelete && <td className={td}><input type="checkbox" aria-label={`${who} 선택`} checked={picked.has(r.id)} onChange={(e) => { const s = new Set(picked); if (e.target.checked) s.add(r.id); else s.delete(r.id); setPicked(s); }} /></td>}
                  <td className={td}>{r.company}</td><td className={td}>{r.address}</td><td className={cn(td, "whitespace-nowrap")}>{r.name}</td>
                  <td className={cn(td, "whitespace-nowrap")}>{r.title}</td><td className={cn(td, "num whitespace-nowrap")}>{r.phone}</td>
                  <td className={cn(td, "whitespace-nowrap")}>{r.source}</td><td className={cn(td, "num whitespace-nowrap")}>{r.updated}</td>
                  <td className={cn(td, "whitespace-nowrap")}>
                    <div className="flex gap-1">
                      <Button asChild size="sm"><Link href={withEdit(editBase, "edit", r.id)} aria-label={`${who} 수정`}>수정</Link></Button>
                      <Button asChild size="sm"><Link href={withEdit(editBase, "copy", r.id)} aria-label={`${who} 복사`}>복사</Link></Button>
                      {canDelete && <Button size="sm" variant="danger" aria-label={`${who} 삭제`} disabled={del.busy} onClick={() => remove([r.id])}>삭제</Button>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** 보내는 담당자 콤보박스 목록: 이름·연락처·순서 */
export function SenderList({ rows, editId, base, canDelete }: { rows: Sender[]; editId: string; base: string; canDelete: boolean }) {
  const router = useRouter();
  const editing = rows.find((r) => r.id === editId) ?? null;
  const [key, setKey] = useState(0);
  const done = () => { setKey((k) => k + 1); router.push(base); router.refresh(); };
  const save = useAction(editing ? updateSenderAction : addSenderAction, done);
  const del = useAction(deleteSenderAction, done);
  return (
    <>
      <form key={`${editing?.id ?? "new"}-${key}`} noValidate aria-label="보내는 담당자 입력" className="flex flex-wrap items-start gap-2 px-[18px] py-3"
        onSubmit={(e) => { e.preventDefault(); void save.run({ ...Object.fromEntries(new FormData(e.currentTarget)), ...(editing && { id: editing.id }) }); }}>
        <Field label="담당자 이름" name="name" defaultValue={editing?.name} error={save.fields.name} className="w-[160px]" />
        <Field label="연락처" name="phone" defaultValue={editing?.phone} error={save.fields.phone} className="w-[170px]" />
        <Field label="순서" name="sortOrder" type="number" defaultValue={String(editing?.sortOrder ?? (rows.length ? Math.max(...rows.map((r) => r.sortOrder)) + 1 : 1))} error={save.fields.sortOrder} className="w-[80px]" />
        <Button type="submit" variant="primary" className="mt-[22px]" disabled={save.busy}>{editing ? "수정 저장" : "추가"}</Button>
        {editing && <Button asChild className="mt-[22px]"><Link href={base}>취소</Link></Button>}
        {(save.error && !Object.keys(save.fields).length) || del.error ? <p role="alert" className="w-full text-[12.5px] text-danger">{(del.error ?? save.error)?.message}</p> : null}
      </form>
      <table className="w-full text-[12.5px]" data-testid="senders">
        <thead><tr>{["순서", "담당자", "연락처", "관리"].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={4} className="p-5 text-center text-muted">등록된 담당자가 없습니다. 납품확인서 작성 화면의 담당자 콤보박스에 나올 직원을 추가하세요.</td></tr>}
          {rows.map((r) => (
            <tr key={r.id}>
              <td className={cn(td, "num")}>{r.sortOrder}</td><td className={td}>{r.name}</td><td className={cn(td, "num")}>{r.phone}</td>
              <td className={td}><div className="flex gap-1">
                <Button asChild size="sm"><Link href={withEdit(base, "sender", r.id)} aria-label={`${r.name} 담당자 수정`}>수정</Link></Button>
                {canDelete && <Button size="sm" variant="danger" aria-label={`${r.name} 담당자 삭제`} disabled={del.busy}
                  onClick={() => { if (confirm(`${r.name} 담당자를 목록에서 지울까요? 과거 납품확인서는 유지됩니다.`)) void del.run({ id: r.id }); }}>삭제</Button>}
              </div></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
