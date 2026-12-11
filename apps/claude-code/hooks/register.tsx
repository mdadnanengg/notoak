import { atom, read, update } from "claude-code";
import type { EngineInterface, Register } from "claude-code";

import type { View } from "../types";
import {
  build,
  isNote,
  isNoteFile,
  kindOf,
  newName,
  parse,
  sameNote,
  search,
  shownTitle,
  sort,
  timeOf,
} from "./notes";
import type { Note, NoteFile } from "./notes";

// A note's `name` is its path in the notes folder, with `/` between folders.
type Loaded = Note & { name: string };
type Listed = NoteFile & { size: number };
// What is in the two fields and, for an edit, the note it was loaded from.
type Box = Note & { loaded?: Loaded };
type Saving = { outcome: "nothing" | "changed" | "saved"; note?: Loaded };

const PANE = "notoak";
const EMPTY: Box = { title: "", text: "" };
const SAVED = "Saved";
const ARCHIVED = "Note archived";
const CHANGED =
  "This note changed somewhere else. Your version was saved as a new note.";
// The host cuts a longer text when it fills a field, and saving a cut text would lose the rest.
const MAX_IN_FIELD = 16384;
// From this many columns two cards stand side by side.
const WIDE = 80;

const START: View = {
  fill: 0,
  title: "",
  text: "",
  searchField: "",
  search: "",
  isEdit: false,
  isOpen: false,
  message: "",
  loads: 0,
};
const view = atom({ plugin: "notoak", key: "view" } as const, START, {
  shape: "view-2",
});

let setting = "";
let isWindows = false;
let box = EMPTY;
let fill = 0;
let listed: Listed[] | undefined;
let hasKeyboard = false;
// On the desktop the box is one "Take a note…" field until it is opened or holds text.
let hasBar = false;
let isOpen = false;
let isBusy = false;
let isEnterWaiting = false;
let boxAtStart = EMPTY;
let isStored = false;
let loading = Promise.resolve();
let storing = Promise.resolve();

export const register: Register = (on, options) => {
  setting = typeof options.folder === "string" ? options.folder.trim() : "";

  on("session.start", async ($, e, next) => {
    isWindows = !e.cwd.startsWith("/");
    await $.command.register({
      name: "note",
      description: "Open the Notoak notes panel.",
    });
    const before = await read($, view);
    fill = before.fill;
    const unsaved = (await $.store.get("unsaved")) as Box | undefined;
    isStored = unsaved !== undefined;
    await fillFields($, unsaved ?? EMPTY, "");
    // Only after a reload of the mod, when the panel may be open, and not awaited: the first prompt
    // waits for this hook.
    if (before.loads > 0) void load($);
    return next(e);
  });

  // A surface that joins draws the fields anew: give them what was typed last.
  on("session.attach", async ($, e, next) => {
    await fillFields($, box, "", isOpen);
    return next(e);
  });

  on("command.run", { command: "note" }, async ($) => {
    const opened = await openPane($, true);
    if (opened.isPlaced) return { isTextDisplayOnly: true };
    return {
      text: "Notoak could not open its panel here.",
      isTextDisplayOnly: true,
    };
  });

  on("ui.render", { component: "SessionMode" }, async ($, e, next) => {
    const { Box, Button } = $.ui.resolve(e);
    return (
      <Box>
        <Button key="open" label="Notoak" onPress={() => togglePane($)} />
        {await next(e)}
      </Box>
    );
  });

  on("ui.focus", { component: "Pane", requestId: PANE }, ($, e, next) => {
    if (!hasKeyboard) {
      hasKeyboard = true;
      // Not awaited: the keyboard waits for this hook.
      void load($);
    }
    return next(e);
  });

  on("ui.render", { component: "Pane", requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Text } = $.ui.resolve(e);
    const v = await read($, view);
    const isDesktop = e.surface === "desktop";
    const isBar = isDesktop && !v.isOpen;
    hasBar = isDesktop;
    const isWide = e.props.bodyColumns >= WIDE;
    // The space a desktop button keeps around its label, so that a card's text stands under its title.
    const inset = isDesktop ? "xs" : 0;
    // The columns inside a card: its border and padding take four.
    const width = Math.floor(e.props.bodyColumns * (isWide ? 0.48 : 1)) - 4;
    const card = {
      flexDirection: "column",
      borderStyle: "round",
      borderColor: "promptBorder",
      paddingX: 1,
      ...(isDesktop && { backgroundColor: "userMessageBackgroundHover" }),
    } as const;
    if (!e.props.isFocused) hasKeyboard = false;

    const notes = listed?.filter(isNote);
    const found = notes && search(notes, v.search);
    const isNone = found?.length === 0;
    const none =
      notes?.length === 0
        ? `No notes yet. Notes are kept in ${await folder($)}.`
        : `No notes match “${v.search}”.`;
    return (
      <Box
        flexDirection="column"
        gap={1}
        {...(isDesktop && { paddingY: 1, paddingX: "sm" })}
      >
        <Box flexDirection="row" gap={2} justifyContent="space-between">
          {!isDesktop && <Text weight="bold">Notoak</Text>}
          <Input
            key={searchKey(v.fill)}
            placeholder="Search notes"
            submitLabel={isDesktop ? undefined : "Search notes"}
            value={v.searchField}
            onInput={(wanted) => onSearch($, clean(wanted))}
            onSubmit={(wanted) => onSearchEnter($, clean(wanted))}
          />
        </Box>
        <Box {...card} gap={isDesktop ? 1 : 0}>
          {!isBar && (
            <Input
              key={titleKey(v.fill)}
              placeholder="Title"
              submitLabel={isDesktop ? undefined : "save"}
              rows={isDesktop ? 2 : 1}
              autoFocus
              value={v.title}
              onInput={(title) => onTyped($, v.fill, { title: oneLine(title) })}
              onSubmit={(title) =>
                onEnter($, v.fill, { title: oneLine(title) })
              }
            />
          )}
          <Input
            key={textKey(v.fill)}
            placeholder="Take a note…"
            submitLabel={isDesktop ? undefined : "save"}
            rows={isBar ? 2 : 4}
            {...(isBar && { autoFocus: true })}
            value={v.text}
            onInput={(text) => onTyped($, v.fill, { text: clean(text) })}
            onSubmit={(text) => onEnter($, v.fill, { text: clean(text) })}
          />
          {((isDesktop && !isBar) || v.isEdit || v.message !== "") && (
            <Box flexDirection="row" gap={2} justifyContent="space-between">
              <Box flexDirection="row" gap={2} flexShrink={1}>
                {v.isEdit && (
                  <Button
                    key="Archive"
                    label="Archive"
                    onPress={() => onArchive($)}
                  />
                )}
                {v.message !== "" && <Text>{v.message}</Text>}
              </Box>
              {isDesktop && !isBar && (
                <Button key="save" label="save" onPress={() => enter($)} />
              )}
            </Box>
          )}
        </Box>
        {isNone && <Text dimColor>{none}</Text>}
        <Box
          flexDirection={isWide ? "row" : "column"}
          flexWrap={isWide ? "wrap" : "nowrap"}
          alignItems={isWide ? "flex-start" : "stretch"}
          rowGap={1}
          columnGap={1}
        >
          {found?.map((note) => (
            <Box {...card} {...(isWide && { width: "48%" })}>
              {canOpen(note) ? (
                <Button
                  key={note.name}
                  plain
                  onPress={() => onChoose($, note.name)}
                >
                  <Text weight="semibold" size="heading">
                    {oneRow(shownTitle(note), width)}
                  </Text>
                </Button>
              ) : (
                <Box paddingLeft={inset}>
                  <Text weight="semibold" size="heading" wrap="truncate-end">
                    {oneRow(shownTitle(note), width)}
                  </Text>
                </Box>
              )}
              <Box flexDirection="column" paddingLeft={inset}>
                {folderOf(note.name) !== "" && (
                  <Text dimColor wrap="truncate-end">
                    {oneRow(folderOf(note.name), width + 1)}
                  </Text>
                )}
                {preview(note).map((line) => (
                  <Text dimColor wrap="truncate-end">
                    {oneRow(line, width + 1) || " "}
                  </Text>
                ))}
              </Box>
              {!isLossy(note) && (
                <Box flexDirection="row" gap={2} marginTop={isDesktop ? 1 : 0}>
                  {canOpen(note) && (
                    <Button
                      key={`${note.name} Edit`}
                      label="Edit"
                      plain
                      dimColor
                      onPress={() => onChoose($, note.name)}
                    />
                  )}
                  <Button
                    key={`${note.name} Archive`}
                    label="Archive"
                    plain
                    dimColor
                    onPress={() => onArchiveCard($, note.name)}
                  />
                </Box>
              )}
            </Box>
          ))}
        </Box>
      </Box>
    );
  });
};

async function togglePane($: EngineInterface): Promise<void> {
  const panes = await $.ui.panes();
  if (panes.some((pane) => pane.id === PANE && pane.isShown)) {
    return $.ui.close({ id: PANE });
  }
  await openPane($, false);
}

async function openPane($: EngineInterface, isWriting: boolean) {
  await fillFields($, box, "", isWriting);
  await load($);
  return $.ui.open({ id: PANE, title: "Notoak", focus: true });
}

// The host hands the setting over as typed and would take a path that is not full from the open
// project, so such a path is taken from the home folder.
async function folder($: EngineInterface): Promise<string> {
  if (/^([a-z]:)?[\\/]/i.test(setting)) return setting;
  const home =
    (await (isWindows ? $.env.get("USERPROFILE") : $.env.get("HOME"))) ?? "";
  return join(home, setting.replace(/^~[\\/]?/, "") || "Notoak");
}

async function pathOf($: EngineInterface, name: string): Promise<string> {
  return join(await folder($), name);
}

// One load at a time, so an older listing never replaces a newer one.
function load($: EngineInterface): Promise<void> {
  loading = loading.then(() => loadNow($)).catch(() => {});
  return loading;
}

// Walks the notes folder and every note folder under it. A folder that cannot be listed is skipped.
async function loadNow($: EngineInterface): Promise<void> {
  const top = await folder($);
  const known = new Map(listed?.map((note) => [note.name, note]));
  const now: Listed[] = [];
  // Grows while it is walked: each note folder found is listed in turn.
  const folders = [""];
  for (const at of folders) {
    const from = at === "" ? top : join(top, at);
    for (const entry of await $.fs.list(from).catch(() => [])) {
      const { size, mtimeMs: modified } = entry;
      const name = at === "" ? entry.name : `${at}/${entry.name}`;
      // A folder is a note folder when a note may be in it: never `archive` or a dot folder.
      if (entry.kind === "dir" && kindOf(`${name}/.txt`) === "note") {
        folders.push(name);
      }
      if (entry.kind !== "file" || !isNoteFile(name, size)) continue;
      const old = known.get(name);
      if (old?.size === size && old.modified === modified) {
        now.push(old);
        continue;
      }
      const fileText = await readIfThere($, join(top, name));
      if (fileText === undefined) continue;
      now.push({ ...parse(fileText), name, size, modified });
    }
  }
  listed = sort(now);
  await update($, view, (v) => ({ ...v, loads: v.loads + 1 }));
}

// Keeps the latest box, one write at a time, so an older text never replaces a newer one. Every
// session shares the store: a session takes out only what it put in or took over.
function store($: EngineInterface): Promise<void> {
  storing = storing.then(() => storeNow($)).catch(() => {});
  return storing;
}

async function storeNow($: EngineInterface): Promise<void> {
  if (isUnsaved(box)) {
    isStored = true;
    await $.store.set("unsaved", box);
  } else if (isStored) {
    isStored = false;
    await $.store.delete("unsaved");
  }
}

async function fillFields(
  $: EngineInterface,
  next: Box,
  message: string,
  isWriting = false,
): Promise<void> {
  box = next;
  isOpen = isWriting || next.loaded !== undefined || isUnsaved(next);
  fill += 1;
  const from = fill;
  await update($, view, (v) => ({
    ...v,
    fill: from,
    title: next.title,
    text: next.text,
    searchField: v.search,
    isEdit: next.loaded !== undefined,
    isOpen,
    message,
  }));
  await store($);
}

async function onTyped(
  $: EngineInterface,
  from: number,
  change: Partial<Note>,
): Promise<void> {
  if (from !== fill) return;
  setTyped(change);
  await store($);
  if (from !== fill) return;
  isOpen = true;
  await update($, view, (v) =>
    v.message !== "" || !v.isOpen ? { ...v, message: "", isOpen: true } : v,
  );
}

// The box stays the same object when nothing changed, so an Enter alone is not text typed meanwhile.
function setTyped(change: Partial<Note>): void {
  const next = { ...box, ...change };
  if (!sameNote(next, box)) box = next;
}

// Runs one action at a time, then puts the keyboard back in the new title field. The list is
// loaded after that, so a slow folder holds up no typing.
async function act(
  $: EngineInterface,
  action: () => Promise<void>,
): Promise<void> {
  if (isBusy) return;
  isBusy = true;
  boxAtStart = box;
  try {
    await action();
  } catch {
    isEnterWaiting = false;
    await fillFields($, box, cannotSave(await folder($)), isOpen);
  } finally {
    isBusy = false;
  }
  if (isEnterWaiting) {
    isEnterWaiting = false;
    return enter($);
  }
  await focus($, hasBar && !isOpen ? textKey(fill) : titleKey(fill));
  await load($);
}

async function focus($: EngineInterface, key: string): Promise<void> {
  // The surface refuses this when the panel does not hold the keyboard.
  await $.ui.focus({ requestId: PANE, key }).catch(() => undefined);
}

async function writeNew($: EngineInterface, note: Note): Promise<Loaded> {
  const now = Date.now();
  const name = newName(now, new Set());
  const free = await freeName($, await folder($), name, now);
  const fileText = build(note);
  await $.fs.write(await pathOf($, free), fileText);
  return { ...parse(fileText), name: free };
}

async function saveBox($: EngineInterface): Promise<Saving> {
  const { title, text, loaded } = box;
  const note = { title, text };
  if (!isNote(note) || (loaded && sameNote(loaded, note))) {
    return { outcome: "nothing" };
  }
  if (!loaded) return { outcome: "saved", note: await writeNew($, note) };

  const path = await pathOf($, loaded.name);
  const before = await readIfThere($, path);
  if (before === undefined || !sameNote(parse(before), loaded)) {
    return { outcome: "changed", note: await writeNew($, note) };
  }
  const fileText = build(note, before);
  await $.fs.write(path, fileText);
  return {
    outcome: "saved",
    note: { ...parse(fileText), name: loaded.name },
  };
}

async function archiveFile($: EngineInterface, name: string): Promise<void> {
  const path = await pathOf($, name);
  const before = await $.fs.read(path);
  const note = parse(before);
  if (!isNote(note)) throw new Error("nothing to archive");
  if (isLossy(note)) throw new Error("not UTF-8");

  // The same path inside `archive`: the mod's write makes the folders it needs.
  const file = name.slice(name.lastIndexOf("/") + 1);
  const archive = await pathOf($, `archive/${name}`.slice(0, -file.length - 1));
  const time = timeOf(file) ?? Date.now();
  const copy = join(archive, await freeName($, archive, file, time));
  await $.fs.write(copy, build(note, before));
  if (!sameNote(parse(await $.fs.read(copy)), note)) {
    throw new Error("the archived copy differs");
  }
  if ((await $.fs.read(path)) !== before) {
    throw new Error("the note changed meanwhile");
  }
  await $.fs.write(path, "");
}

async function onSearch($: EngineInterface, wanted: string): Promise<void> {
  await update($, view, (v) => ({ ...v, search: wanted }));
}

// The terminal empties a field on Enter, so the fields are filled again with what they held.
async function onSearchEnter(
  $: EngineInterface,
  wanted: string,
): Promise<void> {
  await onSearch($, wanted);
  await fillFields($, box, "", isOpen);
  await focus($, searchKey(fill));
}

async function onEnter(
  $: EngineInterface,
  from: number,
  change: Partial<Note>,
): Promise<void> {
  if (from !== fill) return;
  setTyped(change);
  // The terminal has emptied the field, so an Enter on text the running action does not have is
  // kept until that action ends.
  if (!isBusy) await enter($);
  else if (box !== boxAtStart) isEnterWaiting = true;
}

function enter($: EngineInterface): Promise<void> {
  return act($, async () => {
    const submitted = box;
    const { outcome, note } = await saveBox($);
    if (outcome === "nothing") {
      // Only spaces are drawn again, so that the box and the fields never differ.
      if (isNote(box)) await fillFields($, EMPTY, "");
      else if (box.title + box.text !== "") await fillFields($, box, "");
      else if (isOpen && !box.loaded) await fillFields($, EMPTY, "");
      return;
    }
    const next = typedSince(submitted, note);
    await fillFields($, next, outcome === "changed" ? CHANGED : SAVED);
  });
}

function onChoose($: EngineInterface, name: string): Promise<void> {
  return act($, async () => {
    const submitted = box;
    const { outcome, note: saved = box.loaded } = await saveBox($);
    const fileText = await readIfThere($, await pathOf($, name));
    const note = fileText === undefined ? EMPTY : parse(fileText);
    const chosen = { ...note, loaded: { ...note, name } };
    const next =
      box !== submitted
        ? typedSince(submitted, saved)
        : canOpen(note)
          ? chosen
          : EMPTY;
    const message = { nothing: "", saved: SAVED, changed: CHANGED }[outcome];
    await fillFields($, next, message);
  });
}

function onArchive($: EngineInterface): Promise<void> {
  return act($, async () => {
    let submitted = box;
    const { outcome, note = box.loaded } = await saveBox($);
    if (!note) return;
    if (outcome === "changed") {
      return fillFields($, typedSince(submitted, note), CHANGED);
    }
    if (box === submitted) {
      submitted = { title: note.title, text: note.text, loaded: note };
      box = submitted;
    } else {
      box = { ...box, loaded: note };
    }
    await archiveFile($, note.name);
    await fillFields($, typedSince(submitted), ARCHIVED);
  });
}

// A note that is not in the fields is archived as it is in its file; the fields stay as they are.
function onArchiveCard($: EngineInterface, name: string): Promise<void> {
  if (box.loaded?.name === name) return onArchive($);
  return act($, async () => {
    await archiveFile($, name);
    await fillFields($, box, ARCHIVED, isOpen);
  });
}

// What to leave in the fields after a file call: nothing, or the text typed meanwhile.
function typedSince(submitted: Box, loaded?: Loaded): Box {
  if (box === submitted) return EMPTY;
  return { title: box.title, text: box.text, loaded };
}

function cannotSave(folder: string): string {
  return `Notoak could not save to ${folder}. Check that the folder exists and that you can write to it.`;
}

function searchKey(fill: number): string {
  return `Search notes ${fill}`;
}

function titleKey(fill: number): string {
  return `Title ${fill}`;
}

function textKey(fill: number): string {
  return `Text ${fill}`;
}

function join(folder: string, path: string): string {
  const separator = folder.includes("\\") ? "\\" : "/";
  return `${folder}${separator}${path.replaceAll("/", separator)}`;
}

// The folder path of a note, or "" for a note in the top folder.
function folderOf(name: string): string {
  return name.slice(0, Math.max(name.lastIndexOf("/"), 0));
}

function readIfThere(
  $: EngineInterface,
  path: string,
): Promise<string | undefined> {
  return $.fs.read(path).catch(() => undefined);
}

// A free name in `folder`: a date name moves on one millisecond, any other gets ` 2`, ` 3` and so on.
async function freeName(
  $: EngineInterface,
  folder: string,
  name: string,
  time: number,
): Promise<string> {
  const inUse = new Set<string>();
  let free = name;
  // ponytail: asks the file system, so a name taken in another case counts only where the file
  // system ignores case (Windows, macOS); listing the folder would cover Linux too.
  while (await $.fs.exists(join(folder, free))) {
    inUse.add(free);
    free =
      timeOf(name) === undefined
        ? name.replace(/\.txt$/, ` ${inUse.size + 1}.txt`)
        : newName(time, inUse);
  }
  return free;
}

function isUnsaved(box: Box): boolean {
  return box.loaded
    ? !sameNote(box.loaded, box)
    : box.title !== "" || box.text !== "";
}

// The host draws nothing at all when a text holds a control character other than these three, or
// the character it keeps for images.
function clean(text: string): string {
  return text.replace(/[^\P{Cc}\t\n\r]|\u{10eeee}/gu, "");
}

// The desktop's title field holds two lines, and a title is one.
function oneLine(text: string): string {
  return clean(text).replace(/[\r\n]+/g, " ");
}

// A row that opens with a combining mark can be refused too.
function oneRow(line: string, width: number): string {
  const row = clean(line).replaceAll("\t", " ");
  const start = row.replace(/^\p{M}+/u, "").slice(0, width * 2);
  return [...start].slice(0, width).join("");
}

// Bytes that are not UTF-8 are read as U+FFFD, and writing that back would lose them.
function isLossy(note: Note): boolean {
  return (note.title + note.text).includes("\u{fffd}");
}

// Whether the fields hold the note exactly: not cut and with nothing the host refuses.
function canOpen(note: Note): boolean {
  const both = note.title + note.text;
  return (
    isNote(note) &&
    !isLossy(note) &&
    both.length <= MAX_IN_FIELD &&
    clean(both) === both
  );
}

// Up to three lines under the shown title, without the line that already stands in for a title.
function preview(note: Note): string[] {
  const lines = note.text.split("\n");
  if (note.title === "") lines.splice(0, lines.indexOf(shownTitle(note)) + 1);
  return note.text === "" ? [] : lines.slice(0, 3);
}
