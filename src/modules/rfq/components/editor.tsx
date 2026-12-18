"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { blankLine, isBlankLine, LINE_KEYS, lineProblems, MAX_LINES, parsePastedItems, type LineInput, type LineKey } from "../lib";
import { createRfqAction, updateRfqAction } from "../server/actions";

const ctl = "w-full rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13.5px] text-ink aria-invalid:border-danger";
const cellCtl = "w-full min-w-0 rounded-sm border border-transparent bg-transparent px-1.5 py-1 text-[13px] text-ink hover:border-line focus:border-ar focus:bg-surface aria-invalid:border-danger aria-invalid:bg-danger-tint";
const lbl = "text-xs font-medium text-muted";
const th = "border-b border-line bg-sunk px-1.5 py-2 text-left text-[11.5px] font-semibold whitespace-nowrap text-muted";
const COLS: { key: LineKey; label: string; w: string }[] = [
  { key: "condition", label: "Condition", w: "w-[90px]" }, { key: "pn", label: "P/N", w: "w-[140px]" }, { key: "pn2", label: "P/N#2", w: "w-[130px]" },
  { key: "itemName", label: "제품명", w: "min-w-[240px]" }, { key: "quantity", label: "수량", w: "w-[70px]" }, { key: "note", label: "비고", w: "min-w-[140px]" },
];

export type EditorRfq = { id?: string; version?: number; title: string; customerId: string; dueDate: string; note: string; lines: LineInput[] };
type Row = LineInput & { key: number };

function Labeled({ label, error, children, className }: { label: string; error?: string; children: (id: string) => React.ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className={lbl}>{label}</label>
      {children(id)}
      {error && <p className="text-[12.5px] text-danger">{error}</p>}
    </div>
  );
}

/** 견적요청 작성·수정. 품목은 엑셀에서 복사해 표에 바로 붙여 넣을 수 있다 */
export function RfqEditor({ initial, customers, cancelHref }: { initial: EditorRfq; customers: { id: string; name: string }[]; cancelHref: string }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  let seed = 0;
  const [rows, setRows] = useState<Row[]>(() => (initial.lines.length ? initial.lines : [blankLine(), blankLine(), blankLine()]).map((l) => ({ ...l, key: seed++ })));
  const [nextKey, setNextKey] = useState(seed);
  const [notice, setNotice] = useState("");
  const [checked, setChecked] = useState(false);
  const editing = !!initial.id;
  const { busy, error, fields, run } = useAction(editing ? updateRfqAction : createRfqAction, (r) => router.push(`/rfq/${r.id}?saved=1`));

  const keyed = (lines: LineInput[], from: number) => lines.map((l, i) => ({ ...l, key: from + i }));
  const used = rows.filter((r) => !isBlankLine(r));

  /** 붙여넣은 표를 at 번째 줄부터 채운다(빈 줄은 덮어쓰고, 모자라면 늘린다) */
  function insertAt(at: number, lines: LineInput[]) {
    setRows((prev) => {
      const next = [...prev];
      let k = nextKey;
      lines.forEach((l, i) => {
        const pos = at + i;
        if (pos < next.length) next[pos] = { ...l, key: next[pos]!.key };
        else next.push({ ...l, key: k++ });
      });
      setNextKey(k);
      return next.slice(0, MAX_LINES);
    });
  }
  function onCellPaste(e: React.ClipboardEvent<HTMLInputElement>, index: number, key: LineKey) {
    const text = e.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text.trim())) return; // 한 칸짜리는 그냥 붙여 넣는다
    e.preventDefault();
    const parsed = parsePastedItems(text);
    if (!parsed.lines.length) { setNotice("붙여 넣은 내용에서 품목을 찾지 못했습니다. 엑셀에서 품목 칸을 골라 다시 복사하세요."); return; }
    // 머리글 없이 일부 열만 복사했으면 누른 칸부터 오른쪽으로 채운다
    const lines = parsed.headerFound ? parsed.lines : shiftColumns(text, key);
    insertAt(index, lines);
    setNotice(`${lines.length}줄을 붙여 넣었습니다.${parsed.headerFound ? " 첫 줄 머리글로 열을 맞췄습니다." : ""} 빨간 칸은 고쳐 주세요.`);
  }
  function onBoxPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    e.preventDefault();
    const parsed = parsePastedItems(e.clipboardData.getData("text/plain"));
    if (!parsed.lines.length) { setNotice("붙여 넣은 내용에서 품목을 찾지 못했습니다. 엑셀에서 품목 줄을 골라 다시 복사하세요."); return; }
    const firstBlank = rows.findIndex(isBlankLine);
    const lastUsed = rows.length - 1 - [...rows].reverse().findIndex((r) => !isBlankLine(r));
    insertAt(used.length === 0 ? 0 : Math.max(firstBlank > lastUsed ? firstBlank : rows.length, lastUsed + 1), parsed.lines);
    setNotice(`${parsed.lines.length}줄을 추가했습니다.${parsed.headerFound ? " 첫 줄 머리글로 열을 맞췄습니다." : " 머리글이 없어 견적요청서 열 순서(Condition, P/N, P/N#2, 제품명, 수량)로 읽었습니다."} 빨간 칸은 고쳐 주세요.`);
  }
  const setCell = (i: number, key: LineKey, value: string) => setRows((p) => p.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
  const addRows = (n: number) => { setRows((p) => [...p, ...keyed(Array.from({ length: n }, blankLine), nextKey)].slice(0, MAX_LINES)); setNextKey((k) => k + n); };
  const removeRow = (i: number) => setRows((p) => (p.length > 1 ? p.filter((_, j) => j !== i) : [{ ...blankLine(), key: p[0]!.key }]));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setChecked(true);
    void run({ ...v, lines: used.map((r) => Object.fromEntries(LINE_KEYS.map((k) => [k, r[k]]))) });
  }
  const set = <K extends keyof EditorRfq>(k: K, val: EditorRfq[K]) => setV((p) => ({ ...p, [k]: val }));

  return (
    <form onSubmit={submit} aria-label="견적요청 입력" className="flex flex-col gap-[18px]" noValidate>
      {error && <p role="alert" className="rounded-lg border border-danger bg-danger-tint px-[18px] py-3 text-danger">{error.message}</p>}
      <section className="grid grid-cols-4 gap-3 rounded-lg border border-line bg-surface p-[18px] max-[760px]:grid-cols-1">
        <h2 className="col-span-full text-[15px] font-bold">기본 정보</h2>
        <Labeled label="요청 제목" error={fields.title} className="col-span-2 max-[760px]:col-span-1">{(id) => <input id={id} className={ctl} value={v.title} maxLength={200} placeholder="예: HPE DL380 Gen11 디스크 증설" aria-invalid={!!fields.title} onChange={(e) => set("title", e.target.value)} />}</Labeled>
        <Labeled label="고객 (선택)" error={fields.customerId}>{(id) => (
          <select id={id} className={ctl} value={v.customerId} onChange={(e) => set("customerId", e.target.value)}>
            <option value="">선택 안 함</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>)}</Labeled>
        <Labeled label="회신 기한 (선택)" error={fields.dueDate}>{(id) => <input id={id} type="date" className={ctl} value={v.dueDate} aria-invalid={!!fields.dueDate} onChange={(e) => set("dueDate", e.target.value)} />}</Labeled>
        <Labeled label="비고 (메일과 엑셀에 함께 나갑니다)" error={fields.note} className="col-span-full">{(id) => <textarea id={id} rows={2} className={ctl} value={v.note} maxLength={2000} onChange={(e) => set("note", e.target.value)} />}</Labeled>
      </section>

      <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-[18px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold">품목 <span className="text-[12.5px] font-normal text-muted">{used.length}줄</span></h2>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" onClick={() => addRows(1)}>+ 줄 추가</Button>
            <Button size="sm" onClick={() => addRows(10)}>+ 10줄</Button>
            <Button size="sm" variant="danger" disabled={!used.length} onClick={() => { if (!confirm("품목을 모두 지우시겠습니까?")) return; setRows(keyed([blankLine(), blankLine(), blankLine()], nextKey)); setNextKey((k) => k + 3); }}>모두 지우기</Button>
          </div>
        </div>
        <label className="flex flex-col gap-1">
          <span className={lbl}>엑셀에서 품목을 복사해 여기에 붙여 넣으세요 (Ctrl+V). 첫 줄에 머리글(Condition, P/N, 제품명, 수량…)이 있으면 열을 자동으로 맞춥니다.</span>
          <textarea aria-label="엑셀 붙여넣기" rows={2} value="" readOnly onPaste={onBoxPaste} placeholder="여기를 누르고 Ctrl+V — 표의 칸에 바로 붙여 넣어도 됩니다"
            className="rounded-md border-2 border-dashed border-ar/50 bg-ar-tint/40 px-3 py-2 text-[13px] focus:border-ar focus:outline-none" />
        </label>
        {notice && <p role="status" className="text-[12.5px] text-ok">{notice}</p>}
        {fields.lines && <p role="alert" className="text-[12.5px] text-danger">{fields.lines}</p>}
        <div className="overflow-auto">
          <table className="w-full min-w-[880px] table-fixed text-[13px]" data-testid="rfq-lines">
            <colgroup><col className="w-[38px]" />{COLS.map((c) => <col key={c.key} className={c.w} />)}<col className="w-[40px]" /></colgroup>
            <thead><tr><th className={th}>#</th>{COLS.map((c) => <th key={c.key} className={th}>{c.label}</th>)}<th className={th} /></tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const problems = checked && !isBlankLine(r) ? lineProblems(r) : {};
                const serverIdx = used.indexOf(r);
                return (
                  <tr key={r.key} className="border-b border-line">
                    <td className="px-1.5 text-center text-[11.5px] text-muted">{i + 1}</td>
                    {COLS.map((c) => {
                      const msg = problems[c.key] ?? (serverIdx >= 0 ? fields[`lines.${serverIdx}.${c.key}`] : undefined);
                      return (
                        <td key={c.key} className="px-0.5 py-0.5">
                          <input aria-label={`${i + 1}번 ${c.label}`} title={msg} className={cn(cellCtl, c.key === "quantity" && "text-right")} value={r[c.key]}
                            inputMode={c.key === "quantity" ? "numeric" : undefined} aria-invalid={!!msg}
                            onChange={(e) => setCell(i, c.key, e.target.value)} onPaste={(e) => onCellPaste(e, i, c.key)} />
                        </td>
                      );
                    })}
                    <td className="text-center"><button type="button" aria-label={`${i + 1}번 줄 삭제`} className="px-1 text-[16px] leading-none text-muted hover:text-danger" onClick={() => removeRow(i)}>×</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {checked && used.some((r) => Object.keys(lineProblems(r)).length) && <p className="text-[12.5px] text-danger">빨간 칸을 고쳐 주세요. 칸에 마우스를 올리면 이유가 보입니다.</p>}
      </section>

      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy}>{busy ? "저장 중…" : editing ? "수정 저장" : "견적요청 저장"}</Button>
        <Button asChild><Link href={cancelHref}>취소</Link></Button>
        <span className="self-center text-[12.5px] text-muted">저장한 뒤 다음 화면에서 업체를 골라 메일을 보냅니다.</span>
      </div>
    </form>
  );
}

/** 머리글 없이 몇 개 열만 복사한 경우: 누른 칸(start)부터 오른쪽 열 순서로 채운다 */
function shiftColumns(text: string, start: LineKey): LineInput[] {
  const from = LINE_KEYS.indexOf(start);
  return text.replace(/\r\n?/g, "\n").split("\n").filter((line) => line.trim()).map((line) => {
    const l = blankLine();
    line.split("\t").forEach((c, i) => { const k = LINE_KEYS[from + i]; if (k) l[k] = c.trim(); });
    if (l.quantity) l.quantity = l.quantity.replace(/\s*(ea|개|식|set|pcs?)\.?$/i, "");
    return l;
  });
}
