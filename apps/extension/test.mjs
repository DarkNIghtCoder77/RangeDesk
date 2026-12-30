import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
test("missing host reports fallback, unsupported links never reach native messaging", async () => {
  let notify = 0,
    sent = 0,
    click;
  const chrome = {
    runtime: {
      onInstalled: { addListener() {} },
      onMessage: { addListener() {} },
      sendNativeMessage(name, p, cb) {
        sent++;
        cb();
      },
      lastError: { message: "missing host" },
    },
    notifications: {
      create() {
        notify++;
      },
    },
    contextMenus: {
      onClicked: {
        addListener(f) {
          click = f;
        },
      },
    },
  };
  vm.runInNewContext(readFileSync("dist/js/background.js", "utf8"), {
    chrome,
    crypto,
    URL,
  });
  await click({ menuItemId: "send", linkUrl: "file:///etc" });
  await click({ menuItemId: "send", linkUrl: "https://example.org/test" });
  assert.equal(notify, 2);
  assert.equal(sent, 1);
});
import { createRequire } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
const { JSDOM } = createRequire(
  new URL("../desktop/package.json", import.meta.url),
)("jsdom");
function page(markup, url = "https://media.example/watch") {
  const dom = new JSDOM(markup, {
    url,
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  dom.window.eval(
    readFileSync("dist/js/media.js", "utf8") +
      "\nwindow.scanPage=window.scan=scanPage;",
  );
  return dom.window;
}
test("blob player picks the manifest instead of rendering segment links", () => {
  const w = page('<video src="blob:https://media.example/vid"></video>');
  const v = w.document.querySelector("video");
  const root = "https://cdn.example/master.m3u8?token=public";
  const assets = [
    root,
    "https://cdn.example/v/low.m3u8",
    "https://cdn.example/seg-2.mp4",
    "https://cdn.example/init.mp4",
    "https://cdn.example/track.m4s",
  ].map((url) => ({ url, type: "" }));
  const result = w.scan(v, assets).players[0];
  assert.equal(result.streams.length, 1);
  assert.equal(result.streams[0].url, root);
  assert.equal(result.choices.length, 0);
  assert.equal(w.scan(v, assets.slice(2)).players[0].choices.length, 0);
  const dash = w.scan(v, [
    { url: "https://cdn.example/manifest", type: "application/dash+xml" },
  ]).players[0];
  assert.equal(dash.streams[0].kind, "DASH");
  v.setAttribute("controlsList", "nodownload");
  assert.equal(w.scan(v, assets).players[0].streams.length, 0);
  w.close();
});
test("protected players and credential-bearing streams are excluded", () => {
  const w = page(
    '<video src="https://user:secret@cdn.example/main.mpd"></video><video><source type="application/x-mpegURL" src="/playlist"></video>',
  );
  const players = w.scan().players;
  assert.equal(players[0].streams.length, 0);
  assert.equal(players[1].streams[0].kind, "HLS");
  Object.defineProperty(w.document.querySelectorAll("video")[1], "mediaKeys", {
    value: {},
  });
  assert.equal(w.scan().players[1].streams.length, 0);
  w.close();
});
test("public player IDs are specific to a post and drop tracking, account and share parameters", () => {
  for (const [href, expected] of [
    [
      "https://www.youtube.com/watch?v=tLzsNOh6w3Q&list=abc&token=private",
      "https://www.youtube.com/watch?v=tLzsNOh6w3Q",
    ],
    [
      "https://m.youtube.com/shorts/tLzsNOh6w3Q",
      "https://www.youtube.com/watch?v=tLzsNOh6w3Q",
    ],
    [
      "https://www.facebook.com/YellowstoneNPS/videos/old-faithful/1513394395342576/?user=foo",
      "https://www.facebook.com/watch/?v=1513394395342576",
    ],
    [
      "https://www.instagram.com/yellowstonenps/reel/DXh9gcRkyNV/?igsh=123#extra",
      "https://www.instagram.com/reel/DXh9gcRkyNV/",
    ],
    ["https://instagram.com.evil.example/reel/DXh9gcRkyNV/", undefined],
    ["https://www.youtube.com/feed", undefined],
    ["https://www.youtube.com/watch?v=abc&v=tLzsNOh6w3Q", undefined],
    ["https://www.facebook.com/reels/", undefined],
  ]) {
    const w = page('<video src="blob:https://example.com/1"></video>', href);
    assert.equal(w.scan().players[0].post, expected);
    Object.defineProperty(w.document.querySelector("video"), "mediaKeys", {
      value: {},
    });
    assert.equal(w.scan().players[0].post, undefined);
    w.close();
  }
});
test("public lookup uses a separate native request and only returns files from the expected site", async () => {
  const calls = [];
  let listener;
  const chrome = {
    runtime: {
      id: "test",
      getURL: (path) => "chrome-extension://test/" + path,
      onInstalled: { addListener() {} },
      onMessage: {
        addListener(f) {
          listener = f;
        },
      },
      sendNativeMessage(_, p, cb) {
        calls.push(p);
        cb({
          requestId: p.requestId,
          status: "ok",
          files: [
            "https://cdn.fbcdn.net/file.mp4",
            "https://cdn.fbcdn.net.evil.org/file.mp4",
            "http://cdn.fbcdn.net/file.mp4",
          ].map((url) => ({
            url,
            name: "Facebook - Geyser.mp4",
            width: 640,
            height: 1136,
            bytes: 4014,
          })),
        });
      },
    },
    contextMenus: { onClicked: { addListener() {} } },
  };
  vm.runInNewContext(readFileSync("dist/js/background.js", "utf8"), {
    chrome,
    crypto,
    URL,
  });
  const post = "https://www.facebook.com/watch/?v=1513394395342576",
    sender = { id: "test", tab: { id: 1 }, url: post },
    msg = { action: "publicFiles", post };
  assert.equal(
    listener(msg, { ...sender, url: "https://evil.org/" }, () => {}),
    false,
  );
  assert.equal(
    listener({ ...msg, post: post + "&secret=123" }, sender, () => {}),
    false,
  );
  const result = await new Promise((resolve) => listener(msg, sender, resolve));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, "resolve_public");
  assert.equal(result.files.length, 1);
  assert.equal(result.files[0].url, "https://cdn.fbcdn.net/file.mp4");
  await new Promise((resolve) =>
    listener(
      { action: "publicSend", post, file: result.files[0], audioOnly: true },
      sender,
      resolve,
    ),
  );
  assert.equal(calls[1].audioOnly, true);
  assert.equal(calls[1].sourceBytes, 4014);
  assert.equal(calls[1].type, "propose_download");
  assert.equal(calls[1].youtubeId, undefined);
  const yt = "https://www.youtube.com/watch?v=tLzsNOh6w3Q";
  const file = {
    ...result.files[0],
    name: "YouTube - Geyser - 1080p.mp4",
    url: "https://cdn.googlevideo.com/videoplayback?itag=137",
    audioUrl: "https://cdn.googlevideo.com/videoplayback?itag=140",
  };
  await new Promise((resolve) =>
    listener(
      { action: "publicSend", post: yt, file },
      { ...sender, url: yt },
      resolve,
    ),
  );
  assert.equal(calls[2].youtubeId, "tLzsNOh6w3Q");
  assert.equal(calls[2].audioUrl, file.audioUrl);
});
const demo =
  '<video title="Example" height="400"><source src="/high.mp4?k=hidden" data-quality="1080p"><source src="/clip_1280x720.webm"></video><audio src="/sound.ogg"></audio>';
test("groups available qualities per player, reads audio and hides unsupported streams", () => {
  const w = page(
    demo +
      '<video src="blob:https://media.example/1"></video><video src="/play.m3u8"></video><audio controlslist="nodownload" src="/protected.mp3"></audio><video src="/locked.mp4"></video><a href="/podcast.wav">Podcast</a><a href="/clip.mpd">dash</a><a href="https://user:secret@test.invalid/f">credentials</a>',
  );
  Object.defineProperty(w.document.querySelectorAll("video")[3], "mediaKeys", {
    value: {},
  });
  const { players, links } = w.scan();
  assert.equal(
    players[0].choices.map((c) => c.label).join(","),
    "1080p · MP4,720p · WEBM",
  );
  assert.equal(players[1].choices[0].label, "Audio · OGG");
  assert(players.slice(2, 6).every((p) => !p.choices.length && p.unavailable));
  assert.equal(players[6].title, "Podcast");
  assert.equal(links.length, 1);
  w.close();
});
test("popup hands off only selected quality, keeps signed query out of labels and remembers the player switch", async () => {
  const w = page(readFileSync("src/popup.html", "utf8"));
  const fixture = page(demo);
  const proposed = [];
  const saved = {};
  w.chrome = {
    tabs: { query: async () => [{ id: 6 }], sendMessage: async () => {} },
    scripting: {
      executeScript: async () => [{ result: fixture.scan() }],
    },
    storage: {
      local: {
        get: async () => saved,
        set: async (v) => Object.assign(saved, v),
      },
    },
    runtime: {
      sendMessage: async (msg) => {
        proposed.push(...msg.links);
        return { count: msg.links.length };
      },
    },
  };
  w.eval(readFileSync("dist/js/popup.js", "utf8"));
  await wait(10);
  const doc = w.document;
  assert(!doc.body.textContent.includes("hidden"));
  assert.equal(doc.querySelector("#buttons").checked, true);
  assert.equal(doc.querySelector("#capture").checked, true);
  doc.querySelector("#capture").click();
  await wait(5);
  assert.equal(saved.captureDownloads, false);
  assert.equal(
    doc.querySelector("select").lastElementChild.textContent,
    "Audio only · MP3",
  );
  assert.equal(proposed.length, 0);
  doc.querySelector("select").selectedIndex = 1;
  doc.querySelector("article button").click();
  await wait(5);
  assert.deepEqual(proposed, ["https://media.example/clip_1280x720.webm"]);
  doc.querySelector("#buttons").click();
  await wait(5);
  assert.equal(saved.playerButtons, false);
  doc.querySelector("#buttons").click();
  await wait(5);
  assert.equal(saved.playerButtons, true);
  w.close();
  fixture.close();
});
test("player controls follow lazy players, ignore synthetic clicks and disconnect", async () => {
  const w = page("<main></main>");
  let stop, shadow, setting;
  const attach = w.HTMLElement.prototype.attachShadow;
  w.HTMLElement.prototype.attachShadow = function (opts) {
    shadow = attach.call(this, opts);
    return shadow;
  };
  w.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  w.chrome = {
    storage: {
      local: { get: async () => ({}) },
      onChanged: { addListener: (fn) => (setting = fn) },
    },
    runtime: {
      id: "test",
      onMessage: { addListener: (f) => (stop = f), removeListener() {} },
    },
  };
  const code = readFileSync("dist/js/overlay.js", "utf8");
  w.eval(code);
  w.eval(code);
  w.document.querySelector("main").innerHTML = demo;
  await wait(50);
  assert.equal(w.document.querySelectorAll("rangedesk-download").length, 1);
  assert.equal(shadow.querySelectorAll("button").length, 2);
  shadow.querySelector("button").click();
  assert(shadow.querySelector("section").hidden);
  setting({ playerButtons: { newValue: false } }, "local");
  assert.equal(w.document.querySelectorAll("rangedesk-download").length, 0);
  setting({ playerButtons: { newValue: true } }, "local");
  assert.equal(w.document.querySelectorAll("rangedesk-download").length, 1);
  stop({ action: "stop-overlay" });
  assert.equal(w.document.querySelectorAll("rangedesk-download").length, 0);
  w.close();
});
function sourceHelpers(
  fetch = () => {
    throw Error("unexpected request");
  },
) {
  const context = vm.createContext({
    URL,
    Uint8Array,
    DataView,
    AbortSignal,
    fetch,
  });
  vm.runInContext(readFileSync("dist/js/sources.js", "utf8"), context);
  return context;
}
function videoMetadata(w, h) {
  const b = Buffer.alloc(200);
  b.writeUInt32BE(108);
  b.write("mvhd", 4);
  b.writeUInt32BE(1000, 20);
  b.writeUInt32BE(205033, 24);
  b.writeUInt32BE(92, 108);
  b.write("tkhd", 112);
  b.writeUInt32BE(w * 65536, 192);
  b.writeUInt32BE(h * 65536, 196);
  return b;
}
test("MP4 metadata reports actual resolution, orientation and duration", () => {
  const c = sourceHelpers();
  for (const [w, h, title] of [
    [3840, 2160, "4K · 2160p"],
    [1920, 1080, "1080p"],
    [720, 1280, "720p"],
    [1080, 608, "608p"],
  ]) {
    const file = c.videoHeader(videoMetadata(w, h));
    assert.equal(c.qualityName(file.width, file.height), title);
    assert.equal(file.duration, 205.033);
  }
  assert.equal(
    c.videoHeader(videoMetadata(3840, 2160).subarray(0, 195)).width,
    0,
  );
});
test("authorised links keep signed parameters and exclude watch pages, manifests and embedded credentials", () => {
  const c = sourceHelpers();
  for (const url of [
    "file:///test",
    "data:video/mp4,hello",
    "https://www.instagram.com/reel/test/",
    "https://facebook.com/video/12",
    "https://youtu.be/abc",
    "https://host.invalid/v.mpd",
    "https://example.org/a.m3u8?x=1",
    "https://person:pass@example.org/video.mp4",
    "http://external.example/video.mp4",
  ])
    assert.equal(c.ownerUrl(url), undefined);
  const link = "https://media.example/movie.mp4?ticket=a8";
  assert.equal(c.ownerUrl(link + "#preview"), link);
});
test("NASA selection accepts only MP4 assets for the chosen ID and never arbitrary catalog origins", () => {
  const c = sourceHelpers();
  const urls = c.publicFiles(
    "123",
    [
      "http://images-assets.nasa.gov/video/123/clip~orig.mp4",
      "https://images-assets.nasa.gov/video/123/clip~orig.mp4",
      "https://images-assets.nasa.gov/video/124/evil.mp4",
      "https://images-assets.nasa.gov.example.org/video/123/x.mp4",
      "https://images-assets.nasa.gov/video/123/clip.m3u8",
    ].map((href) => ({ href })),
  );
  assert.equal(
    urls.join(),
    "https://images-assets.nasa.gov/video/123/clip~orig.mp4",
  );
});
test("file checks omit credentials and referrer, and reject login HTML", async () => {
  const c = sourceHelpers(async (url, init) => {
    assert.equal(init.credentials, "omit");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.Range, "bytes=0-262143");
    return new Response(videoMetadata(1280, 720), {
      status: 206,
      headers: {
        "Content-Type": "video/mp4",
        "Content-Range": "bytes 0-199/98765",
      },
    });
  });
  const info = await c.fileInfo(
    "https://media.example/clip",
    new AbortController().signal,
  );
  assert.equal(info.label, "720p");
  assert.equal(info.bytes, 98765);
  const bad = sourceHelpers(
    async () =>
      new Response("Sign in", { headers: { "Content-Type": "text/html" } }),
  );
  await assert.rejects(
    bad.fileInfo("https://media.example/login", new AbortController().signal),
  );
});
test("ordinary visible publisher downloads are associated with a single video only", () => {
  const w = page(
    '<figure><video src="blob:https://media.example/1"></video><a download href="/view-2160p.mp4">4K</a></figure>',
  );
  w.document.querySelector("a").getClientRects = () => [{}];
  assert.equal(w.scan().players[0].choices[0].label, "4K · 2160p · MP4");
  w.document.querySelector("figure").append(w.document.createElement("video"));
  assert.equal(w.scan().players[0].choices.length, 0);
  w.close();
});
test("source handoff permits only the extension's own tab, including a launch fragment", async () => {
  let listener,
    received = [];
  const base = "chrome-extension://test/";
  const chrome = {
    runtime: {
      id: "test",
      getURL: (path) => base + path,
      onInstalled: { addListener() {} },
      onMessage: {
        addListener(f) {
          listener = f;
        },
      },
      sendNativeMessage(_, p, cb) {
        received.push(p.url);
        cb({ requestId: p.requestId, status: "presented" });
      },
    },
    contextMenus: { onClicked: { addListener() {} } },
  };
  vm.runInNewContext(readFileSync("dist/js/background.js", "utf8"), {
    chrome,
    URL,
    crypto,
  });
  const links = ["https://media.example/a.mp4"];
  const msg = { links };
  assert.equal(
    listener(
      msg,
      { id: "test", url: "https://example.org/sources.html" },
      () => {},
    ),
    false,
  );
  assert.equal(
    listener(msg, { id: "test", url: base + "sources.html.evil" }, () => {}),
    false,
  );
  const result = await new Promise((resolve) =>
    listener(
      msg,
      { id: "test", url: base + "sources.html#site=YouTube" },
      resolve,
    ),
  );
  assert.equal(result.count, 1);
  assert.deepEqual(received, links);
});

test("file clicks require a trusted unmodified action and fall back to the browser when disconnected", async () => {
  const w = page(
    '<a href="/app.exe?k=test#fragment"><span>Download</span></a>',
  );
  let handler,
    onChange,
    sent = 0,
    prevented = 0,
    browser = 0;
  const a = w.document.querySelector("a");
  w.HTMLAnchorElement.prototype.click = function () {
    browser++;
    assert.equal(this.href, a.href);
  };
  w.addEventListener = (key, cb) => {
    if (key === "click") handler = cb;
  };
  w.chrome = {
    storage: {
      local: { get: async () => ({}) },
      onChanged: { addListener: (cb) => (onChange = cb) },
    },
    runtime: {
      id: "test",
      sendMessage: async (msg) => {
        sent++;
        assert.equal(msg.url, "https://media.example/app.exe?k=test");
        return { ok: false };
      },
    },
  };
  w.eval(
    readFileSync("dist/js/links.js", "utf8") +
      "\nwindow.filterLink=downloadLink;",
  );
  await wait(5);
  const click = {
    button: 0,
    isTrusted: true,
    composedPath: () => [a.firstChild, a],
    preventDefault: () => prevented++,
  };
  for (const key of [
    "ctrlKey",
    "metaKey",
    "shiftKey",
    "altKey",
    "defaultPrevented",
  ])
    handler({ ...click, [key]: true });
  handler({ ...click, isTrusted: false });
  handler({ ...click, button: 1 });
  assert.equal(sent, 0);
  handler(click);
  await wait(5);
  assert.equal(browser, 1);
  assert.equal(prevented, 1);
  assert.equal(sent, 1);
  onChange({ captureDownloads: { newValue: false } }, "local");
  handler(click);
  assert.equal(sent, 1);
  assert.equal(prevented, 1);
  for (const raw of [
    "javascript:alert(1)",
    "blob:https://example.org/test",
    "file:///temp.exe",
    "https://user:pass@example.org/app.zip",
    "https://example.org/movie.m3u8",
  ])
    assert.equal(w.filterLink(raw, true), undefined);
  assert.equal(w.filterLink("https://example.org/download", false), undefined);
  assert(w.filterLink("https://example.org/download", true));
  assert.equal(
    w.filterLink("https://example.org/watch.MP4?t=1", false).video,
    true,
  );
  w.close();
});
test("public video chooser can switch from resolution to separate MP3 audio and back", async () => {
  const w = page("<main></main>");
  const files = [
    { width: 1920, height: 1080, bytes: 8100000, url: "v", audioUrl: "a" },
    { width: 1280, height: 720, bytes: 3300000, url: "v2" },
  ];
  w.chrome = { runtime: { sendMessage: async () => ({ files }) } };
  const root = w.document.querySelector("main");
  w.eval(
    readFileSync("dist/js/media.js", "utf8") +
      "\nwindow.showFiles=publicPicker;",
  );
  await w.showFiles(
    "test",
    root,
    () => true,
    () => {},
  );
  const buttons = root.querySelectorAll(".qualities button");
  assert.equal(buttons.length, 3);
  assert.equal(buttons[2].textContent, "Audio only · MP3");
  buttons[2].click();
  assert.equal(buttons[2].getAttribute("aria-pressed"), "true");
  assert.match(root.textContent, /Audio track only/);
  buttons[1].click();
  assert.equal(buttons[2].getAttribute("aria-pressed"), "false");
  assert.match(root.textContent, /1280 × 720/);
  w.close();
});

function downloadService() {
  let gesture,
    offer,
    enabled = true,
    result = "presented";
  const actions = [],
    requests = [];
  const chrome = {
    runtime: {
      id: "test",
      onInstalled: { addListener() {} },
      getURL: (p) => "chrome-extension://test/" + p,
      onMessage: { addListener: (f) => (gesture = f) },
      sendNativeMessage(_, proposal, reply) {
        requests.push(proposal);
        reply(
          result
            ? { status: result, requestId: proposal.requestId }
            : undefined,
        );
      },
    },
    storage: { local: { get: async () => ({ captureDownloads: enabled }) } },
    contextMenus: { onClicked: { addListener() {} } },
    downloads: {
      onDeterminingFilename: { addListener: (f) => (offer = f) },
      pause: async (id) => actions.push("pause" + id),
      resume: async (id) => actions.push("resume" + id),
      cancel: async (id) => actions.push("cancel" + id),
    },
  };
  vm.runInNewContext(readFileSync("dist/js/background.js", "utf8"), {
    chrome,
    crypto,
    URL,
    setTimeout() {},
  });
  const from = "https://example.org/start";
  const click = (ignore = false) =>
    gesture(
      { action: "downloadGesture", ignore },
      { id: "test", tab: { id: 10 }, url: from },
      () => {},
    );
  const run = (extra = {}) =>
    new Promise((resolve) => {
      offer(
        {
          id: 7,
          filename: "release.zip",
          state: "in_progress",
          danger: "safe",
          url: "https://example.org/get",
          referrer: from,
          finalUrl: "https://cdn.example/archive.zip?temp=1#part",
          startTime: new Date().toISOString(),
          totalBytes: 123,
          ...extra,
        },
        () => resolve(),
      );
    });
  return {
    requests,
    actions,
    click,
    run,
    disable: () => (enabled = false),
    reply: (v) => (result = v),
  };
}
test("redirect uses final URL once and cancels the browser copy only after handoff", async () => {
  const { requests, actions, click, run } = downloadService();
  await run();
  click();
  await run();
  await run();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://cdn.example/archive.zip?temp=1");
  assert.equal(requests[0].browserName, "release.zip");
  assert.equal(requests[0].sourceBytes, 123);
  assert.deepEqual(actions, ["pause7", "cancel7"]);
});
test("generated files stay in the browser without forwarding any file data", async () => {
  const { requests, actions, click, run, reply } = downloadService();
  for (const raw of [
    "blob:https://example.org/token",
    "data:text/plain,private",
  ]) {
    click();
    reply("browser");
    await run({ url: raw, finalUrl: raw, filename: "export.txt" });
  }
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.equal(request.url, "https://example.org/");
    assert.equal(request.browserManaged, true);
    assert(!JSON.stringify(request).includes("private"));
  }
  assert.deepEqual(actions, ["pause7", "resume7", "pause7", "resume7"]);
});
test("missing native connection resumes Chrome, cancellation stops it", async () => {
  const { actions, click, run, reply } = downloadService();
  for (const result of [undefined, "error", "declined"]) {
    click();
    reply(result);
    await run();
  }
  assert.deepEqual(actions, [
    "pause7",
    "resume7",
    "pause7",
    "resume7",
    "pause7",
    "cancel7",
  ]);
});
test("no takeover for blocked, unrelated, private, extension or modified downloads", async () => {
  const { requests, actions, click, run, disable } = downloadService();
  for (const attrs of [
    { danger: "malware" },
    { incognito: true },
    { paused: true },
    { state: "complete" },
    { byExtensionId: "other" },
    { referrer: "https://other.example" },
    { referrer: "", url: "https://unrelated.example/private.zip" },
    { finalUrl: "file:///tmp/file" },
    { finalUrl: "https://u:p@cdn.example/file.zip" },
    { finalUrl: "http://insecure.example/file" },
    { startTime: "2000-01-01T00:00:00Z" },
  ]) {
    click();
    await run(attrs);
  }
  click(true);
  await run();
  disable();
  click();
  await run();
  assert.equal(requests.length, 0);
  assert.equal(actions.length, 0);
});
