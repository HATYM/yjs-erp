"use client";
import { useId, useRef, useState, type ReactNode } from "react";

/**
 * 입력하면 등록된 값을 아래에 보여 주고, 고르면 onPick 으로 여러 칸을 채운다.
 * 마우스 클릭 또는 ↑↓ 와 Enter 로 고른다. Esc 로 닫는다. 목록에 없으면 입력한 값 그대로 쓴다.
 */
export function Suggest<T>({ id, ariaLabel, className, value, invalid, onChange, find, onPick, render, listLabel, openOnFocus }: {
  id?: string; ariaLabel?: string; className: string; value: string; invalid?: boolean;
  onChange: (v: string) => void; find: (q: string) => Promise<T[]> | T[]; onPick: (item: T) => void;
  render: (item: T) => ReactNode; listLabel: string; openOnFocus?: boolean;
}) {
  const [list, setList] = useState<T[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const seq = useRef(0);
  const listId = useId();

  function load(q: string, wait: number) {
    const my = ++seq.current;
    setActive(-1);
    setList([]); // 지난 검색 결과로 고르지 않게 바로 비운다
    if (!q.trim() && !openOnFocus) return;
    setTimeout(async () => {
      if (my !== seq.current) return;
      const r = await Promise.resolve(find(q.trim())).catch(() => [] as T[]);
      if (my === seq.current) setList(r);
    }, wait);
  }
  function pick(item: T) {
    seq.current++;
    onPick(item);
    setList([]);
    setOpen(false);
  }

  return (
    <div className="relative">
      <input id={id} aria-label={ariaLabel} className={className} value={value} autoComplete="off" aria-invalid={invalid}
        role="combobox" aria-controls={listId} aria-expanded={open && list.length > 0} aria-autocomplete="list"
        onChange={(e) => { onChange(e.target.value); setOpen(true); load(e.target.value, 180); }}
        onFocus={() => { setOpen(true); if (openOnFocus) load(value, 0); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Escape") return setOpen(false);
          if (!open || !list.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => (e.key === "ArrowDown" ? (a + 1) % list.length : (a <= 0 ? list.length : a) - 1));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(list[active]!);
          }
        }} />
      {open && list.length > 0 && (
        <div id={listId} role="listbox" aria-label={listLabel} className="absolute top-full right-0 left-0 z-20 max-h-64 min-w-[260px] overflow-auto rounded-sm border border-line bg-surface shadow-lg">
          {list.map((item, i) => (
            <button key={i} type="button" role="option" aria-selected={i === active}
              className="block w-full px-2.5 py-1.5 text-left text-[12.5px] [overflow-wrap:anywhere] hover:bg-sunk aria-selected:bg-sunk"
              onMouseDown={(e) => e.preventDefault()} onClick={() => pick(item)}>
              {render(item)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
