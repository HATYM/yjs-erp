"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { fullAddress, type AddressHit, type AddressPage } from "../lib/address";
import { searchAddressAction } from "../server/actions";

const input = "w-full rounded-md border-2 border-line bg-sunk px-3 py-2.5 text-[14px] text-ink focus:border-ink focus:outline-none";

/**
 * 도로명주소 검색 창(business.juso.go.kr). 고른 주소에 상세주소(동·호수)를 붙여 onPick 으로 넘긴다.
 * 승인키가 없거나 검색 서버가 응답하지 않으면 원인을 보여 주고, 주소 칸에 직접 입력할 수 있다.
 * 창은 body 로 포털되지만 React 이벤트는 부모 컴포넌트로 전파되므로, 안쪽 form 의 submit 을 멈춰
 * 바깥 form(거래처 입력 등)이 함께 제출되지 않게 한다.
 */
const own = (e: FormEvent, run: () => void) => { e.preventDefault(); e.stopPropagation(); run(); };
/**
 * onSave 를 주면(거래처 관리) 상세주소 단계 버튼이 [저장][취소][돌아가기]가 된다.
 * 저장은 고른 주소로 바로 저장하고, 검색 단계의 "현재 주소 그대로 저장"은 주소를 바꾸지 않고 저장한다(onSave(null)).
 */
export function AddressSearch({ onPick, onSave, current = "", label = "주소 검색" }: { onPick: (address: string) => void; onSave?: (address: string | null) => void; current?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [result, setResult] = useState<(AddressPage & { q: string }) | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<AddressHit | null>(null);
  const [detail, setDetail] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const detailBox = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) box.current?.focus(); }, [open]);
  useEffect(() => { if (picked) detailBox.current?.focus(); }, [picked]);

  async function search(page = 1, keyword = q) {
    setError("");
    setBusy(true);
    const r = await searchAddressAction({ q: keyword, page }).catch(() => null);
    setBusy(false);
    if (!r) return setError("주소 검색 서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.");
    if (!r.ok) return setError(r.message);
    setResult({ ...r.data, q: keyword, hits: page > 1 && result ? [...result.hits, ...r.data.hits] : r.data.hits });
  }
  function close() { setOpen(false); setPicked(null); setDetail(""); setError(""); }
  function done() {
    if (!picked) return;
    const address = fullAddress(picked, detail);
    onPick(address);
    onSave?.(address);
    close();
  }
  function keep() { onSave?.(null); close(); }

  return (
    <>
      <Button size="sm" className="shrink-0" onClick={() => setOpen(true)}>{label}</Button>
      {open && createPortal(
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div role="dialog" aria-modal="true" aria-label="주소 검색" className="flex max-h-[85vh] w-full max-w-[520px] flex-col rounded-[12px] bg-surface p-5 shadow-xl"
            onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[20px] font-bold">{picked ? "상세주소를 입력해주세요" : "주소를 검색해주세요"}</h2>
              <Button size="sm" aria-label="닫기" onClick={close}>×</Button>
            </div>
            {!picked ? (
              <>
                <form className="flex gap-2" onSubmit={(e) => own(e, () => void search(1))}>
                  <input ref={box} aria-label="주소 검색어" className={input} value={q} placeholder="도로명, 지번, 건물명 검색" onChange={(e) => setQ(e.target.value)} />
                  <Button type="submit" variant="primary" className="shrink-0 px-4" disabled={busy}>{busy ? "검색 중…" : "검색"}</Button>
                </form>
                {error && <p role="alert" className="mt-3 text-[13px] text-danger">{error}</p>}
                {!result && !error && (
                  <div className="mt-5 text-[13px]">
                    <p className="mb-2 font-bold text-ok">이렇게 검색해보세요!</p>
                    <p>· 도로명 + 건물번호</p><p className="mb-2 pl-3 text-muted">예) 정자일로 95, 불정로 6</p>
                    <p>· 동/읍/면/리 + 번지</p><p className="mb-2 pl-3 text-muted">예) 정자동 178-4, 동면 만천리 1000</p>
                    <p>· 건물명, 아파트명</p><p className="pl-3 text-muted">예) 문정역 SK V1, 반포자이</p>
                  </div>
                )}
                {result && (
                  <div className="mt-3 min-h-0 overflow-auto" data-testid="address-results">
                    <p role="status" className="mb-1 text-xs text-muted">‘{result.q}’ 검색 결과 {result.total.toLocaleString("ko-KR")}건{result.total > result.hits.length && ` 중 ${result.hits.length}건 표시`}</p>
                    {result.hits.length === 0 && <p className="py-4 text-[13px] text-muted">검색 결과가 없습니다. 도로명과 건물번호를 함께 입력해 보세요.</p>}
                    {result.hits.map((h, i) => (
                      <button key={`${h.road}-${i}`} type="button" className="block w-full border-b border-line px-1 py-2 text-left text-[13px] hover:bg-sunk" onClick={() => setPicked(h)}>
                        <span className="mr-2 font-bold text-ar num">{h.zip}</span>{h.road}{h.building && !h.road.includes(h.building) && <span className="text-muted"> ({h.building})</span>}
                        <span className="block text-xs text-muted">[지번] {h.jibun}</span>
                      </button>
                    ))}
                    {result.total > result.hits.length && <Button size="sm" className="mt-2 w-full" disabled={busy} onClick={() => void search(Math.floor(result.hits.length / 10) + 1, result.q)}>더 보기</Button>}
                  </div>
                )}
                {onSave && (
                  <div className="mt-4 border-t border-line pt-3">
                    <p className="text-[12.5px] text-muted">현재 주소: <span className="text-ink">{current.trim() || "없음"}</span></p>
                    <Button size="sm" className="mt-2" disabled={!current.trim()} onClick={keep}>현재 주소 그대로 저장</Button>
                  </div>
                )}
              </>
            ) : (
              <form onSubmit={(e) => own(e, done)}>
                <p className="rounded-md bg-sunk px-3 py-2 text-[13px]"><span className="mr-2 font-bold text-ar num">{picked.zip}</span>{picked.road}</p>
                <input ref={detailBox} aria-label="상세주소" className={`${input} mt-3`} value={detail} placeholder="상세주소 (동·층·호수, 없으면 비워 두세요)" onChange={(e) => setDetail(e.target.value)} />
                <p className="mt-2 text-[12.5px] text-muted">입력될 주소: <span className="text-ink" data-testid="address-preview">{fullAddress(picked, detail)}</span></p>
                {onSave ? (
                  <div className="mt-3 flex gap-2">
                    <Button type="submit" variant="primary">저장</Button>
                    <Button onClick={close}>취소</Button>
                    <Button onClick={() => setPicked(null)}>돌아가기</Button>
                  </div>
                ) : (
                  <div className="mt-3 flex gap-2">
                    <Button type="submit" variant="primary">주소 입력</Button>
                    <Button onClick={() => setPicked(null)}>다시 검색</Button>
                  </div>
                )}
              </form>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
