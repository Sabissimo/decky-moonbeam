// Launch options and shortcut checks (src/launch.ts). Run: node --experimental-strip-types --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLaunchOptions, isOurShortcut, shortcutTarget, storedAs, unquote } from "../src/launch.ts";
import type { Client } from "../src/store.ts";

const PYROLIGHT = "/home/deck/Downloads/pyrolight-v6.2.14-linux-x86_64.AppImage";

function client(kind: Client["kind"], flavor: Client["flavor"], exe: string): Client {
  return { kind, flavor, name: flavor, version: "", exe, startDir: exe.slice(0, exe.lastIndexOf("/")), conf: "", source: "auto" };
}

const flatpak = client("flatpak", "moonlight", "/usr/bin/flatpak");
const pyrolight = client("appimage", "pyrolight", PYROLIGHT);
const moonlight = client("native", "moonlight", "/usr/bin/moonlight");

test("launch options per client", () => {
  const cases: [Client | null, boolean, string | undefined, string][] = [
    // Flatpak exactly as before detection existed
    [null, false, "42", 'run com.moonlight_stream.Moonlight stream "PC" "ELDEN RING"'],
    [flatpak, true, "42", 'run com.moonlight_stream.Moonlight --quit-after stream "PC" "ELDEN RING"'],
    [pyrolight, false, "42", 'stream "PC" "ELDEN RING" --app-id 42'],
    [pyrolight, true, undefined, '--quit-after stream "PC" "ELDEN RING"'],
    [pyrolight, false, "not-a-number", 'stream "PC" "ELDEN RING"'],
    [moonlight, false, "42", 'stream "PC" "ELDEN RING"'],
  ];
  for (const [entry, quitAfter, appId, expected] of cases) {
    assert.equal(buildLaunchOptions(entry, "PC", "ELDEN RING", quitAfter, appId), expected);
  }
  assert.equal(buildLaunchOptions(pyrolight, "PC", 'Say "$HOME"', false), 'stream "PC" "Say \\"\\$HOME\\""');
});

test("shortcut target", () => {
  assert.deepEqual(shortcutTarget(null), { exe: "/usr/bin/flatpak", startDir: "" });
  assert.deepEqual(shortcutTarget(flatpak), { exe: "/usr/bin/flatpak", startDir: "" });
  assert.deepEqual(shortcutTarget(pyrolight), { exe: PYROLIGHT, startDir: "/home/deck/Downloads" });
});

test("recognizes Moonbeam's shortcut", () => {
  const target = shortcutTarget(pyrolight);
  const cases: [string, boolean][] = [
    ['"/usr/bin/flatpak"', true],
    ["/usr/bin/flatpak", true],
    [`"${PYROLIGHT}"`, true],
    ['"/opt/Moonlight-6.1.0-x86_64.AppImage"', true],
    ['"/home/deck/custom/streamer"', false],
    ['"/home/deck/Games/game.exe"', false],
  ];
  for (const [exe, ours] of cases) {
    assert.equal(isOurShortcut(exe, target), ours, exe);
  }
});

test("quoted paths", () => {
  assert.equal(unquote('"/a b/c"'), "/a b/c");
  assert.equal(unquote("/a/c"), "/a/c");
  assert.ok(storedAs('"/a b/c"', "/a b/c"));
  assert.ok(!storedAs("/a b/c", "/a b/c"));
  assert.ok(storedAs("/usr/bin/flatpak", "/usr/bin/flatpak"));
});
