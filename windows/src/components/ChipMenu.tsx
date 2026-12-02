import { ReactNode, useEffect, useRef, useState } from "react";

/** Capsule chip that opens a small dropdown of options (the SwiftUI Menu
 *  equivalent used for parameter chips). */
export default function ChipMenu({
  label,
  highlighted,
  icon,
  options,
  isSelected,
  onSelect,
  renderOption,
}: {
  label: string;
  highlighted?: boolean;
  icon?: ReactNode;
  options: string[];
  isSelected: (option: string) => boolean;
  onSelect: (option: string) => void;
  renderOption?: (option: string) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  return (
    <div className="chip-menu" ref={ref}>
      <button
        className={`chip${highlighted ? " on" : ""}`}
        onClick={() => setOpen((o) => !o)}
      >
        {icon}{label}
      </button>
      {open && (
        <div className="menu-pop">
          {options.map((option) => (
            <button
              key={option}
              className="menu-item"
              onClick={() => {
                onSelect(option);
                setOpen(false);
              }}
            >
              <span className="check">{isSelected(option) ? "✓" : ""}</span>
              {renderOption ? renderOption(option) : <span>{option}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Shape glyph showing the output orientation at a glance (AspectGlyph port). */
export function AspectGlyph({ ratio }: { ratio: string }) {
  const match = /^(\d+(?:\.\d+)?)[:x×](\d+(?:\.\d+)?)$/i.exec(ratio);
  const w = Number(match?.[1]), h = Number(match?.[2]);
  const scale = 18 / Math.max(w, h);
  const width = w && h ? w * scale : 16;
  const height = w && h ? h * scale : 16;
  return (
    <svg aria-hidden="true" className="aspect-glyph" viewBox="0 0 22 22" width="22" height="22">
      <rect x={(22 - width) / 2} y={(22 - height) / 2} width={width} height={height}
        rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6"
        strokeDasharray={w && h ? undefined : "2.5 2"} />
    </svg>
  );
}
