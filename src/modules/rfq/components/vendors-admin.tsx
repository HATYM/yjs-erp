"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { parsePastedVendors, SOURCING_LABEL, SOURCINGS, type Sourcing, type VendorInput } from "../lib";
import { addVendorsAction, deleteVendorAction, updateVendorAction } from "../server/actions";

type Vendor = VendorInput & { id: string; isActive: boolean; sendCount: number };
const ctl = "w-full min-w-0 rounded-sm border border-line bg-surface px-2 py-1 text-center text-[12.5px] aria-invalid:border-danger";
const th = "border-b border-line bg-sunk px-2 py-2 text-center text-[11.5px] font-semibold whitespace-nowrap text-muted";
const td = "border-b border-line px-1.5 py-1 text-center align-middle";

/** 엑셀에서 표(구분·업체·담당자·직함·이메일)를 복사해 한 번에 등록한다 */
function AddVendors() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<{ vendors: VendorInput[]; errors: string[] } | null>(null);
  const [done, setDone] = useState("");
  const { busy, error, run } = useAction(addVendorsAction, (r) => {
    setDone([`${r.added}곳을 추가했습니다.`, r.updated.length ? `같은 이메일이 있어 내용을 고친 곳: ${r.updated.join(", ")}.` : "", r.same ? `바뀐 것 없음 ${r.same}곳.` : ""].filter(Boolean).join(" "));
    setText(""); setPreview(null); router.refresh();
  });
  const read = (t: string) => { setText(t); setDone(""); setPreview(t.trim() ? parsePastedVendors(t) : null); };
  return (
    <Panel title="여러 곳 한 번에 추가 (엑셀 표 붙여넣기)">
      <form aria-label="업체 추가" className="flex flex-col gap-2 px-[18px] py-3" onSubmit={(e) => { e.preventDefault(); if (preview?.vendors.length) void run({ vendors: preview.vendors }); }}>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          엑셀에서 <b className="text-ink">구분 · 업체 · 담당자 · 직함 · 이메일</b> 열을 복사해 붙여 넣으세요. 첫 줄 머리글은 있어도 없어도 됩니다. 구분은 국내 또는 해외. 이미 있는 이메일은 새 내용으로 고칩니다.
          <textarea aria-label="업체 표 붙여넣기" rows={5} value={text} onChange={(e) => read(e.target.value)} placeholder={"국내\t업체명\t담당자\t팀장\tname@company.co.kr"}
            className="num rounded-md border-2 border-dashed border-ar/50 bg-ar-tint/30 px-3 py-2 text-[12.5px] text-ink focus:border-ar focus:outline-none" />
        </label>
        {preview && (
          <div className="text-[12.5px]" role="status">
            <p>읽은 업체 <b>{preview.vendors.length}</b>곳{preview.errors.length > 0 && <>, <b className="text-danger">확인할 줄 {preview.errors.length}개</b>(이 줄은 추가하지 않습니다)</>}</p>
            {preview.errors.length > 0 && <ul className="mt-1 list-disc pl-5 text-danger">{preview.errors.slice(0, 10).map((m) => <li key={m}>{m}</li>)}</ul>}
          </div>
        )}
        {error && <p role="alert" className="text-[12.5px] text-danger">{error.message}</p>}
        {done && <p role="status" className="text-[12.5px] text-ok">{done}</p>}
        <Button type="submit" variant="primary" className="self-start" disabled={busy || !preview?.vendors.length}>{busy ? "넣는 중…" : `${preview?.vendors.length ?? 0}곳 넣기`}</Button>
      </form>
    </Panel>
  );
}

function Row({ v }: { v: Vendor }) {
  const router = useRouter();
  const [f, setF] = useState({ sourcing: v.sourcing, name: v.name, contact: v.contact, title: v.title, email: v.email, isActive: v.isActive });
  const save = useAction(updateVendorAction, () => router.refresh());
  const del = useAction(deleteVendorAction, () => router.refresh());
  const dirty = (Object.keys(f) as (keyof typeof f)[]).some((k) => f[k] !== v[k]);
  const err = save.error ?? del.error;
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }));
  return (
    <tr className={cn(!f.isActive && "opacity-60")}>
      <td className={td}><select aria-label={`${v.name} 구분`} className={ctl} value={f.sourcing} onChange={(e) => set({ sourcing: e.target.value })}>{SOURCINGS.map((s) => <option key={s} value={s}>{s}</option>)}</select></td>
      <td className={td}><input aria-label={`${v.name} 업체`} className={ctl} value={f.name} onChange={(e) => set({ name: e.target.value })} /></td>
      <td className={td}><input aria-label={`${v.name} 담당자`} className={ctl} value={f.contact} onChange={(e) => set({ contact: e.target.value })} /></td>
      <td className={td}><input aria-label={`${v.name} 직함`} className={ctl} value={f.title} onChange={(e) => set({ title: e.target.value })} /></td>
      <td className={td}><input aria-label={`${v.name} 이메일`} className={cn(ctl, "num")} value={f.email} aria-invalid={!!save.fields.email} onChange={(e) => set({ email: e.target.value })} /></td>
      <td className={td}><label className="flex items-center justify-center gap-1 text-[12.5px]"><input type="checkbox" checked={f.isActive} onChange={(e) => set({ isActive: e.target.checked })} aria-label={`${v.name} 사용`} />사용</label></td>
      <td className={cn(td, "whitespace-nowrap")}>
        <div className="flex justify-center gap-1">
          <Button size="sm" disabled={!dirty || save.busy} onClick={() => void save.run({ id: v.id, ...f })}>저장</Button>
          <Button size="sm" variant="danger" disabled={del.busy} aria-label={`${v.name} 삭제`}
            onClick={() => { if (confirm(`${v.name}을(를) 목록에서 지우시겠습니까?${v.sendCount ? "\n예전 발송 기록에는 업체명·이메일이 그대로 남습니다." : ""}`)) void del.run({ id: v.id }); }}>삭제</Button>
        </div>
        {err && <p role="alert" className="max-w-[260px] text-[12px] whitespace-normal text-danger">{Object.values(err.fields)[0] ?? err.message}</p>}
      </td>
    </tr>
  );
}

/** 표 아래에 빈 줄을 열어 업체 한 곳을 직접 입력해 추가한다 */
function NewRow({ sourcing, onDone }: { sourcing: string; onDone: (msg: string) => void }) {
  const router = useRouter();
  const [f, setF] = useState({ sourcing, name: "", contact: "", title: "", email: "" });
  const add = useAction(addVendorsAction, (r) => {
    const name = f.name.trim();
    onDone(r.updated.length ? `같은 이메일이 있어 ${name}의 내용을 고쳤습니다.` : r.added ? `${name}을(를) 추가했습니다.` : `${name}은(는) 이미 같은 내용으로 있습니다.`);
    router.refresh();
  });
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }));
  const err = add.error;
  const submit = () => { if (f.name.trim() && f.email.trim()) void add.run({ vendors: [f] }); };
  const onKey = (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); submit(); } if (e.key === "Escape") onDone(""); };
  return (
    <tr className="bg-ar-tint/30" onKeyDown={onKey}>
      <td className={td}><select aria-label="새 업체 구분" className={ctl} value={f.sourcing} onChange={(e) => set({ sourcing: e.target.value })}>{SOURCINGS.map((s) => <option key={s} value={s}>{s}</option>)}</select></td>
      <td className={td}><input aria-label="새 업체 업체" className={ctl} value={f.name} placeholder="업체명" autoFocus onChange={(e) => set({ name: e.target.value })} /></td>
      <td className={td}><input aria-label="새 업체 담당자" className={ctl} value={f.contact} placeholder="담당자" onChange={(e) => set({ contact: e.target.value })} /></td>
      <td className={td}><input aria-label="새 업체 직함" className={ctl} value={f.title} placeholder="직함" onChange={(e) => set({ title: e.target.value })} /></td>
      <td className={td}><input aria-label="새 업체 이메일" className={cn(ctl, "num")} value={f.email} placeholder="name@company.co.kr" onChange={(e) => set({ email: e.target.value })} /></td>
      <td className={td} />
      <td className={cn(td, "whitespace-nowrap")}>
        <div className="flex justify-center gap-1">
          <Button size="sm" variant="primary" disabled={add.busy || !f.name.trim() || !f.email.trim()} onClick={submit}>{add.busy ? "추가 중…" : "추가"}</Button>
          <Button size="sm" onClick={() => onDone("")}>취소</Button>
        </div>
        {err && <p role="alert" className="max-w-[260px] text-[12px] whitespace-normal text-danger">{Object.values(err.fields)[0] ?? err.message}</p>}
      </td>
    </tr>
  );
}

function Group({ g, list }: { g: string; list: Vendor[] }) {
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useState("");
  return (
    <Panel title={`${SOURCING_LABEL[g as Sourcing]} ${list.length}곳`}
      action={<Button size="sm" variant="primary" disabled={adding} onClick={() => { setAdding(true); setDone(""); }}>+ 업체 추가</Button>}>
      <div className="overflow-auto">
        <table className="w-full min-w-[860px] table-fixed text-[12.5px]" data-testid={`vendor-list-${g}`}>
          <colgroup><col className="w-[80px]" /><col className="w-[150px]" /><col className="w-[100px]" /><col className="w-[80px]" /><col /><col className="w-[70px]" /><col className="w-[130px]" /></colgroup>
          <thead><tr>{["구분", "업체", "담당자", "직함", "이메일", "사용", ""].map((h, i) => <th key={i} className={th}>{h}</th>)}</tr></thead>
          <tbody>
            {list.length === 0 && !adding && <tr><td colSpan={7} className="p-5 text-center text-muted">등록된 업체가 없습니다. &apos;+ 업체 추가&apos;를 누르거나 위에 엑셀 표를 붙여 넣으세요.</td></tr>}
            {list.map((v) => <Row key={`${v.id}-${v.sourcing}-${v.name}-${v.contact}-${v.title}-${v.email}-${v.isActive}`} v={v} />)}
            {adding && <NewRow sourcing={g} onDone={(msg) => { setAdding(false); setDone(msg); }} />}
          </tbody>
        </table>
      </div>
      {done && <p role="status" className="px-[18px] py-2 text-[12.5px] text-ok">{done}</p>}
    </Panel>
  );
}

export function VendorsAdmin({ vendors }: { vendors: Vendor[] }) {
  return (
    <>
      <AddVendors />
      {SOURCINGS.map((g) => <Group key={g} g={g} list={vendors.filter((v) => v.sourcing === g)} />)}
      <p className="text-[12px] text-muted">&apos;사용&apos;을 끈 업체는 발송 화면에 나오지 않습니다. 지운 업체도 예전 발송 기록에는 업체명·이메일이 그대로 남습니다. 지운 업체의 이메일을 다시 추가하면 목록에 다시 나옵니다.</p>
    </>
  );
}
