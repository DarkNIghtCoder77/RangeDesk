import type { Job } from "./api";
export function Segments({ job }: { job: Job }) {
  const n = Number(job.size);
  if (!job.etag || !n) return null;
  return (
    <>
      <p>Saved ranges · {job.ranges.length} segments</p>
      <div className="segments" role="img" aria-label="Durable file ranges">
        {job.ranges.map(([a, b]) => (
          <div
            key={a}
            title={a + " – " + (BigInt(b) - 1n).toString()}
            style={{
              left: (Number(a) / n) * 100 + "%",
              width: (Number(BigInt(b) - BigInt(a)) / n) * 100 + "%",
            }}
          />
        ))}
      </div>
    </>
  );
}
