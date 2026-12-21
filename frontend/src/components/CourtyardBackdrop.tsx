/**
 * Tactile warm-cream dot-grid stationery paper backdrop with ultra-subtle
 * pastel corner washes to echo the editorial seating planner look.
 */
export function CourtyardBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#FAF5EE]"
    >
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_75%_55%_at_12%_0%,rgba(249,192,158,0.18),transparent_55%),radial-gradient(ellipse_65%_50%_at_92%_100%,rgba(197,223,180,0.22),transparent_55%),radial-gradient(ellipse_55%_45%_at_80%_8%,rgba(206,181,223,0.16),transparent_60%)]" />
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: 'radial-gradient(rgba(120, 107, 94, 0.16) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      />
    </div>
  );
}
