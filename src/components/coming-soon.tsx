import { PageHead, Panel } from "./ui/panel";

export function ComingSoon({ crumb, title, text, items }: { crumb: string; title: string; text: string; items?: string[] }) {
  return (
    <>
      <PageHead crumb={crumb} title={title} action={<span className="rounded-full border border-dashed border-line px-2.5 py-0.5 text-[11px] text-muted">준비 중</span>}>{text}</PageHead>
      {items && <Panel title="담을 항목 (초안)"><ul className="grid list-disc gap-1 py-4 pr-4 pl-9 text-muted">{items.map((i) => <li key={i}>{i}</li>)}</ul></Panel>}
    </>
  );
}
