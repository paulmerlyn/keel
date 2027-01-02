export type DataSource = "real" | "demo";

export function DemoBanner({ dataSource }: { dataSource: DataSource }) {
  if (dataSource !== "demo") {
    return null;
  }

  return (
    <div
      aria-label="Demo data notice"
      className="banner-demo"
      role="status"
    >
      Demo data
    </div>
  );
}
