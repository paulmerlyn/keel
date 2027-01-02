const BUCKET_LABELS: Record<string, string> = {
  fits_preference: "Fits preference",
  quality_expensive: "Quality but expensive",
  diversifiers: "Diversifiers",
  speculative_tail: "Speculative tail",
  cash: "Cash",
  unclassified: "Unclassified",
};

const BUCKET_CLASSES: Record<string, string> = {
  fits_preference: "bucket-fits-preference",
  quality_expensive: "bucket-quality-expensive",
  diversifiers: "bucket-diversifiers",
  speculative_tail: "bucket-speculative-tail",
  cash: "bucket-cash",
  unclassified: "bucket-unclassified",
};

export function bucketLabel(bucket: string): string {
  return BUCKET_LABELS[bucket] ?? bucket.replace(/_/g, " ");
}

export function bucketClass(bucket: string): string {
  return BUCKET_CLASSES[bucket] ?? "bucket-unclassified";
}

export function BucketBadge({ bucket }: { bucket: string }) {
  return (
    <span className={`bucket-badge ${bucketClass(bucket)}`}>
      {bucketLabel(bucket)}
    </span>
  );
}
