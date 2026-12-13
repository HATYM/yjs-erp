"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/lib/use-action";
import { addMembersAction, deleteMemberAction, updateMemberAction } from "../server/actions";

type Member = { id: string; name: string; sortOrder: number };
const ctl = "rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13.5px] aria-invalid:border-danger";
const th = "border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-muted";
const td = "border-b border-line px-2.5 py-1.5";

/** 여러 명을 쉼표로 한 번에 추가 */
export function AddMembers() {
  const router = useRouter();
  const [names, setNames] = useState("");
  const [msg, setMsg] = useState("");
  const add = useAction(addMembersAction, (r) => {
    setMsg(`${r.added}명 추가${r.existed ? `, 이미 있는 ${r.existed}명은 건너뜀` : ""}`);
    setNames("");
    router.refresh();
  });
  return (
    <form aria-label="참석자 추가" className="flex flex-wrap items-start gap-2 px-[18px] py-3" noValidate
      onSubmit={(e) => { e.preventDefault(); setMsg(""); void add.run({ names }); }}>
      <div className="flex min-w-[280px] flex-1 flex-col gap-1">
        <label htmlFor="member-names" className="text-xs font-medium text-muted">이름 (여러 명은 쉼표로 구분)</label>
        <input id="member-names" className={ctl} value={names} aria-invalid={!!add.fields.names} placeholder="예: 홍길동, 김철수" onChange={(e) => setNames(e.target.value)} />
        {add.fields.names && <p className="text-[12.5px] text-danger">{add.fields.names}</p>}
      </div>
      <Button type="submit" variant="primary" className="mt-[22px]" disabled={add.busy}>추가</Button>
      {msg && <p role="status" className="w-full text-[12.5px] text-ok">{msg}</p>}
      {add.error && !add.fields.names && <p role="alert" className="w-full text-[12.5px] text-danger">{add.error.message}</p>}
    </form>
  );
}

function Row({ m }: { m: Member }) {
  const router = useRouter();
  const [name, setName] = useState(m.name);
  const [order, setOrder] = useState(String(m.sortOrder));
  const save = useAction(updateMemberAction, () => router.refresh());
  const del = useAction(deleteMemberAction, () => router.refresh());
  const changed = name !== m.name || order !== String(m.sortOrder);
  const err = save.error?.message ?? del.error?.message;
  return (
    <tr>
      <td className={td}><input aria-label={`${m.name} 순서`} className={`${ctl} w-[70px]`} inputMode="numeric" value={order} onChange={(e) => setOrder(e.target.value)} /></td>
      <td className={td}><input aria-label={`${m.name} 이름`} className={`${ctl} w-[180px]`} value={name} onChange={(e) => setName(e.target.value)} /></td>
      <td className={td}>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" disabled={!changed || save.busy} onClick={() => void save.run({ id: m.id, name, sortOrder: order })}>저장</Button>
          <Button size="sm" variant="danger" disabled={del.busy} aria-label={`${m.name} 삭제`}
            onClick={() => { if (confirm(`참석자 목록에서 ${m.name} 을(를) 지우시겠습니까?\n지난 회의록의 참석자는 그대로 남습니다.`)) void del.run({ id: m.id }); }}>삭제</Button>
          {err && <span role="alert" className="text-[12px] text-danger">{err}</span>}
        </div>
      </td>
    </tr>
  );
}

export function MemberTable({ rows }: { rows: Member[] }) {
  return (
    <table className="w-full text-[13px]" data-testid="members">
      <thead><tr><th className={`${th} w-[90px]`}>순서</th><th className={th}>이름</th><th className={th} /></tr></thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={3} className="p-6 text-center text-muted">참석자 목록이 비어 있습니다. 위에서 이름을 추가하세요.</td></tr>}
        {rows.map((m) => <Row key={`${m.id}-${m.name}-${m.sortOrder}`} m={m} />)}
      </tbody>
    </table>
  );
}
