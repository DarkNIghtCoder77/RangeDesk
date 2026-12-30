import { ChromeSetup } from "./ChromeSetup";
import { useState } from "react";
import { api, types, type Prefs, type Queue } from "./api";
import { Dialog, Destination } from "./Dialog";
const fields = [
  ["active", "Active jobs", 12],
  ["workers", "Workers per file", 16],
  ["requests", "Total requests", 32],
  ["per_host", "Requests per host", 16],
  ["kib", "Global KiB/s (0 for unlimited)", 4294967295],
] as const;
function time(n: number) {
  return [Math.floor(n / 60), n % 60]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
}
function mins(v: string) {
  const [h, m] = v.split(":").map(Number);
  return h * 60 + m;
}
export function Settings({
  prefs,
  saved,
  initial,
  close,
}: {
  prefs: Prefs;
  saved: (p: Prefs) => void;
  initial: string;
  close: () => void;
}) {
  const [p, set] = useState(prefs),
    [tab, go] = useState(initial),
    [error, warn] = useState(""),
    [name, rename] = useState(""),
    [index, pick] = useState(0);
  const q = p.queues[index];
  function update(change: Partial<Queue>) {
    set({
      ...p,
      queues: p.queues.map((v, i) => (index === i ? { ...v, ...change } : v)),
    });
  }
  return (
    <Dialog title="Settings" close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api.configure(p);
            saved(p);
            close();
          } catch (e) {
            warn(String(e));
          }
        }}
      >
        <nav className="line">
          {["General", "Limits", "Scheduler", "Folders", "Chrome"].map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={k === tab}
              onClick={() => go(k)}
            >
              {k}
            </button>
          ))}
        </nav>
        {tab === "Chrome" && (
          <ChromeSetup
            connected={() => {
              set({ ...p, browser: true });
              saved({ ...prefs, browser: true });
            }}
          />
        )}
        {tab === "General" && (
          <>
            <Destination
              label="Default folder"
              value={p.folder}
              change={(folder) => set({ ...p, folder })}
            />
            <label>
              Theme
              <select
                value={p.theme}
                onChange={(e) => set({ ...p, theme: e.target.value })}
              >
                {["system", "light", "dark"].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            {(
              [
                [
                  "background",
                  "Continue active and queued downloads when I close the window",
                ],
                ["tray", "Keep RangeDesk in the system tray even when idle"],
                ["notify", "Notify when a file finishes"],
                ["browser", "Allow browser extension proposals"],
              ] as const
            ).map(([key, title]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={p[key]}
                  onChange={(e) => set({ ...p, [key]: e.target.checked })}
                />
                {title}
              </label>
            ))}
            <p>
              Exit checkpoints active downloads. Scheduled windows only run
              while the app is open or in the tray.
            </p>
          </>
        )}
        {tab === "Limits" && (
          <>
            <label>
              <input
                type="checkbox"
                checked={p.limits.maximum_speed}
                onChange={(e) =>
                  set({
                    ...p,
                    limits: { ...p.limits, maximum_speed: e.target.checked },
                  })
                }
              />
              Maximum speed
            </label>
            <p className="speed-hint">
              Use up to 16 connections per eligible file and ignore saved speed
              caps. Total and per-host request limits still apply.
            </p>
            <div className="grid">
              {fields
                .filter(
                  ([key]) =>
                    !p.limits.maximum_speed ||
                    (key !== "workers" && key !== "kib"),
                )
                .map(([key, label, max]) => (
                  <label key={key}>
                    {label}
                    <input
                      type="number"
                      min={key === "kib" ? 0 : 1}
                      max={max}
                      required
                      value={p.limits[key]}
                      onChange={(e) =>
                        set({
                          ...p,
                          limits: {
                            ...p.limits,
                            [key]: Number(e.target.value),
                          },
                        })
                      }
                    />
                  </label>
                ))}
            </div>
          </>
        )}
        {tab === "Folders" &&
          Object.keys(types).map((k) => (
            <Destination
              key={k}
              label={k}
              value={p.folders[k] || ""}
              change={(v) => set({ ...p, folders: { ...p.folders, [k]: v } })}
            />
          ))}
        {tab === "Scheduler" && (
          <>
            <label>
              Queue
              <select
                value={index}
                onChange={(e) => pick(Number(e.target.value))}
              >
                {p.queues.map((v, i) => (
                  <option value={i} key={v.name}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="line">
              <input
                placeholder="New queue name"
                aria-label="New queue name"
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
              <button
                className="outline"
                type="button"
                disabled={
                  !name.trim() || p.queues.some((q) => q.name === name.trim())
                }
                onClick={() => {
                  set({
                    ...p,
                    queues: [
                      ...p.queues,
                      {
                        ...prefs.queues[0],
                        name: name.trim(),
                        enabled: true,
                        days: 0,
                      },
                    ],
                  });
                  pick(p.queues.length);
                  rename("");
                }}
              >
                Add queue
              </button>
            </div>
            <label>
              <input
                type="checkbox"
                checked={q.enabled}
                onChange={(e) => update({ enabled: e.target.checked })}
              />
              Enable this queue
            </label>
            <div className="grid">
              <label>
                Active jobs
                <input
                  min={1}
                  max={12}
                  type="number"
                  value={q.capacity}
                  onChange={(e) => update({ capacity: Number(e.target.value) })}
                />
              </label>
              {p.limits.maximum_speed ? (
                <p className="speed-hint">
                  Maximum speed is on. Queue speed caps are inactive.
                </p>
              ) : (
                <label>
                  KiB/s (0 for unlimited)
                  <input
                    min={0}
                    max={4294967295}
                    type="number"
                    value={q.kib}
                    onChange={(e) => update({ kib: Number(e.target.value) })}
                  />
                </label>
              )}
            </div>
            <p>Start days · Local time. Leave every day off to run anytime.</p>
            <div className="days">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={!!(q.days & (1 << i))}
                  onClick={() => update({ days: q.days ^ (1 << i) })}
                >
                  {d}
                </button>
              ))}
            </div>
            {q.days !== 0 && (
              <div className="grid">
                <label>
                  Start
                  <input
                    required
                    type="time"
                    value={time(q.start)}
                    onChange={(e) => update({ start: mins(e.target.value) })}
                  />
                </label>
                <label>
                  Stop
                  <input
                    required
                    type="time"
                    value={time(q.stop)}
                    onChange={(e) => update({ stop: mins(e.target.value) })}
                  />
                </label>
              </div>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="bad">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary">Save</button>
        </div>
      </form>
    </Dialog>
  );
}
