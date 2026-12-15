"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";

/** A password field with a button that shows what was typed. The rest of the props are the input's own. */
export default function PasswordInput({ className = "", ...props }: Omit<React.ComponentProps<"input">, "type">) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={shown ? "text" : "password"} className={`input pr-12 ${className}`} />
      <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown} className="btn btn-icon absolute inset-y-0 right-1 my-auto !min-h-8">
        {shown ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}
