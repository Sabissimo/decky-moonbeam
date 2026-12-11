import type { AppDetails, ELaunchSource } from "@decky/ui/dist/globals/steam-client/App";
import { ShortcutTarget, buildLaunchOptions, folderOf, isOurShortcut, shellQuote, shortcutTarget, storedAs } from "./launch";
import { getCurrentState, logToBackend, updateSettings } from "./store";
import { Navigation, Router } from "@decky/ui";
import { toaster } from "@decky/api";

const SHORTCUT_NAME = "Moonbeam";

interface AppOverview {
  appid: number;
  gameid: string;
  display_name: string;
}

interface AppStore {
  m_mapApps: { get(appId: number): AppOverview | undefined };
}

interface CollectionStore {
  BIsHidden(appId: number): boolean;
  SetAppsAsHidden(appIds: number[], hide: boolean): void;
}

function getOverview(appId: number): AppOverview | null {
  const appStore = (window as unknown as { appStore?: AppStore }).appStore;
  return appStore?.m_mapApps.get(appId) ?? null;
}

function getCollectionStore(): CollectionStore | null {
  return (window as unknown as { collectionStore?: CollectionStore }).collectionStore ?? null;
}

async function waitFor(predicate: () => boolean | Promise<boolean>, timeoutMs = 5000): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await predicate()) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

function getAppDetails(appId: number): Promise<AppDetails | null> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (details: AppDetails | null): void => {
      if (!done) {
        done = true;
        registration.unregister();
        resolve(details);
      }
    };
    const registration = SteamClient.Apps.RegisterForAppDetails(appId, (details) => finish(details));
    setTimeout(() => finish(null), 1000);
  });
}

/**
 * Points the shortcut at the client in use, e.g. after switching from Flatpak Moonlight to a Pyrolight AppImage.
 * A Flatpak shortcut is left as Steam made it (start folder included), as before clients were detected.
 */
async function retarget(appId: number, details: AppDetails, target: ShortcutTarget): Promise<boolean> {
  const exeOk = storedAs(details.strShortcutExe, target.exe);
  const startDir = target.startDir || folderOf(target.exe);
  const startDirOk = target.startDir === "" ? exeOk : storedAs(details.strShortcutStartDir, startDir);
  if (exeOk && startDirOk) {
    return true;
  }
  logToBackend(`Pointing the shortcut at ${target.exe} (was ${details.strShortcutExe})`);
  SteamClient.Apps.SetShortcutExe(appId, shellQuote(target.exe));
  SteamClient.Apps.SetShortcutStartDir(appId, shellQuote(startDir));
  return await waitFor(async () => storedAs((await getAppDetails(appId))?.strShortcutExe ?? "", target.exe));
}

/** Returns the hidden Moonbeam shortcut for the client, creating or updating it if needed. */
async function ensureShortcut(target: ShortcutTarget): Promise<number | null> {
  const stored = getCurrentState().settings.shortcutAppId;
  const details = stored !== null && getOverview(stored) !== null ? await getAppDetails(stored) : null;
  if (stored !== null && details !== null && isOurShortcut(details.strShortcutExe, target)) {
    return await retarget(stored, details, target) ? stored : null;
  }

  const appId = await SteamClient.Apps.AddShortcut(SHORTCUT_NAME, target.exe, target.startDir, "");
  if (typeof appId !== "number" || !await waitFor(() => getOverview(appId) !== null)) {
    console.error("Moonbeam: failed to add shortcut", appId);
    return null;
  }

  getCollectionStore()?.SetAppsAsHidden([appId], true);
  await updateSettings({ shortcutAppId: appId });
  const created = await getAppDetails(appId);
  return created === null || await retarget(appId, created, target) ? appId : null;
}

export async function streamGame(gameName: string, host: string, hostApp: string): Promise<void> {
  const { settings, client, hosts } = getCurrentState();

  const appId = await ensureShortcut(shortcutTarget(client));
  if (appId === null) {
    toaster.toast({ title: "Moonbeam", body: "Failed to create the Moonlight shortcut. Try restarting Steam." });
    return;
  }

  // Shortcut name is what Steam shows while the stream is running
  const hostAppId = hosts.find((entry) => entry.name === host)?.appIds?.[hostApp];
  const launchOptions = buildLaunchOptions(client, host, hostApp, settings.quitAfter, hostAppId);
  SteamClient.Apps.SetShortcutName(appId, gameName);
  SteamClient.Apps.SetAppLaunchOptions(appId, launchOptions);
  const applied = await waitFor(async () => (await getAppDetails(appId))?.strLaunchOptions === launchOptions);
  const gameId = getOverview(appId)?.gameid;
  if (!applied || !gameId) {
    toaster.toast({ title: "Moonbeam", body: "Failed to prepare the Moonlight shortcut. Try restarting Steam." });
    return;
  }

  logToBackend(`Streaming "${hostApp}" from ${host} with ${client?.name ?? "Flatpak Moonlight"}: ${launchOptions}`);
  SteamClient.Apps.RunGame(gameId, "", -1, 100 as ELaunchSource);
}

// ---------------------------------------------------------------------------
// Back to the game's page after the stream
// ---------------------------------------------------------------------------

// When a non-Steam app exits, Steam leaves the user on that app's page: here Moonbeam's hidden
// shortcut, named like the game. The game's real page is one step back.
const RETURN_WINDOW_MS = 10000;
let shortcutPageShown = false;
let streamEndedAt = 0;

/**
 * Route of the main window, e.g. /library/app/<appid>, when Steam exposes it: from its router history
 * (the ES-module Steam's window location is just /index.html), else from the window location
 * (/routes/library/app/<appid> on stable SteamOS).
 */
function currentPath(): string {
  try {
    const mainWindow = Router.WindowStore?.GamepadUIMainWindowInstance as
      { m_history?: { location?: { pathname?: unknown } }; BrowserWindow?: Window } | undefined;
    const fromHistory = mainWindow?.m_history?.location?.pathname;
    return typeof fromHistory === "string" ? fromHistory : mainWindow?.BrowserWindow?.location?.pathname ?? "";
  } catch {
    return "";
  }
}

function leaveShortcutPage(): void {
  if (streamEndedAt === 0 || Date.now() - streamEndedAt > RETURN_WINDOW_MS) {
    return;
  }
  const shortcutAppId = getCurrentState().settings.shortcutAppId;
  const path = currentPath();
  const onShortcutPage = shortcutPageShown || (shortcutAppId !== null && path.endsWith(`/library/app/${shortcutAppId}`));
  logToBackend(`Stream ended. Shortcut page shown: ${shortcutPageShown}, path: ${path || "unknown"}.`);
  if (!onShortcutPage) {
    return;
  }
  streamEndedAt = 0;
  Navigation.NavigateBack();
}

/** Called by the game page while Moonbeam's shortcut page is shown. */
export function setShortcutPageShown(shown: boolean): void {
  shortcutPageShown = shown;
  if (shown) {
    setTimeout(leaveShortcutPage, 300);
  }
}

/** Watches Moonbeam's shortcut exiting (the stream ended). Returns a cleanup function. */
export function watchStreamEnd(): () => void {
  const registration = SteamClient.GameSessions.RegisterForAppLifetimeNotifications((notification) => {
    const shortcutAppId = getCurrentState().settings.shortcutAppId;
    if (shortcutAppId === null || notification.unAppID !== shortcutAppId) {
      return;
    }
    streamEndedAt = notification.bRunning ? 0 : Date.now();
    if (!notification.bRunning) {
      // Give Steam a moment to show the library again
      setTimeout(leaveShortcutPage, 500);
    }
  });
  return () => registration.unregister();
}
