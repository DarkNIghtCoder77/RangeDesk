// @vitest-environment jsdom
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { api, preview, type Job, type Prefs } from "./api";
import { Add } from "./Add";
const urls =
  "https://docs.example/page https://docs.example/other\nhttps://docs.example/page#skip";
const files = [
  { url: "https://cdn.example/guide.pdf" },
  { url: "https://cdn.example/file?ticket=masked", label: "pack.zip" },
];
const prefs = {
  queues: [{ name: "Default" }],
  folder: "home",
  folders: { Documents: "docs", Videos: "videos" },
  limits: { maximum_speed: true },
} as unknown as Prefs;
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function setup(batch = true) {
  const close = vi.fn(),
    add = vi.spyOn(api, "add").mockResolvedValue({ id: "ok" } as Job);
  const scan = vi.spyOn(api, "discover").mockResolvedValue({ files });
  render(
    <Add
      batch={batch}
      initial={batch ? urls : ""}
      prefs={prefs}
      rows={[]}
      close={close}
      added={() => {}}
    />,
  );
  return { close, add, scan };
}
it("accepts a multi-link paste into Add URL, scans once per page and deduplicates the files", async () => {
  const { scan, add, close } = setup(false);
  fireEvent.paste(screen.getByPlaceholderText("https://"), {
    clipboardData: { getData: () => urls },
  });
  expect(scan).not.toHaveBeenCalled();
  expect(screen.getByText("2 ready · 1 skipped")).toBeTruthy();
  fireEvent.click(screen.getByText("Find & download"));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(scan).toHaveBeenCalledTimes(2);
  expect(add).toHaveBeenCalledTimes(2);
  expect(add.mock.calls[0][0]).toMatchObject({
    folder: "docs",
    category: "Documents",
    url: files[0].url,
  });
  expect(add.mock.calls[1][0]).toMatchObject({
    category: "Archives",
    url: files[1].url,
  });
});
it("reviews without starting, hides signed URLs and queues only selected files", async () => {
  const { add, scan } = setup();
  fireEvent.click(screen.getByText("Review files"));
  await screen.findByText("2 of 2 files selected");
  expect(add).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toContain("ticket=masked");
  fireEvent.click(screen.getByText("guide.pdf"));
  fireEvent.click(screen.getByText("Download later"));
  await waitFor(() => expect(add).toHaveBeenCalledOnce());
  expect(add.mock.calls[0][0]).toMatchObject({
    url: files[1].url,
    later: true,
  });
  expect(scan).toHaveBeenCalledTimes(2);
});
it("continues past an unavailable page and passes both tracks to the engine", async () => {
  const { add, scan } = setup();
  scan
    .mockResolvedValueOnce({ files: [], error: "Unavailable" })
    .mockResolvedValueOnce({
      files: [
        {
          name: "YouTube - Nature - 2160p.webm",
          url: "https://cdn.googlevideo.com/videoplayback?v",
          audioUrl: "https://cdn.googlevideo.com/videoplayback?a",
        },
      ],
    });
  fireEvent.click(screen.getByText("Find & download"));
  await screen.findByText(/Unavailable/);
  expect(add).toHaveBeenCalledOnce();
  expect(add.mock.calls[0][0]).toMatchObject({
    folder: "videos",
    audio_url: "https://cdn.googlevideo.com/videoplayback?a",
  });
});
it("skips blocked links and normalizes comma-separated URLs", () => {
  const input = preview(
    "https://a.example/a,https://b.example/b\nfile:///test\nhttps://user:pass@bad.example",
  );
  expect(input.map((v) => v.status)).toEqual([
    "Ready",
    "Ready",
    "Rejected",
    "Rejected",
  ]);
});

it("resolves a single video page with its audio instead of saving HTML", async () => {
  const { scan, add, close } = setup(false);
  const post = "https://www.youtube.com/watch?v=cnc0Wi1uHw0";
  scan.mockResolvedValue({
    files: [
      {
        post,
        name: "Sunrise - 2160p.webm",
        url: "https://cdn.googlevideo.com/videoplayback?video",
        audioUrl: "https://cdn.googlevideo.com/videoplayback?audio",
      },
    ],
  });
  fireEvent.change(screen.getByPlaceholderText("https://"), {
    target: { value: post },
  });
  fireEvent.click(screen.getByText("Start now"));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(scan).toHaveBeenCalledWith(post);
  expect(add.mock.calls[0][0]).toMatchObject({
    name: "Sunrise - 2160p.webm",
    youtube_id: "cnc0Wi1uHw0",
    audio_url: "https://cdn.googlevideo.com/videoplayback?audio",
    category: "Videos",
  });
});
it("does not save a failed social page lookup as video", async () => {
  const { scan, add } = setup(false);
  scan.mockResolvedValue({ files: [], error: "Unavailable" });
  fireEvent.change(screen.getByPlaceholderText("https://"), {
    target: { value: "https://www.instagram.com/reel/DXh9gcRkyNV/" },
  });
  fireEvent.click(screen.getByText("Start now"));
  await screen.findByText(/Unavailable/);
  expect(add).not.toHaveBeenCalled();
});

it.each([
  ["https://www.youtube.com/watch?v=cnc0Wi1uHw0", "YouTube", true],
  ["https://www.facebook.com/watch/?v=1513394395342576", "Facebook", false],
  ["https://www.instagram.com/reel/DXh9gcRkyNV/", "Instagram", false],
] as const)(
  "saves only audio for %s from a separate track or combined file",
  async (post, site, paired) => {
    const { scan, add, close } = setup(false);
    const audio = "https://cdn.googlevideo.com/videoplayback?sound";
    const url = paired
      ? "https://cdn.googlevideo.com/videoplayback?image"
      : "https://cdn.fbcdn.net/example.mp4";
    scan.mockResolvedValue({
      files: [
        {
          post,
          url,
          name: site + " - Test - 1080p.mp4",
          audioUrl: paired ? audio : undefined,
        },
      ],
    });
    fireEvent.change(screen.getByPlaceholderText("https://"), {
      target: { value: post },
    });
    fireEvent.click(screen.getByText("Audio only · MP3"));
    fireEvent.click(screen.getByText("Start now"));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(add.mock.calls[0][0]).toMatchObject({
      audio_only: true,
      name: site + " - Test.mp3",
      url: paired ? audio : url,
      category: "Audio",
    });
    expect(add.mock.calls[0][0].audio_url).toBeUndefined();
  },
);
it("waits for completed input before requesting metadata and respects manual file names", async () => {
  const inspect = vi
    .spyOn(api, "inspect")
    .mockResolvedValue(["1048576", "server.pdf"]);
  const { add } = setup(false);
  const field = screen.getByPlaceholderText("https://");
  fireEvent.change(field, {
    target: { value: "https://www.example.org/file?x=hidden" },
  });
  await new Promise((r) => setTimeout(r, 330));
  expect(inspect).not.toHaveBeenCalled();
  fireEvent.blur(field);
  await screen.findByText("1.00 MiB");
  expect(screen.getByText("server.pdf")).toBeTruthy();
  expect(add).not.toHaveBeenCalled();
  fireEvent.change(screen.getByPlaceholderText("server.pdf"), {
    target: { value: "book.pdf" },
  });
  fireEvent.click(screen.getByText("Download later"));
  await waitFor(() => expect(add).toHaveBeenCalledOnce());
  expect(add.mock.calls[0][0]).toMatchObject({
    name: "book.pdf",
    later: true,
    category: "Documents",
    folder: "docs",
  });
});

it("uses Start now on Enter in the URL field even when no file size is available", async () => {
  const { add } = setup(false);
  const input = screen.getByPlaceholderText("https://");
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, {
    target: { value: "https://example.org/installer.exe" },
  });
  expect(screen.getByText("Size unknown")).toBeTruthy();
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(add).toHaveBeenCalledOnce());
  expect(add.mock.calls[0][0]).toMatchObject({
    category: "Applications",
    later: false,
  });
});
