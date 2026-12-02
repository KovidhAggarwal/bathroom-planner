/** The app's name in its logo colours: "Fit" blue, "कारी" coral. */
export function AppName({ className = "" }: { className?: string }) {
  return (
    <span className={`font-extrabold tracking-tight ${className}`} aria-label="Fitकारी">
      <span className="brand-fit">Fit</span>
      <span className="brand-kari">कारी</span>
    </span>
  );
}
