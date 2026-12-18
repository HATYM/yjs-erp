"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { DEFAULT_SENDER, METHODS, PAPER_SIZES, type EditorNote, type PaperSize } from "../lib";
import { MAX_PRODUCT_UPLOAD } from "../schema";
import { createNoteAction, readNoteLinesAction, searchContactsAction, searchProductsAction, updateNoteAction } from "../server/actions";
import { readBase64 } from "./products-admin";
import { Paper } from "./paper";
import { AddressSearch } from "./address-search";
import { Suggest } from "./suggest";

type Sender = { name: string; phone: string };
type Line = { key: number; pn: string; description: string; remark: string; quantity: string };

const input = "w-full rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13.5px] text-ink aria-invalid:border-danger";
const label = "mt-2 mb-1 block text-xs font-medium text-muted";
/** 입력 칸 두 개를 한 줄에 */
const pair = "grid grid-cols-2 items-start gap-x-3";
const h2 = "mt-5 mb-2.5 border-b border-line pb-2 text-[15px] font-bold first:mt-0";
let keySeq = 0;
const blankLine = (): Line => ({ key: ++keySeq, pn: "", description: "", remark: "", quantity: "1" });

/** 품목 자동완성(원본: 입력 180ms 뒤 검색, P/N·Description 어느 칸에서든). 고르면 두 칸을 함께 채운다 */
function ProductInputs({ line, onChange, onRemove, n }: { line: Line; onChange: (l: Line) => void; onRemove: () => void; n: number }) {
  const find = async (q: string) => { const r = await searchProductsAction({ q }); return r.ok ? r.data : []; };
  return (
    <div className="my-1 grid grid-cols-[1fr_1.6fr_60px_1fr_34px] gap-1">
      {(["pn", "description"] as const).map((k) => (
        <Suggest key={k} ariaLabel={`${n}행 ${k === "pn" ? "SKU" : "Description"}`} className={input} value={line[k]} listLabel="품목 검색 결과"
          onChange={(v) => onChange({ ...line, [k]: v })} find={find} onPick={(p) => onChange({ ...line, pn: p.pn, description: p.description })}
          render={(p) => `${p.pn} | ${p.description}`} />
      ))}
      <input aria-label={`${n}행 수량`} type="number" min={1} className={input} value={line.quantity} onChange={(e) => onChange({ ...line, quantity: e.target.value })} />
      <input aria-label={`${n}행 비고/Serial Number`} className={input} value={line.remark} onChange={(e) => onChange({ ...line, remark: e.target.value })} />
      <Button size="sm" aria-label={`${n}행 삭제`} onClick={onRemove}>×</Button>
    </div>
  );
}

type Contact = { id: string; company: string; address: string; name: string; title: string; phone: string; source: string };
const findContacts = async (q: string, all = false) => { if (!q && !all) return []; const r = await searchContactsAction({ q }); return r.ok ? r.data : []; };
const contactText = (c: Contact) => <><strong>{[c.company, c.name, c.title].filter(Boolean).join(" · ")}</strong><span className="block text-muted">{[c.address, c.phone].filter(Boolean).join(" · ")}</span></>;

function RecipientSearch({ onPick }: { onPick: (r: Contact) => void }) {
  const [q, setQ] = useState("");
  const [result, setResult] = useState<Contact[] | null>(null);
  const search = useAction(searchContactsAction, setResult);
  return (
    <div className="mb-3 rounded-lg border border-line bg-sunk p-2.5">
      <label className={label} htmlFor="recipient-q">거래처 검색</label>
      <div className="flex gap-2">
        <input id="recipient-q" className={input} value={q} placeholder="이름, 회사명, 주소, 연락처 검색" onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void search.run({ q }); } }} />
        <Button size="sm" className="shrink-0" disabled={search.busy} onClick={() => void search.run({ q })}>검색</Button>
      </div>
      <p className="mt-1 text-xs text-muted">거래처 DB(거래처 관리)에서 찾습니다. 검색어 없이 검색하면 처음 200개가 표시됩니다.</p>
      {search.error && <p role="alert" className="text-[12.5px] text-danger">{search.error.message}</p>}
      {result && (
        <div className="mt-2">
          <div className="flex items-center justify-between"><strong role="status" className="text-[13px]">{result.length}개 거래처</strong><Button size="sm" onClick={() => setResult(null)}>닫기</Button></div>
          <div className="max-h-[300px] overflow-auto" data-testid="recipients">
            {result.length === 0 && <p className="text-xs text-muted">검색 조건에 맞는 거래처가 없습니다. 직접 입력하면 등록할 때 거래처 DB에 추가됩니다.</p>}
            {result.map((r) => (
              <button key={r.id} type="button" className="my-1 block w-full rounded-sm border border-line bg-surface p-2.5 text-left text-[12.5px] [overflow-wrap:anywhere] hover:bg-sunk"
                onClick={() => { onPick(r); setResult(null); }}>{contactText(r)}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** 납품확인서 입력 화면: 왼쪽 입력, 오른쪽 A4 미리보기. readOnly 는 이력의 '상세' 보기 */
export function DeliveryEditor({ initial, blank, senders, canWrite, readOnly, autoPrint }: {
  initial: EditorNote; blank: EditorNote; senders: Sender[]; canWrite: boolean; readOnly: boolean; autoPrint: boolean;
}) {
  const router = useRouter();
  const [d, setD] = useState(initial);
  const [lines, setLines] = useState<Line[]>(() => initial.lines.map((l) => ({ ...l, key: ++keySeq })));
  const [warning, setWarning] = useState("");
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
  const listed = (name: string) => senders.some((s) => s.name === name);
  const [manualSender, setManualSender] = useState(() => !!initial.senderName && !listed(initial.senderName));
  const senderPick = manualSender ? "manual" : listed(d.senderName) ? d.senderName : "";
  const set = (patch: Partial<EditorNote>) => setD((v) => ({ ...v, ...patch }));
  const paper = { ...d, lines };

  const save = useAction(editing ? updateNoteAction : createNoteAction, (r) => router.push(`/delivery/history?recent=${r.id}`));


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
      receiverName: d.receiverName, receiverTitle: d.receiverTitle, receiverPhone: d.receiverPhone, cutLine: d.cutLine, paperSize: d.paperSize, caution: d.caution,
      lines: lines.filter((l) => l.pn.trim() || l.description.trim()).map(({ pn, description, remark, quantity }) => ({ pn, description, remark, quantity })),
      ...(editing && { id: initial.id, version: initial.version }),
    };
    void save.run(body);
  }
  function reset() {
    if (!confirm("입력 내용을 초기화할까요?")) return;
    if (initial.id) return router.push("/delivery");
    setD(blank);
    setManualSender(!!blank.senderName && !listed(blank.senderName));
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

  const pickRecipient = (c: Contact) => set({ destAddress: c.address, receiverCompany: c.company, receiverName: c.name, receiverTitle: c.title, receiverPhone: c.phone });
  // 받는 곳 회사명·담당자: 입력하면 거래처 DB를 보여 주고, 고르면 주소·회사명·담당자·직함·연락처를 함께 채운다
  const recipientField = (k: "receiverCompany" | "receiverName", text: string) => (
    <div>
      <label className={label} htmlFor={`f-${k}`}>{text}</label>
      <Suggest<Contact> id={`f-${k}`} className={input} value={d[k]} invalid={!!err[k]} listLabel="거래처" onChange={(v) => set({ [k]: v })}
        find={(q) => findContacts(q)} onPick={pickRecipient} render={contactText} />
      {err[k] && <p className="text-[12.5px] text-danger">{err[k]}</p>}
    </div>
  );

  return (
    <div className="flex flex-wrap items-start gap-5">
      <style>{`@media print{@page{size:${d.paperSize === "A5" ? "A5 landscape" : "A4 portrait"};margin:0}body>*:not([data-print-root]){display:none!important}}`}</style>
      <fieldset disabled={readOnly || !canWrite} className="max-w-[650px] min-w-[320px] flex-1 rounded-[12px] border border-line bg-surface p-5 print:hidden">
        {readOnly && <p className="mb-3 rounded-md bg-sunk px-3 py-2 text-[13px]">저장된 납품확인서를 보는 중입니다. 고치려면 이력에서 <b>수정</b>을 누르세요.</p>}
        {editing && <p className="mb-3 font-bold text-ar" role="status">기존 이력 수정 중</p>}
        <h2 className={h2}>01 보내는 곳</h2>
        {/* 납품일자·담당자 / 회사명·연락처 두 줄. 직접입력 칸은 고른 칸 아래에 붙는다 */}
        <div className={pair}>
        {field("noteDate", "납품일자", "date")}
        <div>
        <label className={label} htmlFor="f-staff">담당자</label>
        <select id="f-staff" className={input} value={senderPick} aria-invalid={!!err.senderName}
          onChange={(e) => {
            const s = senders.find((x) => x.name === e.target.value);
            const manual = e.target.value === "manual";
            setManualSender(manual);
            // 담당자를 직접입력하면 외부 회사로 보는 것이므로 회사명도 직접입력으로 바꾼다
            const company = manual && d.companyMode !== "manual" ? { companyMode: "manual" as const, senderCompany: "", senderAddress: "" } : {};
            set(s ? { senderName: s.name, senderPhone: s.phone } : { senderName: "", senderPhone: "", ...company });
          }}>
          <option value="">담당자 선택</option>
          {senders.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
          <option value="manual">직접입력</option>
        </select>
        {senders.length === 0 && <p className="mt-1 text-xs text-danger">등록된 보내는 담당자가 없습니다. <Link className="underline" href="/delivery/contacts">거래처 관리 › 보내는 담당자</Link>에서 직원 이름·연락처를 추가하세요.</p>}
        {senderPick === "manual" && d.companyMode === "manual" && (
          // 회사명·담당자 모두 직접입력: 담당자 이름으로 거래처 DB를 찾아 회사명·회사 주소·연락처를 함께 채운다
          <div>
            <label className={label} htmlFor="f-senderName">담당자명 직접입력</label>
            <Suggest<Contact> id="f-senderName" className={input} value={d.senderName} invalid={!!err.senderName} listLabel="거래처"
              onChange={(v) => set({ senderName: v })} find={(q) => findContacts(q)} render={contactText}
              onPick={(c) => set({ senderName: c.name, senderPhone: c.phone, senderCompany: c.company, senderAddress: c.address })} />
            <p className="mt-1 text-xs text-muted">입력하면 거래처 DB에서 찾아 회사명·회사 주소·연락처를 불러옵니다.</p>
            {err.senderName && <p className="text-[12.5px] text-danger">{err.senderName}</p>}
          </div>
        )}
        {senderPick === "manual" && d.companyMode !== "manual" && field("senderName", "담당자명 직접입력")}
        {err.senderName && senderPick !== "manual" && <p className="text-[12.5px] text-danger">{err.senderName}</p>}
        </div>
        <div>
        <label className={label} htmlFor="f-companyMode">회사명</label>
        <select id="f-companyMode" className={input} value={d.companyMode}
          onChange={(e) => set(e.target.value === "manual" ? { companyMode: "manual", senderCompany: "", senderAddress: "" } : { companyMode: "default", senderCompany: DEFAULT_SENDER.company, senderAddress: DEFAULT_SENDER.address })}>
          <option value="default">용진솔루션</option><option value="manual">직접입력</option>
        </select>
        {d.companyMode === "manual" && (
          <div>
            <label className={label} htmlFor="f-senderCompany">회사명 직접입력</label>
            <Suggest<Contact> id="f-senderCompany" className={input} value={d.senderCompany} invalid={!!err.senderCompany} listLabel="거래처"
              onChange={(v) => set({ senderCompany: v })} find={(q) => findContacts(q)} render={contactText}
              onPick={(c) => { set({ senderCompany: c.company, senderAddress: c.address, ...(c.name && { senderName: c.name, senderPhone: c.phone }) }); if (c.name) setManualSender(!listed(c.name)); }} />
            <p className="mt-1 text-xs text-muted">입력하면 거래처 DB에서 찾아 회사 주소(담당자·연락처)를 불러옵니다.</p>
            {err.senderCompany && <p className="text-[12.5px] text-danger">{err.senderCompany}</p>}
          </div>
        )}
        </div>
        {field("senderPhone", "연락처")}
        </div>
        <label className={label} htmlFor="f-senderAddress">회사 주소</label>
        <div className="flex gap-1.5">
          <input id="f-senderAddress" className={cn(input, d.companyMode === "default" && "bg-sunk text-muted")} readOnly={d.companyMode === "default"} aria-invalid={!!err.senderAddress}
            value={d.senderAddress} onChange={(e) => set({ senderAddress: e.target.value })} />
          {d.companyMode === "manual" && !readOnly && <AddressSearch onPick={(a) => set({ senderAddress: a })} />}
        </div>
        {d.companyMode === "default" && <p className="mt-1 text-xs text-muted">회사명에서 직접입력을 고르면 주소를 입력할 수 있습니다.</p>}
        {err.senderAddress && <p className="text-[12.5px] text-danger">{err.senderAddress}</p>}
        <Button size="sm" className="mt-2" onClick={() => set({ companyMode: "default", senderCompany: DEFAULT_SENDER.company, senderAddress: DEFAULT_SENDER.address })}>회사 기본값 복원</Button>

        <h2 className={h2}>02 납품품목</h2>
        {canWrite && !readOnly && <LineUpload onLoad={(ls) => setLines((cur) => [...cur.filter((x) => x.pn.trim() || x.description.trim()), ...ls.map((l) => ({ ...l, key: ++keySeq }))])} />}
        <div className="grid grid-cols-[1fr_1.6fr_60px_1fr_34px] gap-1 text-xs text-muted"><span>SKU (P/N)</span><span>Description</span><span>수량</span><span>비고/Serial Number</span></div>
        {lines.map((l, i) => (
          <ProductInputs key={l.key} n={i + 1} line={l} onChange={(nl) => setLines((ls) => ls.map((x) => (x.key === l.key ? nl : x)))}
            onRemove={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [blankLine()]))} />
        ))}
        {(err.lines || Object.entries(err).find(([k]) => k.startsWith("lines."))?.[1]) && <p className="text-[12.5px] text-danger">{err.lines ?? Object.entries(err).find(([k]) => k.startsWith("lines."))?.[1]}</p>}
        <Button size="sm" onClick={() => setLines((ls) => [...ls, blankLine()])}>+ 제품 추가</Button>

        <h2 className={h2}>03 배송 정보</h2>
        <div className={pair}>
          <div>
            <label className={label} htmlFor="f-method">배송 방법</label>
            <select id="f-method" className={input} value={d.method} onChange={(e) => set({ method: e.target.value })}>
              {[...new Set([...METHODS, d.method])].map((m) => <option key={m}>{m}</option>)}
            </select>
          </div>
          {field("boxCount", "BOX 수량", "number")}
        </div>

        <h2 className={h2}>04 받는 곳</h2>
        {canWrite && !readOnly && <RecipientSearch onPick={pickRecipient} />}
        <div>
          <label className={label} htmlFor="f-destAddress">주소</label>
          <div className="flex gap-1.5">
            <input id="f-destAddress" className={input} aria-invalid={!!err.destAddress} value={d.destAddress} onChange={(e) => set({ destAddress: e.target.value })} />
            {canWrite && !readOnly && <AddressSearch onPick={(a) => set({ destAddress: a })} />}
          </div>
          {err.destAddress && <p className="text-[12.5px] text-danger">{err.destAddress}</p>}
        </div>
        <div className={pair}>
          {recipientField("receiverCompany", "회사명")}
          {recipientField("receiverName", "담당자")}
          {field("receiverTitle", "직함")}
          {field("receiverPhone", "연락처")}
        </div>

        <h2 className={h2}>05 출력</h2>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
          <label className="flex items-center gap-2">용지
            <select aria-label="용지" className={cn(input, "w-auto py-1")} value={d.paperSize} onChange={(e) => set({ paperSize: e.target.value as PaperSize })}>
              {PAPER_SIZES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={d.caution} onChange={(e) => set({ caution: e.target.checked })} />취급주의</label>
        </div>
        <p className="mt-1 text-xs text-muted">{d.paperSize === "A5" ? "A5 가로 용지에 인쇄합니다." : "A4 세로 용지 전체에 인쇄합니다."} 품목이 많으면 다음 장으로 이어집니다.</p>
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
        <h2 className="mb-2.5 text-[15px] font-bold print:hidden">{d.paperSize} 인쇄 미리보기</h2>
        <div className={cn("w-fit print:![zoom:1]", warning && "outline-2 outline-danger")} style={{ zoom }} data-testid="paper-zoom"><Paper d={paper} onOverflow={(o) => setWarning(o ? "내용이 한 장을 넘습니다. 주소·이름이나 품목 설명을 줄여주세요." : "")} /></div>
      </section>
    </div>
  );
}

const LINE_TEMPLATE = "/api/delivery/template/lines"; // 파일 내려받기(페이지 이동 아님)

/** 납품품목 엑셀 양식 내려받기 · 올려서 칸 채우기(저장은 '납품확인서 등록' 때) */
function LineUpload({ onLoad }: { onLoad: (lines: Omit<Line, "key">[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState("");
  const [fileKey, setFileKey] = useState(0);
  const up = useAction(readNoteLinesAction, (r) => {
    onLoad(r.lines);
    setFileKey((k) => k + 1);
    setMsg(`${r.lines.length}개 품목을 불러왔습니다.${r.skipped ? ` 수량이 잘못된 줄 ${r.skipped}개는 건너뛰었습니다(${r.skippedRows.join(", ")}번째 줄).` : ""}`);
  });
  async function pick(f: File | undefined) {
    setMsg("");
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) return setMsg("엑셀 파일(.xlsx)만 올릴 수 있습니다.");
    if (f.size > MAX_PRODUCT_UPLOAD) return setMsg("파일이 너무 큽니다(2MB까지).");
    await up.run({ name: f.name, file: await readBase64(f) });
  }
  return (
    <div className="mb-2 flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="sm"><a href={LINE_TEMPLATE}>납품품목 엑셀 양식</a></Button>
        <Button size="sm" variant="primary" disabled={up.busy} onClick={() => input.current?.click()}>{up.busy ? "불러오는 중…" : "납품품목 엑셀 업로드"}</Button>
        <input ref={input} key={fileKey} type="file" accept=".xlsx" aria-label="납품품목 엑셀 파일" tabIndex={-1} className="sr-only" disabled={up.busy} onChange={(e) => void pick(e.target.files?.[0])} />
      </div>
      <p role="status" className={cn("text-[12.5px]", up.error ? "text-danger" : "text-ok")}>{up.error?.message ?? msg}</p>
    </div>
  );
}
