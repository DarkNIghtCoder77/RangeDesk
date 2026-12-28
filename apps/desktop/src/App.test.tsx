// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { api, type Job, type Prefs, merge, size } from "./api";
import { Add } from "./Add";
describe("transfer UI", () => {
  it("imports a mixed list once per valid link", async () => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    const stub = vi.spyOn(api, "add").mockResolvedValue({ id: "ok" } as Job);
    const close = vi.fn();
    render(
      <Add
        batch
        initial={
          "https://example.org/a.pdf\nhttps://example.org/a.pdf\nfile:///bad\nhttp://localhost/b.zip"
        }
        prefs={
          {
            queues: [{ name: "Default" }],
            folder: "dir",
            limits: { maximum_speed: true },
            folders: { Documents: "docs" },
          } as unknown as Prefs
        }
        rows={[]}
        close={close}
        added={() => {}}
      />,
    );
    expect(screen.getByText("2 ready · 2 skipped")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Find files on pages"));
    fireEvent.click(screen.getByText("Start 2"));
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(stub).toHaveBeenCalledTimes(2);
    expect(stub.mock.calls[0][0]).toMatchObject({
      folder: "docs",
      kib: 0,
      category: "Documents",
    });
    expect(stub.mock.calls[1][0]).toMatchObject({
      folder: "dir",
      category: "Archives",
    });
  });
  it("rejects stale updates and keeps byte strings exact", () => {
    const job = { id: "a", seq: 12, attempt: 2 } as Job;
    expect(merge([job], { ...job, attempt: 1, seq: 17 })[0]).toBe(job);
    expect(merge([job], { ...job, seq: 10 })[0]).toBe(job);
    expect(size("33554432")).toBe("32.00 MiB");
  });
});
it("masks temporary download parameters until the user chooses to show them", () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  const url = "https://media.example/clip.mp4?ticket=sample";
  render(
    <Add
      batch={false}
      initial={url}
      prefs={
        {
          queues: [{ name: "Default" }],
          folder: "dir",
          limits: { maximum_speed: true },
          folders: {},
        } as unknown as Prefs
      }
      rows={[]}
      close={() => {}}
      added={() => {}}
    />,
  );
  const input = screen.getByDisplayValue(url) as HTMLInputElement;
  expect(input.type).toBe("password");
  fireEvent.click(screen.getByText("Show URL"));
  expect(input.type).toBe("url");
  fireEvent.click(screen.getByText("Hide URL"));
  expect(input.type).toBe("password");
});
