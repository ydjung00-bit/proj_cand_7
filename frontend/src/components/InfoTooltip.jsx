import { useEffect, useRef, useState } from "react";
import { HelpCircle } from "lucide-react";

export default function InfoTooltip({
  content,
  label = "기술 정보 보기",
  tone = "dark",
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  const btnColor =
    tone === "light"
      ? "text-slate-400 hover:text-slate-600"
      : "text-slate-300/80 hover:text-white";

  return (
    <span
      ref={wrapRef}
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={`inline-flex h-4 w-4 items-center justify-center rounded-full transition focus:outline-none ${btnColor}`}
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute left-0 top-full z-50 mt-1.5 w-60 rounded-xl border border-slate-700 bg-slate-900/95 px-3 py-2 text-[11px] font-medium leading-relaxed text-slate-100 shadow-xl backdrop-blur"
        >
          {content}
        </span>
      )}
    </span>
  );
}
