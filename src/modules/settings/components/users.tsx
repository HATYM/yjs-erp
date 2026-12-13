"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { ROLE_LABEL, ROLES, type Role } from "@/lib/permissions";
import { useAction } from "@/lib/use-action";
import { addUserAction, resetPasswordAction, updateUserAction } from "../server/actions";
import type { UserList } from "../server/admin";

const select = "rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13.5px] text-ink disabled:opacity-60";
const RoleSelect = (p: React.ComponentProps<"select">) => <select className={select} {...p}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>;
type Issued = { email: string; password: string };

function Row({ user, self, onIssued }: { user: UserList[number]; self: boolean; onIssued: (i: Issued) => void }) {
  const router = useRouter();
  const [v, set] = useState({ name: user.name, phone: user.phone, role: user.role as Role, isActive: user.isActive });
  const [armed, setArmed] = useState(false);
  const save = useAction(updateUserAction, () => router.refresh());
  const reset = useAction(resetPasswordAction, (i) => { setArmed(false); onIssued(i); router.refresh(); });
  const dirty = v.name !== user.name || v.phone !== user.phone || v.role !== user.role || v.isActive !== user.isActive;
  const error = save.error ?? reset.error;
  const cell = "border-b border-line px-2.5 py-2 whitespace-nowrap";
  return (
    <tr>
      <td className={cell}><input aria-label={`${user.email} 이름`} className={select} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} /></td>
      <td className={cell}><input aria-label={`${user.email} 연락처`} className={select} value={v.phone} placeholder="010-0000-0000" onChange={(e) => set({ ...v, phone: e.target.value })} /></td>
      <td className={cell}>{user.email}{self && " (나)"}{user.mustChangePassword && <div className="text-[11px] text-muted">첫 로그인 때 비밀번호 변경</div>}</td>
      <td className={cell}><RoleSelect aria-label={`${user.email} 권한`} disabled={self} value={v.role} onChange={(e) => set({ ...v, role: e.target.value as Role })} /></td>
      <td className={cell}><label className="flex items-center gap-1.5"><input type="checkbox" disabled={self} checked={v.isActive} onChange={(e) => set({ ...v, isActive: e.target.checked })} />사용 중</label></td>
      <td className={cell}>
        <div className="flex gap-1.5">
          <Button size="sm" disabled={!dirty || save.busy} onClick={() => void save.run({ id: user.id, ...v })}>변경 저장</Button>
          {!self && (armed
            ? <Button size="sm" variant="danger" disabled={reset.busy} onClick={() => void reset.run({ id: user.id })}>초기화 확정</Button>
            : <Button size="sm" onClick={() => setArmed(true)}>비밀번호 초기화</Button>)}
        </div>
        {error && <p role="alert" className="text-[12.5px] whitespace-normal text-danger">{Object.values(error.fields)[0] ?? error.message}</p>}
      </td>
    </tr>
  );
}

export function Users({ users, selfId }: { users: UserList; selfId: string }) {
  const router = useRouter();
  const [issued, setIssued] = useState<Issued | null>(null);
  const [formKey, setFormKey] = useState(0);
  const { busy, error, fields, run } = useAction(addUserAction, (i) => { setIssued(i); setFormKey((k) => k + 1); router.refresh(); });
  return (
    <>
      {issued && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-ok bg-ok-tint px-[18px] py-3.5" data-testid="issued">
          <div><b>{issued.email}</b>의 임시 비밀번호: <code className="num font-bold select-all">{issued.password}</code>
            <p className="text-xs">지금 한 번만 표시됩니다. 본인에게 직접 전달하세요. 첫 로그인 때 새 비밀번호로 바꿔야 합니다.</p></div>
          <Button size="sm" onClick={() => setIssued(null)}>확인했습니다</Button>
        </div>
      )}
      <Panel title="사용자 추가">
        <form key={formKey} method="post" noValidate className="flex flex-wrap items-start gap-3 p-[18px]" onSubmit={(e) => { e.preventDefault(); void run(Object.fromEntries(new FormData(e.currentTarget))); }}>
          <Field label="이름" name="name" error={fields.name} />
          <Field label="연락처 (선택)" name="phone" error={fields.phone} placeholder="010-0000-0000" />
          <Field label="이메일" name="email" type="email" error={fields.email} className="w-[240px]" />
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">권한<RoleSelect aria-label="권한" name="role" defaultValue="VIEWER" /></label>
          <Button type="submit" variant="primary" className="mt-[22px]" disabled={busy}>사용자 추가</Button>
          <p className="w-full text-xs text-muted">로그인할 때마다 이 이메일로 인증 코드를 보냅니다. 본인이 실제로 받을 수 있는 회사 메일을 쓰세요.</p>
          {error && !Object.keys(fields).length && <p role="alert" className="w-full text-[12.5px] text-danger">{error.message}</p>}
        </form>
      </Panel>
      <Panel title="사용자 목록">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead><tr>{["이름", "연락처", "이메일", "권한", "상태", "작업"].map((h) => <th key={h} className="border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-medium text-muted">{h}</th>)}</tr></thead>
            <tbody>{users.map((u) => <Row key={`${u.id}-${u.name}-${u.role}-${u.isActive}`} user={u} self={u.id === selfId} onIssued={setIssued} />)}</tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
