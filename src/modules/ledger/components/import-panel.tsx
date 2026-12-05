"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatWon } from "@/lib/money";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { TERMS, type DocKind } from "../lib";
import type { ImportPreview } from "../server/import";
import { importExcelAction } from "../server/actions";

const MAX_BYTES = 600 * 1024;
const th = "border-b border-line bg-sunk px-2 py-1.5 text-left text-[11px] font-medium whitespace-nowrap text-muted";
const td = "border-b border-line px-2 py-1.5 align-top";

const readBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(file);
});

/** 엑셀 올리기: 파일 고르기 → 미리보기(저장 안 함) → 오류가 없으면 한 번에 등록 */
export function ImportPanel({ type, kind, templateHref, closeHref }: { type: "documents" | "payments"; kind: DocKind; templateHref: string; closeHref: string }) {
  const t = TERMS[kind];
  const what = type === "documents" ? `${t.doc} 전표` : t.pay;
  const router = useRouter();
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [file, setFile] = useState<{ name: string; data: string } | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [local, setLocal] = useState("");
  const action = useAction(importExcelAction, (r) => {
    if (r.saved) { setSaved(r.saved.count); router.refresh(); }
    else if (r.preview) setPreview(r.preview);
  });

  async function pick(f: File | undefined) {
    setPreview(null); setSaved(null); setLocal(""); setFile(null); setKey(crypto.randomUUID());
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) return setLocal("엑셀 파일(.xlsx)만 올릴 수 있습니다. 내려받은 양식에 입력해 저장한 파일을 고르세요.");
    if (f.size > MAX_BYTES) return setLocal("파일이 너무 큽니다(600KB까지). 줄을 나눠 두 파일로 올리세요.");
    const data = await readBase64(f);
    setFile({ name: f.name, data });
    await action.run({ type, kind, name: f.name, file: data, commit: false, idempotencyKey: key });
  }

  if (saved !== null) return (
    <div className="flex flex-col gap-3" role="status">
      <p className="rounded-md bg-ok-tint px-3 py-2.5 text-ok"><b>{what} {saved}건</b>을 등록했습니다.</p>
      <Button className="self-start" onClick={() => router.push(closeHref, { scroll: false })}>닫고 목록 보기</Button>
    </div>
  );

  const ok = preview && preview.issues.length === 0 && preview.count > 0;
  return (
    <div className="flex flex-col gap-3">
      <ol className="list-decimal pl-5 text-[13px] text-muted">
        <li><a className="text-ar underline" href={templateHref}>엑셀 양식 내려받기</a> (작성 방법·{t.party} 목록 포함)</li>
        <li>첫 시트에 입력하고 .xlsx 로 저장</li>
        <li>아래에서 파일을 고르면 먼저 <b>미리보기</b>만 합니다. 오류가 없을 때만 한 번에 등록됩니다.</li>
      </ol>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted">엑셀 파일
        <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="엑셀 파일"
          onChange={(e) => void pick(e.target.files?.[0])} className="text-[13px] text-ink file:mr-2 file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:py-1.5" />
      </label>
      {action.busy && <p className="text-[13px] text-muted">{file && !preview ? "파일을 읽는 중…" : "저장 중…"}</p>}
      <p role="alert" className="min-h-[1.2em] text-[12.5px] text-danger">{local || action.fields.file || action.error?.message || ""}</p>

      {preview && (
        <>
          <p className={cn("rounded-md px-3 py-2.5 text-[13px]", ok ? "bg-ok-tint text-ok" : "bg-danger-tint text-danger")} data-testid="import-summary">
            {ok ? `${what} ${preview.count}건을 등록할 수 있습니다. 내용을 확인하고 등록을 누르세요.`
              : preview.issues.length ? `확인할 줄이 ${preview.issues.length}개 있습니다. 엑셀을 고친 뒤 다시 고르세요. (하나도 등록하지 않았습니다)` : "등록할 줄이 없습니다."}
          </p>
          {preview.issues.length > 0 && (
            <div className="overflow-x-auto"><table className="w-full text-[12.5px]" data-testid="import-issues">
              <thead><tr><th className={th}>행</th><th className={th}>항목</th><th className={th}>내용</th></tr></thead>
              <tbody>{preview.issues.map((i, n) => <tr key={n}><td className={cn(td, "num")}>{i.row}</td><td className={cn(td, "whitespace-nowrap")}>{i.column}</td><td className={cn(td, "text-danger")}>{i.message}</td></tr>)}</tbody>
            </table></div>
          )}
          {ok && (
            <div className="overflow-x-auto"><table className="w-full text-[12.5px]" data-testid="import-items">
              <thead><tr><th className={th}>행</th><th className={th}>일자</th><th className={th}>{t.party}</th><th className={th}>{type === "documents" ? "품목" : "전표"}</th><th className={cn(th, "text-right")}>{type === "documents" ? "합계" : `${t.pay}액`}</th></tr></thead>
              <tbody>{preview.items.map((i, n) => (
                <tr key={n}><td className={cn(td, "num")}>{i.rows}</td><td className={cn(td, "num whitespace-nowrap")}>{i.date}</td><td className={td}>{i.partner}</td>
                  <td className={td}>{i.summary}<div className="text-[11px] text-muted">{i.detail}</div></td><td className={cn(td, "num text-right")}>{formatWon(BigInt(i.amount))}</td></tr>
              ))}</tbody>
            </table></div>
          )}
          {ok && file && (
            <Button variant={t.tone} className="self-start" disabled={action.busy}
              onClick={() => void action.run({ type, kind, name: file.name, file: file.data, commit: true, idempotencyKey: key })}>
              {action.busy ? "저장 중…" : `${preview.count}건 등록`}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
