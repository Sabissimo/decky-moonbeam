// Launching a stream through the hidden shortcut: what it starts and with which options.
// No Steam or Decky imports, so these can be checked outside Steam.
import type { Client } from "./store";

const FLATPAK_EXE = "/usr/bin/flatpak";
const MOONLIGHT_ID = "com.moonlight_stream.Moonlight";

/** Quotes a value for the shortcut's launch options, which Steam passes through a shell. */
export function shellQuote(value: string): string {
  return `"${value.replace(/(["\\$`])/g, "\\$1")}"`;
}

/** What the hidden shortcut starts: Flatpak Moonlight (also when no client was found) or the client's binary. */
export interface ShortcutTarget {
  exe: string;
  startDir: string;
}

export function shortcutTarget(client: Client | null): ShortcutTarget {
  if (client === null || client.kind === "flatpak") {
    return { exe: FLATPAK_EXE, startDir: "" };
  }
  return { exe: client.exe, startDir: client.startDir };
}

/** Steam keeps the exe and start folder quoted (paths may have spaces); compares without the quotes. */
export function unquote(value: string): string {
  const trimmed = value.trim();
  return trimmed.length >= 2 && trimmed.startsWith("\"") && trimmed.endsWith("\"") ? trimmed.slice(1, -1) : trimmed;
}

/** Whether a shortcut was made by Moonbeam: it starts Flatpak or a Moonlight/Pyrolight client (or the current one). */
export function isOurShortcut(shortcutExe: string, target: ShortcutTarget): boolean {
  const exe = unquote(shortcutExe);
  const fileName = exe.split("/").pop()?.toLowerCase() ?? "";
  return exe === target.exe || exe.includes("flatpak") || fileName.includes("moonlight") || fileName.includes("pyrolight");
}

/** Whether Steam's stored value is the path, quoted when it has spaces. */
export function storedAs(stored: string, path: string): boolean {
  return unquote(stored) === path && (!/\s/.test(path) || stored.trim().startsWith("\""));
}

/** The folder of a path, with a trailing slash like Steam writes it. */
export function folderOf(path: string): string {
  return path.slice(0, path.lastIndexOf("/") + 1) || "/";
}

/**
 * Launch options of the shortcut. Flatpak: `run <id> [--quit-after] stream "<PC>" "<App>"`, as always.
 * Other clients: `[--quit-after] stream "<PC>" "<App>"`, Pyrolight also `--app-id <id>` (preferred over the name).
 */
export function buildLaunchOptions(client: Client | null, host: string, hostApp: string, quitAfter: boolean,
  appId?: string): string {
  const args = client === null || client.kind === "flatpak" ? ["run", MOONLIGHT_ID] : [];
  if (quitAfter) {
    args.push("--quit-after");
  }
  args.push("stream", shellQuote(host), shellQuote(hostApp));
  if (client?.flavor === "pyrolight" && appId !== undefined && /^\d+$/.test(appId)) {
    args.push("--app-id", appId);
  }
  return args.join(" ");
}
