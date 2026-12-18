"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { blankLine, CONDITIONS, conditionSet, isBlankLine, LINE_KEYS, lineProblems, MAX_LINES, MAX_VENDORS, normalizeCondition, parsePastedItems, TITLE_BLANK, type LineInput, type LineKey } from "../lib";
import { createRfqAction, sendRfqAction, updateRfqAction } from "../server/actions";
import { confirmSend, VendorPicker, type PickVendor } from "./vendor-picker";

const ctl = "w-full rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13.5px] text-ink aria-invalid:border-danger";
const cellCtl = "w-full min-w-0 rounded-sm border border-transparent bg-transparent px-1.5 py-1 text-center text-[13px] text-ink hover:border-line focus:border-ar focus:bg-surface aria-invalid:border-danger aria-invalid:bg-danger-tint";
const lbl = "text-xs font-medium text-muted";
const th = "border-b border-line bg-sunk px-1.5 py-2 text-center text-[11.5px] font-semibold whitespace-nowrap text-muted";
const COLS: { key: LineKey; label: string; w: string }[] = [
  { key: "condition", label: "Condition", w: "w-[120px]" }, { key: "pn", label: "P/N", w: "w-[140px]" }, { key: "pn2", label: "P/N#2", w: "w-[130px]" },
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
export function RfqEditor({ initial, cancelHref, vendors }: { initial: EditorRfq; cancelHref: string; vendors: PickVendor[] }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  let seed = 0;
  const [rows, setRows] = useState<Row[]>(() => (initial.lines.length ? initial.lines : [blankLine(), blankLine(), blankLine()]).map((l) => ({ ...l, key: seed++ })));
  const [nextKey, setNextKey] = useState(seed);
  const [notice, setNotice] = useState("");
  const [checked, setChecked] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const editing = !!initial.id;
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const sendTo = useRef<string[]>([]);
  const { busy, error, fields, run } = useAction(editing ? updateRfqAction : createRfqAction, async (r) => {
    const ids = sendTo.current;
    if (!ids.length) { router.push(`/rfq/${r.id}?saved=1`); return; }
    // 저장한 다음 바로 고른 업체에 보낸다. 발송이 통째로 막히면 저장만 된 상태로 상세 화면에서 다시 고르게 한다
    setSending(true);
    const s = await sendRfqAction({ id: r.id, vendorIds: ids }).catch(() => null);
    router.push(s?.ok ? `/rfq/${r.id}?sent=${s.data.filter((x) => x.ok).length}&failed=${s.data.filter((x) => !x.ok).length}` : `/rfq/${r.id}?saved=1&sendError=1`);
  });
  const chosen = vendors.filter((x) => picked.has(x.id));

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
const removeSelected = () => {
    setRows((p) => { const left = p.filter((r) => !selected.has(r.key)); return left.length ? left : keyed([blankLine()], nextKey); });
    setNextKey((k) => k + 1);
    setSelected(new Set());
  };
  const toggleRow = (key: number, on: boolean) => setSelected((s) => { const n = new Set(s); if (on) n.add(key); else n.delete(key); return n; });
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.key));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setChecked(true);
    const andSend = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "send";
    if (andSend && !confirm(confirmSend(chosen))) return;
    sendTo.current = andSend ? chosen.map((x) => x.id) : [];
    void run({ ...v, lines: used.map((r) => Object.fromEntries(LINE_KEYS.map((k) => [k, r[k]]))) });
  }
  const set = <K extends keyof EditorRfq>(k: K, val: EditorRfq[K]) => setV((p) => ({ ...p, [k]: val }));

  return (
    <form onSubmit={submit} aria-label="견적요청 입력" className="flex flex-col gap-[18px]" noValidate>
      {error && <p role="alert" className="rounded-lg border border-danger bg-danger-tint px-[18px] py-3 text-danger">{error.message}</p>}
      <section className="grid grid-cols-4 gap-3 rounded-lg border border-line bg-surface p-[18px] max-[760px]:grid-cols-1">
        <h2 className="col-span-full text-[15px] font-bold">기본 정보</h2>
        <Labeled label={`요청 제목 — 제조사_${TITLE_BLANK} 의 ${TITLE_BLANK} 를 제조사·대표 항목으로 바꾸세요`} error={fields.title} className="col-span-3 max-[760px]:col-span-1">{(id) => <input id={id} className={ctl} value={v.title} maxLength={200} aria-invalid={!!fields.title || (checked && v.title.includes(TITLE_BLANK))}
          onFocus={(e) => { const at = e.target.value.indexOf(TITLE_BLANK); if (at >= 0) { const el = e.target; requestAnimationFrame(() => el.setSelectionRange(at, at + TITLE_BLANK.length)); } }}
          onChange={(e) => set("title", e.target.value)} />}</Labeled>
        <Labeled label="회신 기한 (선택)" error={fields.dueDate}>{(id) => <input id={id} type="date" className={ctl} value={v.dueDate} aria-invalid={!!fields.dueDate} onChange={(e) => set("dueDate", e.target.value)} />}</Labeled>
        <Labeled label="비고 (메일과 엑셀에 함께 나갑니다)" error={fields.note} className="col-span-full">{(id) => <textarea id={id} rows={2} className={ctl} value={v.note} maxLength={2000} onChange={(e) => set("note", e.target.value)} />}</Labeled>
      </section>

      <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-[18px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold">품목 <span className="text-[12.5px] font-normal text-muted">{used.length}줄</span></h2>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" onClick={() => addRows(1)}>항목 추가</Button>
            <Button size="sm" onClick={() => addRows(10)}>+10줄</Button>
            <Button size="sm" variant="danger" disabled={!selected.size} onClick={removeSelected}>선택삭제{selected.size ? ` (${selected.size})` : ""}</Button>
            <Button size="sm" variant="danger" disabled={!used.length} onClick={() => { if (!confirm("품목을 모두 지우시겠습니까?")) return; setRows(keyed([blankLine(), blankLine(), blankLine()], nextKey)); setNextKey((k) => k + 3); setSelected(new Set()); }}>모두지우기</Button>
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
            <colgroup><col className="w-[34px]" /><col className="w-[34px]" />{COLS.map((c) => <col key={c.key} className={c.w} />)}</colgroup>
            <thead><tr>
              <th className={th}><input type="checkbox" aria-label="품목 전체 선택" checked={allSelected} onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.key)) : new Set())} /></th>
              <th className={th}>#</th>{COLS.map((c) => <th key={c.key} className={th}>{c.label}</th>)}
            </tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const problems = checked && !isBlankLine(r) ? lineProblems(r) : {};
                const serverIdx = used.indexOf(r);
                return (
                  <tr key={r.key} className={cn("border-b border-line", selected.has(r.key) && "bg-ar-tint/40")}>
                    <td className="text-center"><input type="checkbox" aria-label={`${i + 1}번 줄 선택`} checked={selected.has(r.key)} onChange={(e) => toggleRow(r.key, e.target.checked)} /></td>
                    <td className="px-1.5 text-center text-[11.5px] text-muted">{i + 1}</td>
                    {COLS.map((c) => {
                      const msg = problems[c.key] ?? (serverIdx >= 0 ? fields[`lines.${serverIdx}.${c.key}`] : undefined);
                      if (c.key === "condition") return (
                        <td key={c.key} className="px-0.5 py-0.5">
                          <ConditionPicker label={`${i + 1}번 ${c.label}`} value={r.condition} onChange={(val) => setCell(i, "condition", val)} />
                        </td>
                      );
                      return (
                        <td key={c.key} className="px-0.5 py-0.5">
                          <input aria-label={`${i + 1}번 ${c.label}`} title={msg} className={cellCtl} value={r[c.key]}
                            inputMode={c.key === "quantity" ? "numeric" : undefined} aria-invalid={!!msg}
                            onChange={(e) => setCell(i, c.key, e.target.value)} onPaste={(e) => onCellPaste(e, i, c.key)} />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {checked && used.some((r) => Object.keys(lineProblems(r)).length) && <p className="text-[12.5px] text-danger">빨간 칸을 고쳐 주세요. 칸에 마우스를 올리면 이유가 보입니다.</p>}
      </section>

      <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-[18px]">
        <h2 className="text-[15px] font-bold">보낼 업체 <span className="text-[12.5px] font-normal text-muted">고르고 &apos;저장하고 메일 발송&apos;을 누르면 업체마다 따로 보냅니다</span></h2>
        <VendorPicker vendors={vendors} picked={picked} onChange={setPicked} />
        {chosen.length > MAX_VENDORS && <p role="alert" className="text-[12.5px] text-danger">한 번에 {MAX_VENDORS}곳까지 보낼 수 있습니다. 나눠서 보내 주세요.</p>}
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" value="send" variant="primary" disabled={busy || sending || !chosen.length || chosen.length > MAX_VENDORS}>
          {sending ? `메일 보내는 중… (${chosen.length}곳)` : `저장하고 메일 발송 (${chosen.length}곳)`}
        </Button>
        <Button type="submit" value="save" disabled={busy || sending}>{busy && !sending ? "저장 중…" : editing ? "수정 저장만" : "저장만"}</Button>
        <Button asChild><Link href={cancelHref}>취소</Link></Button>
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
    l.condition = normalizeCondition(l.condition);
    return l;
  });
}

/** Condition: 칸을 누르면 New·Bulk·Refur·Renew 목록(왼쪽 정렬, 각각 체크박스)이 열린다. 여러 개를 고를 수 있다 */
function ConditionPicker({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!pos) return;
    const close = (e: Event) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setPos(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setPos(null); btn.current?.focus(); } };
    const hide = () => setPos(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", hide, true); window.removeEventListener("resize", hide); };
  }, [pos]);
  const on = conditionSet(value);
  const extra = [...on].filter((x) => !(CONDITIONS as readonly string[]).includes(x));
  const toggle = (o: string, checked: boolean) => {
    const next = new Set(on);
    if (checked) next.add(o); else next.delete(o);
    onChange(normalizeCondition([...next].join(", ")));
  };
  return (
    <>
      <button ref={btn} type="button" aria-label={label} aria-haspopup="true" aria-expanded={!!pos} title={value || "누르면 고를 수 있습니다"}
        className={cn(cellCtl, "flex items-center justify-between gap-1 text-left", !value && "text-muted")}
        onClick={(e) => { if (pos) { setPos(null); return; } const r = e.currentTarget.getBoundingClientRect(); setPos({ top: r.bottom + 2, left: r.left }); }}>
        <span className="truncate">{value || "선택"}</span><span aria-hidden className="text-[10px] text-muted">▾</span>
      </button>
      {pos && (
        <div ref={box} role="group" aria-label={`${label} 목록`} style={{ top: pos.top, left: pos.left }}
          className="fixed z-50 flex min-w-[130px] flex-col rounded-md border border-line bg-surface py-1 text-left shadow-lg">
          {[...CONDITIONS, ...extra].map((o) => (
            <label key={o} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13px] hover:bg-sunk">
              <input type="checkbox" checked={on.has(o)} onChange={(e) => toggle(o, e.target.checked)} />{o}
            </label>
          ))}
          {value && <button type="button" className="mt-1 border-t border-line px-3 pt-1.5 text-left text-[12px] text-muted hover:text-danger" onClick={() => onChange("")}>모두 해제</button>}
        </div>
      )}
    </>
  );
}
