type Props = { label: React.ReactNode; hint?: string; htmlFor?: string; children: React.ReactNode };

export function Field({ label, hint, htmlFor, children }: Props) {
  return (
    <div className="space-y-2">
      <label htmlFor={htmlFor} className="flex items-center justify-between gap-3 text-xs font-medium text-muted">{label}</label>
      {children}
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}
