import type { ButtonHTMLAttributes, ReactNode } from "react";

type ButtonVariant = "default" | "secondary" | "outline" | "ghost" | "danger";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  variant?: ButtonVariant;
}

function Button({
  children,
  type = "button",
  variant = "default",
  className = "",
  disabled,
  ...restProps
}: ButtonProps) {
  const variantStyle: Record<ButtonVariant, string> = {
    default:
      "bg-slate-900 hover:bg-slate-800 active:bg-slate-950 text-white shadow-sm",
    secondary:
      "bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white shadow-sm",
    outline:
      "border border-slate-200 text-slate-700 bg-white hover:bg-slate-50 hover:border-slate-300",
    ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
    danger: "bg-red-600 hover:bg-red-700 text-white shadow-sm",
  };

  return (
    <button
      {...restProps}
      type={type}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 font-medium text-sm px-4 py-2.5 rounded-lg transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-slate-900/20 ${
        variantStyle[variant]
      } ${className}`.trim()}
    >
      {children}
    </button>
  );
}

export default Button;
