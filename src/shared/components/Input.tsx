import type { InputHTMLAttributes } from "react";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

function Input({
  label,
  error = "",
  className = "",
  ...restProps
}: InputProps) {
  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label className="text-xs font-medium text-slate-700">{label}</label>
      )}
      <input
        className={`w-full border rounded-lg px-3.5 py-2.5 text-sm bg-white text-slate-900 placeholder-slate-400 transition focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400 ${
          error
            ? "border-red-400 bg-red-50/30 focus:ring-red-200 focus:border-red-500"
            : "border-slate-200 hover:border-slate-300"
        } ${className}`.trim()}
        {...restProps}
      />
      {error && <p className="text-xs text-red-500 font-medium">{error}</p>}
    </div>
  );
}

export default Input;
