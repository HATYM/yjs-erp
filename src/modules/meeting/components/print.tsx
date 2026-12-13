"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";

const subscribe = () => () => {};

/** 인쇄할 때만 보이는 사본. 화면의 메뉴·버튼은 인쇄되지 않는다(A4 세로) */
export function PrintCopy({ children, autoPrint }: { children: React.ReactNode; autoPrint?: boolean }) {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const printed = useRef(false);
  useEffect(() => {
    if (!autoPrint || printed.current) return;
    printed.current = true;
    const t = setTimeout(() => window.print(), 300);
    return () => clearTimeout(t);
  }, [autoPrint]);
  return (
    <>
      <style>{"@media print{@page{size:A4 portrait;margin:14mm 12mm}body>*:not([data-print-root]){display:none!important}}"}</style>
      {mounted && createPortal(<div data-print-root className="hidden print:block">{children}</div>, document.body)}
    </>
  );
}

export function PrintButton() {
  return <Button variant="primary" onClick={() => window.print()}>인쇄 · PDF 저장</Button>;
}
