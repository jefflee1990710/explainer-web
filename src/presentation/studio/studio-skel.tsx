import "./studio-skel.css";

// Decorative placeholder block. Hidden from assistive tech.
export function StudioSkel({
  className = "",
  dark = false,
}: {
  className?: string;
  dark?: boolean;
}) {
  return (
    <div
      aria-hidden
      className={`${dark ? "studio-skel-dark" : "studio-skel"} ${className}`.trim()}
    />
  );
}
