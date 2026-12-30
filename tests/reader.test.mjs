import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";
import { crc32, deflateRawSync } from "node:zlib";

const html = readFileSync(new URL("../START.html", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const scripts = [...html.matchAll(/<script id="archive-\w+">([\s\S]*?)<\/script>/g)].map(match => match[1]);

// Run the actual inline handlers, with only the DOM operations used by this page.
function page(hash = "") {
  const elements = {}, previews = new Map();
  class Element {
    constructor(tag) { this.tag = tag; }
    children = [];
    value = "";
    text = "";
    hidden = false;
    classList = { add() {}, remove() {} };
    get textContent() { return this.text + this.children.map(node => node.textContent).join(""); }
    set textContent(value) { this.children = []; this.text = value; }
    set innerHTML(_) { assert.fail("Untrusted strings must stay text"); }
    replaceChildren() { this.textContent = ""; }
    append(...nodes) { this.children.push(...nodes); }
    cloneNode() { return new Element(this.tag); }
    removeAttribute(key) { delete this[key]; }
    showModal() { this.open = true; }
    close() { this.open = false; this.onclose(); }
    focus() {}
    click() { if (!this.disabled) return this.onclick(); }
    button(label) {
      if (this.tag === "button" && this.textContent === label) return this;
      for (const child of this.children) {
        const match = child.button(label);
        if (match) return match;
      }
    }
  }
  for (const [, tag, props, id] of html.matchAll(/<(\w+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
    assert.ok(!elements[id], "Duplicate id " + id);
    const el = elements[id] = new Element(tag);
    el.hidden = /\bhidden\b/.test(props);
    if (props.includes("webkitdirectory")) el.webkitdirectory = true;
  }
  const document = {
    getElementById: id => elements[id],
    createElement(tag) {
      assert.ok(["div", "button", "article", "img", "video", "audio", "b", "span", "option", "p"].includes(tag), tag);
      return new Element(tag);
    },
  };
  const URL = {
    createObjectURL(blob) {
      const key = "blob:test-" + previews.size;
      previews.set(key, blob);
      return key;
    },
    revokeObjectURL(key) { previews.delete(key); },
  };
  const context = createContext({ document, location: { hash }, URL, TextDecoder, Blob, DecompressionStream });
  for (const script of scripts) runInContext(script, context);
  return { ...elements, previews, context };
}

function local(path, data) {
  const file = new File([typeof data === "string" ? data : JSON.stringify(data)], path.split("/").pop());
  file.webkitRelativePath = path.includes("/") ? path : "";
  return file;
}

function zip(entries) {
  const locals = [], directory = [];
  let offset = 0;
  for (const { path, data, method = 8, flags = 0, size, crc, mode = 0 } of entries) {
    const name = Buffer.from(path);
    const bytes = Buffer.from(data);
    const packed = method === 8 ? deflateRawSync(bytes) : bytes;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(flags, 6);
    header.writeUInt16LE(method, 8);
    header.writeUInt32LE(crc ?? crc32(bytes), 14);
    header.writeUInt32LE(packed.length, 18);
    header.writeUInt32LE(size ?? bytes.length, 22);
    header.writeUInt16LE(name.length, 26);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50);
    header.copy(record, 6, 4);
    record.writeUInt32LE(mode, 38);
    record.writeUInt32LE(offset, 42);
    locals.push(header, name, packed);
    directory.push(record, name);
    offset += header.length + name.length + packed.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return new File([...locals, central, end], "Export.zip");
}

test("the start page is self-contained and sends no local data anywhere", () => {
  assert.equal(scripts.length, 2);
  assert.match(html, /connect-src 'none'/);
  for (const script of scripts) {
    const hash = createHash("sha256").update(script).digest("base64");
    assert.ok(html.includes("'sha256-" + hash + "'"));
  }
  assert.doesNotMatch(html, /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|localStorage|indexedDB|innerHTML|insertAdjacentHTML|eval)\b/);
  assert.doesNotMatch(html, /<(iframe|img|link|script)\s[^>]*(src|href)=/i);
  assert.doesNotMatch(html, /\b(?:href|src|action)\s*=\s*["\x27]/i);
  assert.equal(page().reader.hidden, true);
});

test("demo supports case-insensitive search, tags, preview, empty results and return to picker", async () => {
  const p = page();
  p.demo.click();
  assert.equal(p.results.children.length, 6);
  assert.match(p.source.textContent, /Demo/);
  p.query.value = "mOoN";
  p.query.oninput();
  assert.equal(p.results.children.length, 2);
  p.results.button("#observing").click();
  assert.equal(p.query.value, "#observing");
  await p.results.button("View photo").click();
  assert.equal(p.previewBody.children[0].tag, "svg");
  p.close.click();
  p.filter.value = "audio";
  p.filter.onchange();
  assert.match(p.results.textContent, /No matches/);
  p.reset.click();
  assert.equal(p.results.children.length, 6);
  p.back.click();
  assert.equal(p.home.hidden, false);
  assert.equal(p.results.textContent, "");
  assert.equal(page("#demo").results.children.length, 6);
});

test("Desktop full export keeps formatting text inert, switches chats, and paginates", async () => {
  const p = page();
  const attack = '<img src="https://invalid.example/" onerror="bad()">';
  const messages = Array.from({ length: 61 }, (_, id) => ({ id, date_unixtime: String(id + 10), text: "Post " + id }));
  messages[60].text = ["hello ", { type: "bold", text: attack }];
  p.file.files = [local("result.json", {
    chats: { list: [{ name: attack, messages }] },
    left_chats: { list: [{ name: "Пусто", messages: [] }] },
  })];
  await p.file.onchange();
  assert.equal(p.title.textContent, attack);
  assert.equal(p.results.children.length, 60);
  assert.ok(p.results.children[0].textContent.includes("hello " + attack));
  p.more.click();
  assert.equal(p.results.children.length, 61);
  p.sort.value = "old";
  p.sort.onchange();
  assert.match(p.results.children[0].textContent, /Post 0/);
  p.chats.value = "1";
  p.chats.onchange();
  assert.match(p.results.textContent, /no messages/);
});

test("folder media stay scoped to the chosen JSON and open only by explicit click", async () => {
  const p = page();
  const messages = [
    { id: 1, photo: "photos/Луна.JPG", from: "Леонид" },
    { id: 2, file: "photo.svg" },
    { id: 3, file: "../private.jpg" },
    { id: 4, file: "https://example.invalid/video.mp4" },
  ];
  p.folder.files = [
    local("Root/sub/result.json", { messages }),
    local("Root/sub/photos/Луна.JPG", "image bytes"),
    local("Root/sub/photo.svg", "<svg/>"),
    local("Root/private.jpg", "secret"),
    local("Root/channel_two.json", [{ id: 1, text: "Other" }]),
  ];
  await p.folder.onchange();
  assert.equal(p.choose.hidden, false);
  await p.readSelected.click();
  assert.equal(p.previews.size, 0);
  assert.match(p.results.textContent, /preview unavailable/);
  assert.match(p.hint.textContent, /2/);
  p.filter.value = "missing";
  p.filter.onchange();
  assert.equal(p.results.children.length, 2);
  assert.equal(p.results.button("View photo"), undefined);
  p.reset.click();
  p.query.value = "лЕоНиД";
  p.query.oninput();
  assert.equal(p.results.children.length, 1);
  await p.results.button("View photo").click();
  assert.equal(p.previewBody.children[0].tag, "img");
  const [blob] = p.previews.values();
  assert.equal(blob.type, "image/jpeg");
  assert.equal(await blob.text(), "image bytes");
  p.close.click();
  assert.equal(p.previews.size, 0);
});

test("stored and compressed ZIP members, including corrupt media, are read on demand", async () => {
  const p = page();
  const archive = zip([
    { path:"Folder/result.json", data:JSON.stringify({name:"Вечер", messages:[
      {text:"Запись", file:"voice/1.ogg"}, {text:"Клип", file:"video/2.mp4"},
    ]}) },
    { path:"Folder/voice/1.ogg", data:"voice", method:0 },
    { path:"Folder/video/2.mp4", data:"video", crc:1 },
  ]);
  await p.drop.ondrop({ preventDefault() {}, dataTransfer: { files: [archive] } });
  assert.equal(p.error.textContent, "");
  assert.equal(p.title.textContent, "Вечер");
  assert.equal(p.previews.size, 0);
  await p.results.button("Play audio").click();
  assert.equal(await [...p.previews.values()][0].text(), "voice");
  p.close.click();
  await p.results.button("Play video").click();
  assert.match(p.previewError.textContent, /ZIP/);
  assert.equal(p.previews.size, 0);
});

test("malformed, encrypted, oversized and ambiguous inputs fail closed and allow retry", async () => {
  const p = page();
  const doc = { path: "result.json", data: '{"messages":[{"text":"ok"}]}' };
  for (const [file, hint] of [
    [local("result.json", "{"), /JSON/],
    [local("result.json", {}), /no chats/],
    [local("messages.html", "<html>"), /JSON export/],
    [local("broken.zip", "Zip"), /ZIP/],
    [zip([{ ...doc, flags:1 }]), /password/],
    [zip([{ ...doc, method:99 }]), /compression/],
    [zip([{ ...doc, crc:0 }]), /ZIP/],
    [zip([{ ...doc, size:2 }]), /ZIP/],
    [zip([{ ...doc, size:128 * 1024 * 1024 }]), /64 MiB/],
    [zip([{ ...doc, mode:0xa0000000 }]), /No result/],
    [zip([doc, doc]), /duplicate/],
  ]) {
    await p.context.load([file]);
    assert.match(p.error.textContent, hint);
    assert.equal(p.reader.hidden, true);
    assert.equal(p.pickFile.disabled, false);
  }
  await p.context.load([zip([doc])]);
  assert.match(p.results.textContent, /ok/);
  assert.equal(p.error.textContent, "");
});

test("ZIPs cannot alias outside paths, symlinks or active content into a preview", async () => {
  const p = page();
  const files = await p.context.zipIndex(zip([
    { path:"../escape.jpg", data:"x" },
    { path:"C:\\temp\\secret.jpg", data:"x" },
    { path:"/outside.jpg", data:"x" },
    { path:"links/photo.jpg", data:"x", mode:0xa0000000 },
    { path:"doc.html", data:"<script></script>" },
    { path:"doc.exe", data:"x" },
  ]));
  assert.deepEqual([...files.keys()], ["doc.html", "doc.exe"]);
  for (const file of files.keys()) {
    assert.equal(p.context.attachment({file}, {files, base:""}).mime, undefined);
  }
});
