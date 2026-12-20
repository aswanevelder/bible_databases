"use strict";
const API = "https://bibleapi.welove.church/api/v1";
const KEY = "wlc-bible";
const $ = (id) => document.getElementById(id);

/** Translations spell books "I Samuel" and "Revelation of John"; links and cross-references use "1 Samuel" and "Revelation". */
const canonical = (name) =>
  name.replace(/^III /, "3 ").replace(/^II /, "2 ").replace(/^I /, "1 ").replace(/^Revelation of John$/, "Revelation");

let meta = {};
let books = [];
let chapters = [];
// v: a verse that was linked to (highlighted). top: the verse at the top of the screen when last reading.
const at = { t: "BSB", b: "John", c: 1, v: null, top: null };
let latest = 0; // only the newest request may draw

async function api(path) {
  const res = await fetch(API + path);
  if (!res.ok) throw Object.assign(new Error("request failed"), { status: res.status });
  return res.json();
}

function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function say(message) {
  $("status").textContent = message;
  $("status").hidden = !message;
}

function show(view) {
  $("reading").hidden = $("pager").hidden = view !== "reading";
  $("notes").hidden = view !== "reading" || !$("notes").childElementCount;
  $("results").hidden = view !== "results";
}

const book = () => books.find((b) => canonical(b.name) === at.b);
const enc = encodeURIComponent;

/** Some texts have blank books or chapters. translations.json lists them, and the reader leaves them out. */
function blank(bookName, chapter) {
  const gap = meta[at.t]?.[2]?.[bookName];
  return gap === 0 || Boolean(gap?.includes(chapter));
}

async function loadBooks() {
  books = (await api(`/translations/${enc(at.t)}/books`)).books.filter((b) => !blank(canonical(b.name)));
  if (!book()) Object.assign(at, { b: canonical(books[0].name), c: 1, v: null });
}

async function chaptersOf(b) {
  const { chapters: all } = await api(`/translations/${enc(at.t)}/books/${b.book_number}`);
  return all.map((c) => c.chapter).filter((c) => !blank(canonical(b.name), c));
}

let loading = false; // while a chapter loads, scrolling must not move the place we are about to open

async function open(changes = {}, push = true) {
  const ticket = ++latest;
  loading = true;
  const newText = changes.t !== undefined;
  Object.assign(at, { v: null, top: null }, changes);
  say("Loading…");
  try {
    if (newText || !books.length) await loadBooks();
    if (!book()) Object.assign(at, { b: canonical(books[0].name), c: 1, v: null });
    const current = book();
    const list = await chaptersOf(current);
    const number = list.includes(at.c) ? at.c : list[0];
    const data = await api(`/translations/${enc(at.t)}/books/${current.book_number}/chapters/${number}`);
    if (ticket !== latest) return;
    chapters = list;
    at.c = number;
    draw(data.verses);
    remember(push);
  } catch {
    if (ticket === latest) say("That could not be loaded just now. Try again shortly.");
  } finally {
    if (ticket === latest) loading = false;
  }
}

function draw(verses) {
  const name = book().name;
  $("translation").value = at.t;
  $("title").textContent = `${name} ${at.c}`;
  $("pick").textContent = `${name} ${at.c}`;
  document.title = `${name} ${at.c} (${at.t}) — We Love Church`;
  $("text").replaceChildren(
    ...verses.filter((v) => v.text.trim()).flatMap((v) => {
      const span = el("span", { className: "verse", id: `v${v.verse}`, tabIndex: 0 }, el("sup", { textContent: v.verse }), v.text.trim());
      span.onclick = () => references(v.verse);
      span.onkeydown = (e) => e.key === "Enter" && references(v.verse);
      return [span, " "];
    }),
  );
  $("licence").textContent = `${$("translation").selectedOptions[0]?.title ?? at.t}. ${sourceText()}Licence: ${meta[at.t]?.[1] ?? "Not stated"}. Tap a verse for cross-references.`;
  const first = books[0] === book() && at.c === chapters[0];
  const last = books.at(-1) === book() && at.c === chapters.at(-1);
  $("prev").disabled = first;
  $("next").disabled = last;
  say("");
  $("notes").replaceChildren();
  show("reading");
  drawNotes();
  const target = at.v && $(`v${at.v}`);
  if (target) {
    target.classList.add("on");
    target.scrollIntoView({ block: "center" });
  } else if (at.top && $(`v${at.top}`)) $(`v${at.top}`).scrollIntoView();
  else window.scrollTo(0, 0);
}

const NEW_TESTAMENT = new Set(["Matthew", "Mark", "Luke", "John", "Acts", "Romans", "1 Corinthians", "2 Corinthians",
  "Galatians", "Ephesians", "Philippians", "Colossians", "1 Thessalonians", "2 Thessalonians", "1 Timothy", "2 Timothy",
  "Titus", "Philemon", "Hebrews", "James", "1 Peter", "2 Peter", "1 John", "2 John", "3 John", "Jude", "Revelation"]);

/** What the AOV was translated from: it is our own translation, made directly from the original languages. */
function sourceText() {
  if (at.t !== "AOV") return "";
  return NEW_TESTAMENT.has(at.b)
    ? "Translated directly from the Greek New Testament (Statistical Restoration Greek New Testament, CC BY 4.0). "
    : "Translated directly from the Hebrew Masoretic Text (Westminster Leningrad Codex). ";
}

function remember(push) {
  const query = new URLSearchParams({ t: at.t, b: at.b, c: at.c, ...(at.v ? { v: at.v } : {}) });
  if (push) history.pushState(null, "", `?${query}`);
  else history.replaceState(null, "", `?${query}`);
  keep();
}

function keep() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ t: at.t, b: at.b, c: at.c, top: at.top }));
  } catch {
    /* private browsing: the place is simply not kept */
  }
}

/** The first verse showing below the sticky bars, or none while still at the top of the chapter. */
function notePlace() {
  if (loading || $("reading").hidden) return;
  const edge = document.querySelector(".bar").getBoundingClientRect().bottom;
  const first = [...document.querySelectorAll(".verse")].find((n) => n.getBoundingClientRect().bottom > edge + 8);
  const place = first ?? [...document.querySelectorAll(".verse")].at(-1); // reading the notes: stay at the last verse
  at.top = window.scrollY > 80 && place ? Number(place.id.slice(1)) : null;
  keep();
}

/* Translator's notes. Only the AOV has them. */

let notesFile; // fetched once, the first time the AOV is read

function goToVerse(number) {
  const target = $(`v${number}`);
  if (!target) return;
  document.querySelectorAll(".verse.on").forEach((n) => n.classList.remove("on"));
  target.classList.add("on");
  target.scrollIntoView({ block: "center" });
}

const refLink = (label, verse) => el("button", { type: "button", className: "ref-link", textContent: label, onclick: () => goToVerse(verse) });

/** "v.7", "vv.5, 6, 8" and "Verses 11–14" become links to those verses of this chapter. */
function linkVerses(text) {
  const out = [];
  let done = 0;
  for (const m of text.matchAll(/\b(vv?\.|[Vv]erses?)\s?(\d+(?:[-–]\d+)?(?:, ?\d+(?:[-–]\d+)?)*)(?![\d:])/g)) {
    const start = m.index + m[0].length - m[2].length;
    out.push(text.slice(done, start));
    for (const part of m[2].split(/(, ?)/)) out.push(/^\d/.test(part) ? refLink(part, parseInt(part, 10)) : part);
    done = m.index + m[0].length;
  }
  out.push(text.slice(done));
  return out;
}

/** The notes' markdown: **bold**, *italic* and `code`, built as nodes and never read as HTML. */
function inline(text) {
  return text.split(/(\*\*.+?\*\*(?!\*)|\*[^*\s][^*]*\*|`[^`]+`)/).flatMap((part) => {
    if (/^\*\*.+\*\*$/.test(part)) return [el("strong", {}, ...inline(part.slice(2, -2)))];
    if (/^\*[^*]+\*$/.test(part)) return [el("em", {}, ...linkVerses(part.slice(1, -1)))];
    if (/^`.+`$/.test(part)) return [el("code", { textContent: part.slice(1, -1) })];
    return linkVerses(part);
  });
}

/** Paragraphs and "- " lists. A line that starts neither continues the one before it. */
function markdown(source) {
  const blocks = [];
  let open = null;
  for (const line of source.split("\n").map((l) => l.replace(/^>\s?/, "").trim())) {
    if (!line || line === "---") open = null;
    else if (/^[-*] /.test(line)) blocks.push((open = { item: true, text: line.slice(2) }));
    else if (open) open.text += ` ${line}`;
    else blocks.push((open = { item: false, text: line }));
  }
  const nodes = [];
  for (const block of blocks) {
    if (!block.item) nodes.push(el("p", {}, ...inline(block.text)));
    else {
      if (nodes.at(-1)?.tagName !== "UL") nodes.push(el("ul", {}));
      nodes.at(-1).append(el("li", {}, ...inline(block.text)));
    }
  }
  return nodes;
}

async function drawNotes() {
  if (at.t !== "AOV") return;
  const ticket = latest;
  const chapter = `${at.b} ${at.c}`;
  try {
    notesFile ??= fetch("/assets/notes-AOV.json").then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
    const notes = (await notesFile)[chapter];
    if (ticket !== latest || !notes) return;
    const body = [];
    if (notes.reader.length) {
      body.push(el("h2", { textContent: "Voetnote" }));
      for (const [verse, end, text] of notes.reader) {
        const label = `${chapter}:${verse}${end ? `–${end}` : ""}`;
        body.push(el("p", {}, refLink(label, verse), " ", ...inline(text)));
      }
    }
    if (notes.translator) body.push(el("h2", { textContent: "Translator’s notes" }), ...markdown(notes.translator));
    $("notes").replaceChildren(...body);
    $("notes").hidden = $("reading").hidden;
  } catch {
    notesFile = undefined; // try again on the next chapter
  }
}

async function step(direction) {
  const next = chapters[chapters.indexOf(at.c) + direction];
  if (next !== undefined) return open({ c: next });
  const neighbour = books[books.indexOf(book()) + direction];
  if (!neighbour) return;
  try {
    const list = await chaptersOf(neighbour);
    open({ b: canonical(neighbour.name), c: direction > 0 ? list[0] : list.at(-1) });
  } catch {
    say("That could not be loaded just now. Try again shortly.");
  }
}

function dialog(title, ...body) {
  $("dlg-title").textContent = title;
  $("dlg-body").replaceChildren(...body);
  if (!$("dialog").open) $("dialog").showModal();
}

function pickBook() {
  const grid = el("div", { className: "grid" });
  for (const b of books) {
    const button = el("button", { type: "button", textContent: b.name, className: b === book() ? "on" : "" });
    button.onclick = () => pickChapter(b);
    grid.append(button);
  }
  dialog("Choose a book", grid);
}

async function pickChapter(b) {
  dialog(b.name, el("p", { textContent: "Loading…" }));
  try {
    const list = await chaptersOf(b);
    const grid = el("div", { className: "grid numbers" });
    for (const n of list) {
      const button = el("button", { type: "button", textContent: n });
      button.onclick = () => {
        $("dialog").close();
        open({ b: canonical(b.name), c: n });
      };
      grid.append(button);
    }
    const all = el("button", { type: "button", textContent: "← All books" });
    all.onclick = pickBook;
    dialog(b.name, el("p", {}, all), grid);
  } catch {
    dialog(b.name, el("p", { textContent: "That could not be loaded just now." }));
  }
}

async function references(verse) {
  document.querySelectorAll(".verse.on").forEach((n) => n.classList.remove("on"));
  $(`v${verse}`).classList.add("on");
  at.v = verse;
  remember(false);
  const title = `Related to ${at.b} ${at.c}:${verse}`;
  dialog(title, el("p", { textContent: "Loading…" }));
  try {
    const data = await api(`/cross-references/${enc(at.b)}/${at.c}/${verse}`);
    const list = el("ul", { className: "list" });
    for (const ref of data.cross_references.slice(0, 20)) {
      if (!books.some((b) => canonical(b.name) === ref.to_book) || blank(ref.to_book, ref.to_chapter)) continue;
      const range = ref.to_verse_end > ref.to_verse_start ? `–${ref.to_verse_end}` : "";
      const button = el("button", { type: "button", textContent: `${ref.to_book} ${ref.to_chapter}:${ref.to_verse_start}${range}` });
      button.onclick = () => {
        $("dialog").close();
        open({ b: ref.to_book, c: ref.to_chapter, v: ref.to_verse_start });
      };
      list.append(el("li", {}, button));
    }
    dialog(title, list.childElementCount ? list : el("p", { textContent: "No cross-references for this verse." }));
  } catch {
    dialog(title, el("p", { textContent: "That could not be loaded just now." }));
  }
}

/** The API marks matches with <b>…</b>. Built as text nodes, so verse text is never read as HTML. */
const highlight = (snippet) => snippet.split(/<\/?b>/).map((part, i) => (i % 2 ? el("mark", { textContent: part }) : part));

let query = "";
let page = 1;

async function search(more) {
  const ticket = ++latest;
  page = more ? page + 1 : 1;
  if (!more) query = $("q").value.trim();
  if (query.length < 2) return;
  say("Searching…");
  try {
    const data = await api(`/search?q=${enc(query)}&translation=${enc(at.t)}&page=${page}&limit=20`);
    if (ticket !== latest) return;
    if (!more) $("hits").replaceChildren();
    for (const hit of data.results) {
      const button = el("button", { type: "button" }, el("small", { textContent: `${hit.book} ${hit.chapter}:${hit.verse}` }), el("span", { dir: "auto" }, ...highlight(hit.snippet)));
      button.onclick = () => open({ b: canonical(hit.book), c: hit.chapter, v: hit.verse });
      $("hits").append(el("li", {}, button));
    }
    $("found").textContent = `${data.total} ${data.total === 1 ? "verse" : "verses"} for “${query}”`;
    $("more").hidden = page >= data.pages;
    say("");
    show("results");
  } catch {
    if (ticket === latest) say("The search did not finish. Try again shortly.");
  }
}

function fillTranslations(list) {
  const languages = new Intl.DisplayNames(["en"], { type: "language" });
  const groups = new Map();
  for (const t of list) {
    const code = meta[t.code]?.[0];
    let language = "Other";
    try {
      if (code) language = languages.of(code);
    } catch {
      /* not a language tag */
    }
    if (!groups.has(language)) groups.set(language, []);
    groups.get(language).push(t);
  }
  const rank = (name) => (name === "English" ? 0 : name === "Afrikaans" ? 1 : 2);
  $("translation").replaceChildren(
    ...[...groups.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).map((language) =>
      el("optgroup", { label: language }, ...groups.get(language).map((t) => {
        const name = (t.title || t.code).replace(`${t.code}: `, "");
        return el("option", { value: t.code, textContent: `${t.code} — ${name}`, title: name });
      })),
    ),
  );
}

function fromAddress() {
  const p = new URLSearchParams(location.search);
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch {
    /* nothing kept */
  }
  const place = {
    t: p.get("t") ?? saved.t ?? "BSB",
    b: p.get("b") ?? saved.b ?? "John",
    c: Number(p.get("c") ?? saved.c ?? 1),
    v: Number(p.get("v")) || null,
  };
  const sameChapter = place.t === saved.t && place.b === saved.b && place.c === saved.c;
  return { ...place, top: !place.v && sameChapter ? saved.top : null };
}

async function start() {
  try {
    const [list, details] = await Promise.all([api("/translations"), fetch("/assets/translations.json").then((r) => r.json())]);
    meta = details;
    const readable = list.translations.filter((t) => meta[t.code]?.[2] !== null); // null: no text at all
    fillTranslations(readable);
    const wanted = fromAddress();
    const known = readable.find((t) => t.code === wanted.t) ?? readable.find((t) => t.code === "BSB") ?? readable[0];
    await open({ ...wanted, t: known.code }, false);
  } catch {
    say("The Bible could not be loaded just now. Try again shortly.");
  }
}

$("translation").onchange = (e) => open({ t: e.target.value, v: at.v });
$("pick").onclick = () => books.length && pickBook();
$("close").onclick = () => $("dialog").close();
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
$("search").onsubmit = (e) => {
  e.preventDefault();
  search(false);
};
$("more").onclick = () => search(true);
$("back").onclick = () => open({}, false);
window.addEventListener("popstate", () => open(fromAddress(), false));
let settle;
window.addEventListener("scroll", () => {
  clearTimeout(settle);
  settle = setTimeout(notePlace, 250);
}, { passive: true });
history.scrollRestoration = "manual"; // the saved verse decides where a reload lands
start();
