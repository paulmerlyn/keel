export type DataSource = "real" | "demo";

export function DemoBanner({ dataSource }: { dataSource: DataSource }) {
  if (dataSource !== "demo") {
    return null;
  }

  return (
    <div
      aria-label="Demo data notice"
      className="border-b border-amber-300 bg-amber-100 px-5 py-3 text-center text-sm font-semibold tracking-wide text-amber-950"
      role="status"
    >
      Demo data
    </div>
  );
}
