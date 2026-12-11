/*
 * Steam's class names, as Decky's UI library finds them in Steam's code. Read softly: a Steam
 * update (e.g. the ES-module Steam of SteamOS 3.10) may leave a class map or a name undefined,
 * and Moonbeam then leaves that part of the page alone instead of failing.
 */
import { appActionButtonClasses, appDetailsClasses, playSectionClasses } from "@decky/ui";

type ActionClass = "PlayButton" | "StreamingSelector" | "ShowStreaming" | "ShowingStreaming" | "Green" | "PlayButtonContainer";
type PlaySectionClass = "PlayBar" | "MenuButton";
type AppDetailsClass = "InnerContainer";

function lookup(classes: unknown, name: string): string {
  try {
    const value = (classes as Record<string, unknown> | null | undefined)?.[name];
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

/** A class of Steam's Play button row (appActionButtonClasses), "" when unknown. */
export function actionClass(name: ActionClass): string {
  return lookup(appActionButtonClasses, name);
}

/** A class of Steam's play section (playSectionClasses), "" when unknown. */
export function playSectionClass(name: PlaySectionClass): string {
  return lookup(playSectionClasses, name);
}

/** A class of the game page (appDetailsClasses), "" when unknown. */
export function appDetailsClass(name: AppDetailsClass): string {
  return lookup(appDetailsClasses, name);
}

/** Selector for elements with the class, or null when the class is unknown. */
export function classSelector(className: string): string | null {
  return className === "" ? null : `.${CSS.escape(className)}`;
}
