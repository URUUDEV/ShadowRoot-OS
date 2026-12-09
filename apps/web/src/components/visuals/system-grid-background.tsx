export function SystemGridBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#080B10]"
    >
      <div
        className="absolute inset-0 opacity-[0.22]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #26313D 1px, transparent 1px), linear-gradient(to bottom, #26313D 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 50% 0%, rgba(56, 189, 248, 0.08) 0%, rgba(0, 217, 160, 0.04) 28%, rgba(8, 11, 16, 0.94) 72%)",
        }}
      />
    </div>
  );
}
