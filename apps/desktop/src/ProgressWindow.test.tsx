// @vitest-environment jsdom
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { api, type Job, type TransferSnapshot } from "./api";
import App from "./App";
import { ChromeSetup } from "./ChromeSetup";
import { ProgressWindow } from "./ProgressWindow";

const native = vi.hoisted(() => ({
  close: vi.fn(async () => {}),
  setTitle: vi.fn(async () => {}),
  listeners: new Map<
    string,
    (e: { payload: TransferSnapshot | [string, boolean] }) => void
  >(),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => native }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name, fn) => {
    native.listeners.set(name, fn);
    return () => native.listeners.delete(name);
  }),
}));
const job: Job = {
  paired: false,
  track_sizes: [0, 0],
  stream_done: 0,
  stream_total: 0,
  id: "test",
  name: "Archive.zip",
  host: "localhost",
  folder: "Downloads",
  state: "downloading",
  error: "",
  hash: "",
  size: "1024",
  bytes: "512",
  speed: 128,
  kib: 0,
  seq: 3,
  attempt: 1,
  created: 1,
  stale: false,
  etag: "abc",
  retry_at: 0,
  youtube_refreshes: 0,
  youtube_status: 0,
  resumed_bytes: "",
  ranges: [["0", "256"]],
  category: "Archives",
  queue: "Default",
  position: 0,
  priority: 0,
  held: false,
};
function push(change: Partial<Job>) {
  act(() =>
    native.listeners.get("transfer-progress")!({
      payload: { job: { ...job, ...change }, connections: [] },
    }),
  );
}
beforeEach(() => {
  vi.spyOn(api, "prefs").mockResolvedValue({
    theme: "system",
    folder: job.folder,
    folders: {},
    limits: {
      maximum_speed: false,
      workers: 4,
      requests: 12,
      per_host: 4,
      active: 3,
      kib: 0,
    },
    queues: [],
    tray: false,
    background: true,
    browser: false,
    notify: false,
  });
  vi.spyOn(api, "snapshot").mockResolvedValue({
    job,
    connections: [
      { slot: 1, start: "256", cursor: "512", end: "768", speed: 128 },
    ],
  });
});
afterEach(() => {
  cleanup();
  native.listeners.clear();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
it("opens progress only on double-click, keeping Enter for Details", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  vi.spyOn(api, "folder").mockResolvedValue(job.folder);
  vi.spyOn(api, "list").mockResolvedValue([job]);
  const open = vi.spyOn(api, "progress").mockResolvedValue();
  render(<App />);
  const row = await screen.findByText(job.name);
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(row);
  fireEvent.keyDown(row, { key: "Enter" });
  expect(screen.getByRole("dialog", { name: job.name })).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Close"));
  expect(open).not.toHaveBeenCalled();
  fireEvent.doubleClick(row);
  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith(job.id);
});
it("displays the selected request range and ignores old and unrelated events", async () => {
  render(<ProgressWindow id={job.id} />);
  const bar = await screen.findByLabelText("Connection 1 current range");
  expect(bar.getAttribute("value")).toBe("50");
  push({ seq: 2, bytes: "0" });
  push({ seq: 5, attempt: 0, bytes: "0" });
  push({ seq: 5, id: "other", bytes: "0" });
  expect(screen.getByText("50%")).toBeTruthy();
  push({ seq: 4, bytes: "768" });
  expect(screen.getByText("75%")).toBeTruthy();
  expect(native.setTitle).toHaveBeenCalledWith("75% — Archive.zip");
});
it("changes the per-file cap and hides without pausing or canceling", async () => {
  const apply = vi.spyOn(api, "fileLimit").mockResolvedValue();
  const pause = vi.spyOn(api, "pause").mockResolvedValue(job);
  const cancel = vi.spyOn(api, "cancel").mockResolvedValue(job);
  render(<ProgressWindow id={job.id} />);
  fireEvent.click(await screen.findByText("Speed limiter"));
  fireEvent.change(screen.getByRole("spinbutton"), {
    target: { value: "768" },
  });
  fireEvent.click(screen.getByText("Apply"));
  await screen.findByText("File limit applied.");
  expect(apply).toHaveBeenCalledWith(768);
  fireEvent.click(screen.getByText("Remove limit"));
  await screen.findByText("File limit removed.");
  expect(apply).toHaveBeenLastCalledWith(0);
  fireEvent.click(screen.getByText("Hide"));
  expect(native.close).toHaveBeenCalledTimes(1);
  expect(pause).not.toHaveBeenCalled();
  expect(cancel).not.toHaveBeenCalled();
});
it("resumes the saved track pair without a replacement link or restart", async () => {
  const resume = vi.spyOn(api, "resume").mockResolvedValue(job);
  vi.mocked(api.snapshot).mockResolvedValue({
    job: {
      ...job,
      name: "Movie.webm",
      state: "paused",
      paired: true,
      track_sizes: [900, 124],
      etag: "",
    },
    connections: [],
  });
  render(<ProgressWindow id={job.id} />);
  await screen.findByText("50%");
  expect(screen.queryByLabelText("Refresh URL")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Resume" }));
  await waitFor(() => expect(resume).toHaveBeenCalledWith(job.id, null, false));
});
it("shows link recovery without resetting saved progress", async () => {
  render(<ProgressWindow id={job.id} />);
  await screen.findByText("50%");
  push({ seq: 4, state: "retry_wait", retry_at: 0, youtube_status: 403 });
  expect(screen.getByText("Refreshing YouTube link")).toBeDefined();
  expect(screen.getByText("50%")).toBeDefined();
  push({
    seq: 5,
    attempt: 2,
    youtube_status: 403,
    youtube_refreshes: 1,
    resumed_bytes: "512",
  });
  expect(screen.getByText(/Kept 512 B/)).toBeDefined();
  push({
    seq: 6,
    attempt: 2,
    youtube_status: 403,
    youtube_refreshes: 1,
    resumed_bytes: "512",
    bytes: "768",
  });
  expect(screen.getByText(/Resumed from 512 B/)).toBeDefined();
  push({
    seq: 7,
    attempt: 2,
    youtube_status: 403,
    youtube_refreshes: 1,
    resumed_bytes: "512",
    state: "needs_action",
    error: "HTTP 403",
  });
  expect(screen.queryByText(/Resumed from/)).toBeNull();
});
it("closes once when the transfer completes", async () => {
  render(<ProgressWindow id={job.id} />);
  await screen.findByText("50%");
  push({ seq: 4, state: "completed", bytes: "1024" });
  push({ seq: 5, state: "completed", bytes: "1024" });
  await waitFor(() => expect(native.close).toHaveBeenCalledTimes(1));
});
it("can stay open and reveal a completed file on request", async () => {
  const reveal = vi.spyOn(api, "reveal").mockResolvedValue();
  render(<ProgressWindow id={job.id} />);
  fireEvent.click(await screen.findByLabelText("Close when complete"));
  fireEvent.click(screen.getByRole("tab", { name: "On completion" }));
  fireEvent.click(screen.getByLabelText("Show the file in its folder"));
  push({ seq: 4, state: "completed", bytes: "1024" });
  await waitFor(() => expect(reveal).toHaveBeenCalledWith(job.id));
  expect(native.close).not.toHaveBeenCalled();
});
it("keeps a previously completed download open for inspection", async () => {
  vi.mocked(api.snapshot).mockResolvedValue({
    job: { ...job, state: "completed", bytes: "1024" },
    connections: [],
  });
  render(<ProgressWindow id={job.id} />);
  await screen.findByText("Reveal");
  expect(native.close).not.toHaveBeenCalled();
});
it("shows Maximum speed in an open progress window and restores its manual controls", async () => {
  render(<ProgressWindow id={job.id} />);
  fireEvent.click(await screen.findByText("Speed limiter"));
  await screen.findByRole("spinbutton");
  act(() =>
    native.listeners.get("transfer-settings")!({ payload: ["system", true] }),
  );
  expect(screen.getByText("Maximum speed")).toBeTruthy();
  expect(screen.queryByRole("spinbutton")).toBeNull();
  act(() =>
    native.listeners.get("transfer-settings")!({ payload: ["system", false] }),
  );
  expect(screen.getByRole("spinbutton")).toBeTruthy();
});
it("enables maximum speed from the status bar without erasing saved limits", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  vi.spyOn(api, "folder").mockResolvedValue(job.folder);
  vi.spyOn(api, "list").mockResolvedValue([]);
  const settings = await api.prefs();
  settings.limits.kib = 256;
  settings.limits.workers = 1;
  const save = vi.spyOn(api, "configure").mockResolvedValue();
  render(<App />);
  fireEvent.click(await screen.findByText("Custom limits"));
  const choice = screen.getByLabelText("Maximum speed");
  expect((screen.getByLabelText(/Global KiB/) as HTMLInputElement).value).toBe(
    "256",
  );
  fireEvent.click(choice);
  expect(screen.queryByLabelText(/Global KiB/)).toBeNull();
  expect(screen.queryByLabelText("Workers per file")).toBeNull();
  expect(screen.getByLabelText("Requests per host")).toBeTruthy();
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      limits: { ...settings.limits, maximum_speed: true },
    }),
  );
  expect(screen.getByText("Maximum speed")).toBeTruthy();
});
it("resumes a refreshed link without discarding the saved ranges", async () => {
  const resume = vi.spyOn(api, "resume").mockResolvedValue(job);
  render(<ProgressWindow id={job.id} />);
  await screen.findByText("50%");
  push({ seq: 4, state: "needs_action", error: "HTTP 403", stale: true });
  const url = "https://example.org/file.zip?token=new";
  fireEvent.change(screen.getByLabelText("Refresh URL"), {
    target: { value: url },
  });
  fireEvent.click(screen.getByText("Resume"));
  await waitFor(() => expect(resume).toHaveBeenCalledWith(job.id, url, false));
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Refresh URL") as HTMLInputElement).value,
    ).toBe(""),
  );
  expect(screen.getByText(/1 saved range/)).toBeTruthy();
});
it("renders every active request at the 16-connection limit", async () => {
  vi.mocked(api.snapshot).mockResolvedValue({
    job,
    connections: Array.from({ length: 16 }, (_, i) => ({
      slot: i + 1,
      start: String(i * 64),
      end: String((i + 1) * 64),
      cursor: String(i * 64 + 32),
      speed: 8,
    })),
  });
  render(<ProgressWindow id={job.id} />);
  await screen.findByLabelText("Connection 16 current range");
  expect(screen.getAllByLabelText(/Connection \d+ current range/)).toHaveLength(
    16,
  );
});
it("connects the Chrome bridge only on demand and offers the unpacked folder", async () => {
  const setup = vi
    .spyOn(api, "chromeSetup")
    .mockResolvedValue("C:/rd/chrome-extension");
  const connected = vi.fn();
  const open = vi.spyOn(api, "chromeExtensions").mockResolvedValue();
  const copy = vi.spyOn(api, "copyChromeFolder").mockResolvedValue();
  render(<ChromeSetup connected={connected} />);
  expect(setup).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Add to Chrome"));
  await screen.findByDisplayValue("C:/rd/chrome-extension");
  expect(setup).toHaveBeenCalledWith(true);
  expect(connected).toHaveBeenCalledOnce();
  expect(screen.getByLabelText("Open extension folder")).toBeTruthy();
  await waitFor(() => expect(open).toHaveBeenCalledOnce());
  expect(copy).toHaveBeenCalledOnce();
  expect(screen.getByRole("img").getAttribute("src")).toBe(
    "/guide/developer.png",
  );
  fireEvent.click(screen.getByText("Next"));
  expect(screen.getByRole("img").getAttribute("src")).toBe("/guide/load.png");
  fireEvent.click(screen.getByText("Next"));
  expect(screen.getByRole("img").getAttribute("src")).toBe("/guide/card.png");
});
