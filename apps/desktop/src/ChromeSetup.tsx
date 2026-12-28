import { useState } from "react";
import { Copy, ExternalLink, FolderOpen, Puzzle } from "lucide-react";
import { api } from "./api";

const steps = [
  {
    label: "Developer mode",
    title: "Turn on Developer mode",
    text: (
      <>
        In Chrome, open <code>chrome://extensions</code>. Turn on the switch in
        the upper right.
      </>
    ),
    image: "developer",
  },
  {
    label: "Load folder",
    title: "Select Load unpacked",
    text: (
      <>
        Click <strong>Load unpacked</strong>. Paste the copied path in the
        folder dialog with <kbd>Ctrl+V</kbd>, then click{" "}
        <strong>Select Folder</strong>. Choose the folder containing
        manifest.json.
      </>
    ),
    image: "load",
  },
  {
    label: "Check extension",
    title: "Check that RangeDesk is enabled",
    text: (
      <>
        Look for this card with its blue switch. From Chrome’s puzzle menu, pin
        RangeDesk. Download buttons appear automatically on allowed sites.
        Reload open video tabs. You can switch buttons off in the extension.
      </>
    ),
    image: "card",
  },
];
export function ChromeSetup({ connected }: { connected: () => void }) {
  const [path, show] = useState(""),
    [index, select] = useState(0),
    [message, report] = useState(""),
    [pending, busy] = useState(false);
  const step = steps[index];
  async function copy() {
    try {
      await api.copyChromeFolder();
      return true;
    } catch {
      return false;
    }
  }
  const update = async (enabled: boolean) => {
    busy(true);
    report("");
    try {
      const dir = await api.chromeSetup(enabled);
      show(dir);
      if (enabled) {
        connected();
        select(0);
        const copied = await copy();
        const note = copied
          ? "Folder path copied."
          : "Select the folder path and press Ctrl+C.";
        try {
          await api.chromeExtensions();
          report("Helper connected. " + note + " Finish in Chrome.");
        } catch {
          report(
            "Helper connected. " +
              note +
              " Open chrome://extensions in Chrome.",
          );
        }
      } else
        report(
          "Helper disconnected. Remove RangeDesk in Chrome to uninstall the extension.",
        );
    } catch (e) {
      report(String(e));
    } finally {
      busy(false);
    }
  };
  return (
    <section className="chrome-install">
      <div className="line setup-top">
        <h3>
          <Puzzle />
          Chrome extension
        </h3>
        <span className="spacer" />
        <button type="button" disabled={pending} onClick={() => update(false)}>
          Disconnect
        </button>
        <button
          type="button"
          className="primary"
          disabled={pending}
          onClick={() => update(true)}
        >
          <ExternalLink />
          {pending ? "Working…" : path ? "Reopen Chrome" : "Add to Chrome"}
        </button>
      </div>
      <p className="speed-hint">
        RangeDesk connects its helper, copies the extension folder path and
        opens Chrome. Chrome requires you to load the folder once.
      </p>
      {path && (
        <div className="line setup-path">
          <input
            aria-label="Chrome extension folder"
            readOnly
            value={path}
            onFocus={(e) => e.target.select()}
          />
          <button
            type="button"
            className="outline"
            onClick={async () =>
              report(
                (await copy())
                  ? "Folder path copied."
                  : "Select the path and press Ctrl+C.",
              )
            }
          >
            <Copy />
            Copy path
          </button>
          <button
            type="button"
            className="outline"
            aria-label="Open extension folder"
            title="Open extension folder"
            onClick={() => api.chromeFolder().catch((e) => report(String(e)))}
          >
            <FolderOpen />
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      <div className="guide-tabs" role="group" aria-label="Chrome setup steps">
        {steps.map((item, i) => (
          <button
            type="button"
            key={item.label}
            onClick={() => select(i)}
            aria-pressed={index === i}
          >
            <b>{i + 1}</b>
            {item.label}
          </button>
        ))}
      </div>
      <div className="guide-panel">
        <strong>{step.title}</strong>
        <p>{step.text}</p>
        <img
          src={"/guide/" + step.image + ".png"}
          alt={"Chrome Extensions page · " + step.title}
        />
      </div>
      <div className="line">
        <button
          type="button"
          disabled={!index}
          onClick={() => select(index - 1)}
        >
          Back
        </button>
        <span className="spacer" />
        <span className="speed-hint">
          Step {index + 1} of {steps.length}
        </span>
        <button
          className="outline"
          type="button"
          onClick={() => select((index + 1) % steps.length)}
        >
          {index === steps.length - 1 ? "Start over" : "Next"}
        </button>
      </div>
    </section>
  );
}
