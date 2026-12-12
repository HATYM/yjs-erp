"use client";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { receiverLine, senderLine, type PaperData } from "../lib";

type Line = PaperData["lines"][number];
const noop = () => () => {};
const cell = "border border-black px-[1mm] py-[2mm] [overflow-wrap:anywhere]";
const blank = " ";
const HEADS = ["SKU (P/N)", "Description", "수량", "비고/Serial Number"];

function LineTable({ rows, pad, testId }: { rows: Line[]; pad: boolean; testId?: string }) {
  const filled = [...rows];
  if (pad) while (filled.length < 3) filled.push({ pn: "", description: "", quantity: "", remark: "" });
  return (
    <table className="w-full table-fixed border-collapse text-[10pt]">
      <colgroup><col className="w-[22%]" /><col className="w-[44%]" /><col className="w-[12%]" /><col className="w-[22%]" /></colgroup>
      <thead><tr>{HEADS.map((h) => <th key={h} className={`${cell} font-normal`}>{h}</th>)}</tr></thead>
      <tbody data-testid={testId}>{filled.map((r, i) => (
        <tr key={i} data-line={i < rows.length ? "" : undefined}>
          <td className={`${cell} text-center`}>{r.pn || blank}</td>
          <td className={cell}>{r.description || blank}</td>
          <td className={`${cell} text-center`}>{r.quantity || blank}</td>
          <td className={`${cell} text-center`}>{r.remark || blank}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

/** 한 장. 순서는 보내는 곳(첫 장) → 납품품목 → 배송 정보 · 받는 곳(마지막 장). 2장 이상이면 아래에 보내는 회사명 · 쪽 번호 */
function Sheet({ d, rows, index, total, screen }: { d: PaperData; rows: Line[]; index: number; total: number; screen: boolean }) {
  const a5 = d.paperSize === "A5";
  const first = index === 0, last = index === total - 1;
  return (
    <div data-sheet className={`relative ${a5 ? "h-[148.5mm]" : "h-[297mm]"} w-[210mm] shrink-0 bg-white font-['Malgun_Gothic',Arial,sans-serif] text-black ${screen ? "shadow-[0_2px_12px_#aab4c0]" : "overflow-hidden [&:not(:last-child)]:break-after-page"}`}>
      <div data-page className="relative h-full px-[12mm] pt-[7mm]">
        <div data-body className="flex flex-col gap-[2mm]">
          <h1 className="text-center font-['Malgun_Gothic','맑은_고딕',sans-serif] text-[14pt] leading-none font-bold">납품확인서</h1>
          {first && (
            <div className="text-[12pt] leading-[1.45] [overflow-wrap:anywhere]">
              <div className="flex justify-between"><b>보내는 곳</b><span className="text-[10pt]">{d.noteDate}</span></div>
              <div>{d.senderAddress}</div>
              <div className="whitespace-pre-wrap">{senderLine(d)}</div>
            </div>
          )}
          {(first || rows.length > 0) && (
            <div className={`my-[3mm] flex gap-[3mm] ${rows.length > 3 ? "items-start" : "items-center"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- 인쇄용 고정 크기 취급주의 이미지 */}
              {first && d.caution && <img src="/delivery-logo.png" alt="취급주의" className="max-h-[30mm] w-[32mm] shrink-0 object-contain" />}
              <LineTable rows={rows} pad={total === 1} testId={screen && first ? "paper-lines" : undefined} />
            </div>
          )}
          {last && (
            <>
              <div className="mt-[2mm] flex gap-[15mm] text-[14pt] font-bold"><span>{d.method}</span><span>B O X : {d.boxCount}</span></div>
              <div className="border-t border-black pt-[2mm] text-right text-[14pt] leading-[1.35] [overflow-wrap:anywhere]">
                <b>받는 곳</b>
                <p className="my-[1mm]">{d.destAddress}</p>
                <p className="my-[1mm]">{d.receiverCompany}</p>
                <p className="my-[1mm]">{receiverLine(d)}</p>
              </div>
            </>
          )}
        </div>
        {/* 내용이 넘으면 안 되는 선(아래 쪽 번호 자리 위) */}
        <div data-limit className="absolute inset-x-0 bottom-[11mm] h-0" />
        {total > 1 && (
          <div className="absolute inset-x-[12mm] bottom-[4mm] text-[9pt]" data-testid={screen ? "paper-footer" : undefined}>
            <span className="block max-w-[40%] truncate">{d.senderCompany}</span>
            <span className="absolute inset-x-0 top-0 text-center">{index + 1} / {total}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 납품확인서 미리보기·인쇄. A4 는 세로 용지 전체, A5 는 가로 용지(210×148.5mm) 전체에 인쇄한다.
 * 품목이 한 장을 넘으면 다음 장에 품목 표를 이어 싣고, 배송 정보·받는 곳은 마지막 품목 다음(마지막 장)에 둔다.
 * 인쇄물이라 화면 테마와 상관없이 흰 바탕·검은 글자로 고정한다.
 * 인쇄는 body 바로 아래에 같은 종이를 따로 그려(data-print-root) 그것만 찍는다(editor.tsx 의 인쇄 스타일).
 */
export function Paper({ d, onOverflow }: { d: PaperData; onOverflow?: (over: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const sig = JSON.stringify(d);
  const [flow, setFlow] = useState({ sig, starts: [0] });
  const starts = flow.sig === sig ? flow.starts : [0];
  const pages = starts.map((s, i) => d.lines.slice(s, starts[i + 1] ?? d.lines.length));
  const over = useRef<boolean | null>(null);
  const report = useRef(onOverflow);
  useLayoutEffect(() => { report.current = onOverflow; });

  // 넘친 장을 찾아 넘친 만큼의 줄을 다음 장으로 보낸다(한 번에 한 장씩, 그릴 때마다 다시 잰다).
  // 줄을 옮겨도 마지막 장의 배송 정보·받는 곳이 넘치면 그것만 새 장으로 보낸다.
  useLayoutEffect(() => {
    const starts = flow.sig === sig ? flow.starts : [0];
    const sheets = [...(box.current?.querySelectorAll<HTMLElement>("[data-page]") ?? [])];
    let stuck = false;
    for (const [p, page] of sheets.entries()) {
      const limit = page.querySelector("[data-limit]")!.getBoundingClientRect().top;
      let excess = page.querySelector("[data-body]")!.getBoundingClientRect().bottom - limit;
      if (excess <= 0.5) continue;
      const rows = [...page.querySelectorAll<HTMLElement>("tr[data-line]")];
      let move = 0;
      while (move < rows.length - 1 && excess > 0.5) {
        excess -= rows[rows.length - 1 - move]!.getBoundingClientRect().height;
        move++;
      }
      const isLast = p === sheets.length - 1;
      if (excess > 0.5 && isLast && rows.length > 0) { setFlow({ sig, starts: [...starts, d.lines.length] }); return; }
      if (move === 0) { stuck = true; continue; }
      setFlow({ sig, starts: [...starts.slice(0, p + 1), starts[p]! + rows.length - move] });
      return;
    }
    if (over.current !== stuck) { over.current = stuck; report.current?.(stuck); }
  }, [sig, flow, d.lines.length]);

  const mounted = useSyncExternalStore(noop, () => true, () => false); // 인쇄용 사본은 브라우저에서만
  const sheets = (screen: boolean) => pages.map((rows, i) => <Sheet key={i} d={d} rows={rows} index={i} total={pages.length} screen={screen} />);
  return (
    <>
      <div ref={box} className="flex flex-col gap-4" data-pages={pages.length}>{sheets(true)}</div>
      {mounted && createPortal(<div data-print-root className="hidden print:block">{sheets(false)}</div>, document.body)}
    </>
  );
}
