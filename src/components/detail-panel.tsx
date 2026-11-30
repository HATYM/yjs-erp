"use client";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";

/** 오른쪽 상세 패널. 열림 상태는 주소로 관리한다. keepOpen 이면 바깥을 눌러도 닫히지 않는다(입력 중인 폼) */
export function DetailPanel({ crumb, title, badge, closeHref, keepOpen, children }: {
  crumb: string; title: string; badge?: React.ReactNode; closeHref: string; keepOpen?: boolean; children: React.ReactNode;
}) {
  const router = useRouter();
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) router.push(closeHref, { scroll: false }); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-20 bg-shade" />
        <Dialog.Content aria-describedby={undefined} onInteractOutside={(e) => { if (keepOpen) e.preventDefault(); }}
          className="fixed inset-y-0 right-0 z-30 flex w-[min(520px,100%)] flex-col border-l border-line bg-surface pb-[env(safe-area-inset-bottom)] focus:outline-none">
          <div className="flex items-start justify-between gap-2.5 border-b border-line px-5 py-4">
            <div><span className="text-xs text-muted">{crumb}</span><Dialog.Title className="text-[17px] font-bold">{title}</Dialog.Title>{badge}</div>
            <Dialog.Close className="px-2 py-1 text-[22px] leading-none text-muted" aria-label="닫기">×</Dialog.Close>
          </div>
          <div className="flex flex-col gap-[18px] overflow-auto px-5 py-[18px]">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
