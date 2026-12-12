import { forwardRef } from "react";
import { receiverLine, senderLine, type PaperData } from "../lib";

const cell = "border border-black px-[1mm] py-[2mm] [overflow-wrap:anywhere]";
const blank = " ";

/**
 * 납품확인서(원본과 같은 배치). A4 는 세로 용지 위쪽 절반에 인쇄하고 가운데 절취선,
 * A5 는 같은 크기(가로 210×148.5mm) 한 장에 인쇄한다.
 * 인쇄물이라 화면 테마와 상관없이 흰 바탕·검은 글자로 고정한다.
 * 인쇄할 때는 이 종이만 보이도록 data-print-paper 를 쓴다(editor.tsx 의 인쇄 스타일).
 */
export const Paper = forwardRef<HTMLDivElement, { d: PaperData }>(function Paper({ d }, half) {
  const rows = [...d.lines];
  while (rows.length < 3) rows.push({ pn: "", description: "", remark: "", quantity: "" });
  const a5 = d.paperSize === "A5";
  return (
    <div data-print-paper data-paper={d.paperSize}
      className={`relative ${a5 ? "h-[148.5mm]" : "h-[297mm]"} w-[210mm] shrink-0 bg-white font-['Malgun_Gothic',Arial,sans-serif] text-black shadow-[0_2px_12px_#aab4c0] print:shadow-none`}>
      <div ref={half} className="flex h-[148.5mm] flex-col gap-[2mm] px-[12mm] pt-[7mm] pb-[7mm]">
        <h1 className="text-center font-['Malgun_Gothic','맑은_고딕',sans-serif] text-[14pt] leading-none font-bold">납품확인서</h1>
        <div className="text-[12pt] leading-[1.45] [overflow-wrap:anywhere]">
          <div className="flex justify-between"><b>보내는 곳</b><span className="text-[10pt]">{d.noteDate}</span></div>
          <div>{d.senderAddress}</div>
          <div className="whitespace-pre-wrap">{senderLine(d)}</div>
        </div>
        <div className="my-[3mm] flex items-center gap-[3mm]">
          {/* eslint-disable-next-line @next/next/no-img-element -- 인쇄용 고정 크기 취급주의 이미지 */}
          {d.caution && <img src="/delivery-logo.png" alt="취급주의" className="max-h-[30mm] w-[32mm] shrink-0 object-contain" />}
          <table className="w-full table-fixed border-collapse text-[10pt]">
            <colgroup><col className="w-[22%]" /><col className="w-[44%]" /><col className="w-[22%]" /><col className="w-[12%]" /></colgroup>
            <thead><tr>{["SKU (P/N)", "Description", "비고/Serial Number", "수량"].map((h) => <th key={h} className={`${cell} font-normal`}>{h}</th>)}</tr></thead>
            <tbody data-testid="paper-lines">{rows.map((r, i) => (
              <tr key={i}>
                <td className={`${cell} text-center`}>{r.pn || blank}</td>
                <td className={cell}>{r.description || blank}</td>
                <td className={`${cell} text-center`}>{r.remark || blank}</td>
                <td className={`${cell} text-center`}>{r.quantity || blank}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="mt-[2mm] flex gap-[15mm] text-[14pt] font-bold"><span>{d.method}</span><span>B O X : {d.boxCount}</span></div>
        <div className="border-t border-black pt-[2mm] text-right text-[14pt] leading-[1.35] [overflow-wrap:anywhere]">
          <b>받는 곳</b>
          <p className="my-[1mm]">{d.destAddress}</p>
          <p className="my-[1mm]">{d.receiverCompany}</p>
          <p className="my-[1mm]">{receiverLine(d)}</p>
        </div>
      </div>
      {d.cutLine && !a5 && <div className="absolute top-[148.5mm] w-full border-t border-dashed border-[#aaa]" data-testid="cut-line" />}
    </div>
  );
});
