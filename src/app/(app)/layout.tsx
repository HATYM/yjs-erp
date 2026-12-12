import Image from "next/image";
import { redirect } from "next/navigation";
import { Menu } from "@/components/shell/menu";
import { UserBox } from "@/components/shell/user-box";
import { getCurrentUser } from "@/lib/auth/session";
import { can, ROLE_LABEL } from "@/lib/permissions";
import { MODULES } from "@/modules/registry";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const items = MODULES.filter((m) => can(user.role, m.permission)).map(({ path, title, group, ready }) => ({ path, title, group, ready }));
  return (
    <div className="grid min-h-screen grid-cols-[220px_minmax(0,1fr)] max-[900px]:grid-cols-1 max-[900px]:[--shell-top:50px] max-[900px]:grid-rows-[auto_1fr]">
      <aside className="sticky top-0 flex h-screen flex-col gap-5 overflow-auto bg-brand px-3.5 py-5 text-on-brand max-[900px]:z-10 max-[900px]:h-auto max-[900px]:flex-row max-[900px]:items-center max-[900px]:gap-3 max-[900px]:px-4 max-[900px]:py-2.5">
        <div className="flex items-center gap-2.5 px-1.5 whitespace-nowrap">
          <span className="grid size-[30px] shrink-0 place-items-center rounded-[8px] bg-white p-[3px]"><Image src="/logo-mark.png" alt="용진솔루션 로고" width={24} height={24} /></span>
          <div className="max-[900px]:hidden"><b className="block text-[15px]">용진솔루션</b><small className="text-[11px] opacity-75">통합 업무 시스템</small></div>
        </div>
        {!user.mustChangePassword && <Menu items={items} />}
        <UserBox name={user.name} role={ROLE_LABEL[user.role]} />
      </aside>
      <main className="min-w-0 px-4 pt-6 pb-16"><div className="mx-auto flex max-w-[1180px] flex-col gap-[22px]">{children}</div></main>
    </div>
  );
}
