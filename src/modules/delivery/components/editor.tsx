"use client";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { DEFAULT_SENDER, METHODS, type EditorNote } from "../lib";
import { createNoteAction, searchProductsAction, searchRecipientsAction, updateNoteAction } from "../server/actions";
import { Paper } from "./paper";

type Staff = { name: string; phone: string };
type Line = { key: number; pn: string; description: string; quantity: string };

const input = "w-full rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13.5px] text-ink aria-invalid:border-danger";
const label = "mt-2 mb-1 block text-xs font-medium text-muted";
const h2 = "mt-5 mb-2.5 border-b border-line pb-2 text-[15px] font-bold first:mt-0";
let keySeq = 0;
const blankLine = (): Line => ({ key: ++keySeq, pn: "", description: "", quantity: "1" });

/** 품목 자동완성(원본: 입력 180ms 뒤 검색, P/N·Description 어느 칸에서든) */
function ProductInputs({ line, onChange, onRemove, n }: { line: Line; onChange: (l: Line) => void; onRemove: () => void; n: number }) {
  const [list, setList] = useState<{ pn: string; description: string }[]>([]);
  const [focus, setFocus] = useState<"pn" | "description" | null>(null);
  const seq = useRef(0);
  function type(k: "pn" | "description", v: string) {
    onChange({ ...line, [k]: v });
    const my = ++seq.current;
    setList([]);
    if (!v.trim()) return;
    setTimeout(async () => {
      if (my !== seq.current) return;
      const r = await searchProductsAction({ q: v.trim() }).catch(() => null);
      if (my === seq.current && r?.ok) setList(r.data);
    }, 180);
  }
  return (
    <div className="relative my-1 grid grid-cols-[1fr_2fr_65px_34px] gap-1">
      {(["pn", "description"] as const).map((k) => (
        <input key={k} aria-label={`${n}행 ${k === "pn" ? "SKU" : "Description"}`} className={input} value={line[k]} autoComplete="off"
          onChange={(e) => type(k, e.target.value)} onFocus={() => setFocus(k)} onBlur={() => setTimeout(() => { setFocus(null); setList([]); }, 150)}
          onKeyDown={(e) => { if (e.key === "Escape") setList([]); }} />
      ))}
      <input aria-label={`${n}행 수량`} type="number" min={1} className={input} value={line.quantity} onChange={(e) => onChange({ ...line, quantity: e.target.value })} />
      <Button size="sm" aria-label={`${n}행 삭제`} onClick={onRemove}>×</Button>
      {focus && list.length > 0 && (
        <div role="listbox" aria-label="품목 검색 결과" className="absolute top-full right-0 left-0 z-10 max-h-60 overflow-auto rounded-sm border border-line bg-surface shadow-lg">
          {list.map((p) => (
            <button key={p.pn} type="button" role="option" aria-selected={false} className="block w-full px-2.5 py-1.5 text-left text-[12.5px] hover:bg-sunk"
              onMouseDown={(e) => e.preventDefault()} onClick={() => { seq.current++; onChange({ ...line, pn: p.pn, description: p.description }); setList([]); }}>
              {p.pn} | {p.description}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type Recipient = { destAddress: string; receiverCompany: string; receiverName: string; receiverTitle: string; receiverPhone: string; noteDate: string };

function RecipientSearch({ onPick }: { onPick: (r: Recipient) => void }) {
  const [q, setQ] = useState("");
  const [result, setResult] = useState<Recipient[] | null>(null);
  const search = useAction(searchRecipientsAction, setResult);
  return (
    <div className="mb-3 rounded-lg border border-line bg-sunk p-2.5">
      <label className={label} htmlFor="recipient-q">기존 수신처 검색</label>
      <div className="flex gap-2">
        <input id="recipient-q" className={input} value={q} placeholder="이름, 회사명, 주소, 연락처 검색" onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void search.run({ q }); } }} />
        <Button size="sm" className="shrink-0" disabled={search.busy} onClick={() => void search.run({ q })}>검색</Button>
      </div>
      <p className="mt-1 text-xs text-muted">검색어 없이 검색하면 기존 수신처 전체가 표시됩니다.</p>
      {search.error && <p role="alert" className="text-[12.5px] text-danger">{search.error.message}</p>}
      {result && (
        <div className="mt-2">
          <div className="flex items-center justify-between"><strong role="status" className="text-[13px]">{result.length}개 수신처</strong><Button size="sm" onClick={() => setResult(null)}>닫기</Button></div>
          <div className="max-h-[300px] overflow-auto" data-testid="recipients">
            {result.length === 0 && <p className="text-xs text-muted">검색 조건에 맞는 수신처가 없습니다. 직접 입력할 수 있습니다.</p>}
            {result.map((r, i) => (
              <button key={i} type="button" className="my-1 block w-full rounded-sm border border-line bg-surface p-2.5 text-left [overflow-wrap:anywhere] hover:bg-sunk"
                onClick={() => { onPick(r); setResult(null); }}>
                <strong>{[r.receiverCompany, r.receiverName, r.receiverTitle].filter(Boolean).join(" · ") || "수신처"}</strong>
                {[r.destAddress, r.receiverPhone, `최근 등록 건 납품일: ${r.noteDate}`].map((v, j) => <span key={j} className="mt-1 block text-xs text-muted">{v}</span>)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** 납품확인서 제작 화면: 왼쪽 입력, 오른쪽 A4 미리보기. readOnly 는 이력의 '상세' 보기 */
export function DeliveryEditor({ initial, blank, staff, canWrite, readOnly, autoPrint }: {
  initial: EditorNote; blank: EditorNote; staff: Staff[]; canWrite: boolean; readOnly: boolean; autoPrint: boolean;
}) {
  const router = useRouter();
  const [d, setD] = useState(initial);
  const [lines, setLines] = useState<Line[]>(() => initial.lines.map((l) => ({ ...l, key: ++keySeq })));
  const [warning, setWarning] = useState("");
  const half = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLElement>(null);
  const [zoom, setZoom] = useState(1);
  // 미리보기는 칸 너비에 맞춰 줄여 보여 준다(인쇄는 실제 크기)
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    const fit = () => setZoom(Math.min(1, el.clientWidth / 794));
    fit();
    const o = new ResizeObserver(fit);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const editing = !!initial.id && !readOnly;
  const [manualStaff, setManualStaff] = useState(() => !!initial.senderName && !staff.some((s) => s.name === initial.senderName));
  const staffPick = manualStaff ? "manual" : staff.some((s) => s.name === d.senderName) ? d.senderName : "";
  const set = (patch: Partial<EditorNote>) => setD((v) => ({ ...v, ...patch }));
  const paper = { ...d, lines };

  const save = useAction(editing ? updateNoteAction : createNoteAction, (r) => router.push(`/delivery/history?recent=${r.id}`));

  // 위쪽 절반을 넘으면 경고하고 등록·인쇄를 막는다(원본과 같음)
  useLayoutEffect(() => {
    const h = half.current;
    const last = h?.lastElementChild;
    setWarning(h && last && last.getBoundingClientRect().bottom > h.getBoundingClientRect().bottom - 10 ? "내용이 상단 절반을 초과합니다. 제품을 나누거나 내용을 줄여주세요." : "");
  }, [d, lines]);

  const printed = useRef(false);
  useEffect(() => {
    if (!autoPrint || printed.current) return;
    printed.current = true;
    const t = setTimeout(() => window.print(), 300);
    return () => clearTimeout(t);
  }, [autoPrint]);

  function register() {
    if (warning) return alert(warning);
    if (editing && !confirm("기존 납품 이력을 수정하시겠습니까?")) return;
    const body = {
      noteDate: d.noteDate, companyMode: d.companyMode, senderCompany: d.senderCompany, senderAddress: d.senderAddress, senderName: d.senderName,
      senderPhone: d.senderPhone, method: d.method, boxCount: d.boxCount, destAddress: d.destAddress, receiverCompany: d.receiverCompany,
      receiverName: d.receiverName, receiverTitle: d.receiverTitle, receiverPhone: d.receiverPhone, cutLine: d.cutLine,
      lines: lines.filter((l) => l.pn.trim() || l.description.trim()).map(({ pn, description, quantity }) => ({ pn, description, quantity })),
      ...(editing && { id: initial.id, version: initial.version }),
    };
    void save.run(body);
  }
  function reset() {
    if (!confirm("입력 내용을 초기화할까요?")) return;
    if (initial.id) return router.push("/delivery");
    setD(blank);
    setManualStaff(!!blank.senderName && !staff.some((s) => s.name === blank.senderName));
    setLines([blankLine()]);
  }
  const err = save.fields;
  const field = (k: keyof EditorNote, text: string, type = "text") => (
    <div>
      <label className={label} htmlFor={`f-${k}`}>{text}</label>
      <input id={`f-${k}`} type={type} min={type === "number" ? 1 : undefined} className={input} aria-invalid={!!err[k]} value={String(d[k])}
        onChange={(e) => set({ [k]: e.target.value })} />
      {err[k] && <p className="text-[12.5px] text-danger">{err[k]}</p>}
    </div>
  );

  return (
    <div className="flex flex-wrap items-start gap-5">
      <style>{"@media print{@page{size:A4 portrait;margin:0}body *{visibility:hidden!important}[data-print-paper],[data-print-paper] *{visibility:visible!important}[data-print-paper]{position:fixed!important;left:0;top:0}}"}</style>
      <fieldset disabled={readOnly || !canWrite} className="max-w-[650px] min-w-[320px] flex-1 rounded-[12px] border border-line bg-surface p-5 print:hidden">
        {readOnly && <p className="mb-3 rounded-md bg-sunk px-3 py-2 text-[13px]">저장된 납품확인서를 보는 중입니다. 고치려면 이력에서 <b>수정</b>을 누르세요.</p>}
        {editing && <p className="mb-3 font-bold text-ar" role="status">기존 이력 수정 중</p>}
        <h2 className={h2}>01 보내는 곳</h2>
        {field("noteDate", "납품일자", "date")}
        <label className={label} htmlFor="f-companyMode">회사명</label>
        <select id="f-companyMode" className={input} value={d.companyMode}
          onChange={(e) => set(e.target.value === "manual" ? { companyMode: "manual", senderCompany: "", senderAddress: "" } : { companyMode: "default", senderCompany: DEFAULT_SENDER.company, senderAddress: DEFAULT_SENDER.address })}>
          <option value="default">용진솔루션</option><option value="manual">직접입력</option>
        </select>
        {d.companyMode === "manual" && field("senderCompany", "회사명 직접입력")}
        {field("senderAddress", "회사 주소")}
        <label className={label} htmlFor="f-staff">담당자</label>
        <select id="f-staff" className={input} value={staffPick}
          onChange={(e) => { const s = staff.find((x) => x.name === e.target.value); setManualStaff(e.target.value === "manual"); set(s ? { senderName: s.name, senderPhone: s.phone } : { senderName: "", senderPhone: "" }); }}>
          <option value="">담당자 선택</option>
          {staff.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
          <option value="manual">직접입력</option>
        </select>
        {staffPick === "manual" && field("senderName", "담당자명 직접입력")}
        {err.senderName && staffPick !== "manual" && <p className="text-[12.5px] text-danger">{err.senderName}</p>}
        {field("senderPhone", "연락처")}
        <Button size="sm" className="mt-2" onClick={() => set({ companyMode: "default", senderCompany: DEFAULT_SENDER.company, senderAddress: DEFAULT_SENDER.address })}>회사 기본값 복원</Button>

        <h2 className={h2}>02 제품 정보</h2>
        <div className="grid grid-cols-[1fr_2fr_65px_34px] gap-1 text-xs text-muted"><span>SKU (P/N)</span><span>Description</span><span>수량</span></div>
        {lines.map((l, i) => (
          <ProductInputs key={l.key} n={i + 1} line={l} onChange={(nl) => setLines((ls) => ls.map((x) => (x.key === l.key ? nl : x)))}
            onRemove={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [blankLine()]))} />
        ))}
        {(err.lines || Object.entries(err).find(([k]) => k.startsWith("lines."))?.[1]) && <p className="text-[12.5px] text-danger">{err.lines ?? Object.entries(err).find(([k]) => k.startsWith("lines."))?.[1]}</p>}
        <Button size="sm" onClick={() => setLines((ls) => [...ls, blankLine()])}>+ 제품 추가</Button>

        <h2 className={h2}>03 배송 정보</h2>
        <label className={label} htmlFor="f-method">배송 방법</label>
        <select id="f-method" className={input} value={d.method} onChange={(e) => set({ method: e.target.value })}>
          {[...new Set([...METHODS, d.method])].map((m) => <option key={m}>{m}</option>)}
        </select>
        {field("boxCount", "BOX 수량", "number")}

        <h2 className={h2}>04 받는 곳</h2>
        {canWrite && !readOnly && <RecipientSearch onPick={(r) => set({ destAddress: r.destAddress, receiverCompany: r.receiverCompany, receiverName: r.receiverName, receiverTitle: r.receiverTitle, receiverPhone: r.receiverPhone })} />}
        {field("destAddress", "주소")}
        {field("receiverCompany", "회사명")}
        {field("receiverName", "담당자")}
        {field("receiverTitle", "직함")}
        {field("receiverPhone", "연락처")}

        <h2 className={h2}>05 출력</h2>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={d.cutLine} onChange={(e) => set({ cutLine: e.target.checked })} />중앙 절취선 표시</label>
        <p role="alert" className="mt-2 min-h-[1.2em] text-[12.5px] text-danger">{warning || (save.error && !Object.keys(err).length ? save.error.message : save.error ? "입력 내용을 확인하세요. 빨간 글씨로 표시한 칸을 고치세요." : "")}</p>
        <div className="flex flex-wrap gap-2">
          {canWrite && !readOnly && <Button variant="primary" disabled={save.busy} onClick={register}>{save.busy ? "저장 중…" : editing ? "수정 완료" : "납품확인서 등록"}</Button>}
          {canWrite && !readOnly && <Button onClick={reset}>신규 작성</Button>}
        </div>
        {!readOnly && <p className="mt-2 text-xs text-muted">등록 후 이력 조회에서 PDF, Excel, 출력 기능을 이용하세요.</p>}
      </fieldset>
      {readOnly && (
        <div className="flex gap-2 print:hidden">
          <Button variant="primary" onClick={() => (warning ? alert(warning) : window.print())}>인쇄 · PDF 저장</Button>
        </div>
      )}
      <section ref={view} className="min-w-[320px] flex-1">
        <h2 className="mb-2.5 text-[15px] font-bold print:hidden">A4 인쇄 미리보기</h2>
        <div className={cn("w-fit print:![zoom:1]", warning && "outline-2 outline-danger")} style={{ zoom }} data-testid="paper-zoom"><Paper ref={half} d={paper} /></div>
      </section>
    </div>
  );
}
