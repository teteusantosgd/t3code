import * as Electron from "electron";

export type MediaPermissionDecision = "grant" | "deny" | "ask-microphone";

/** Whether `url` belongs to the app shell served from `appUrl` (e.g. `t3code://app/`). */
export function isAppUrl(url: string | undefined, appUrl: string): boolean {
  if (!url) return false;
  // Custom schemes have an opaque WHATWG origin, so compare the serialized prefix.
  const appOrigin = appUrl.endsWith("/") ? appUrl.slice(0, -1) : appUrl;
  return url === appOrigin || url.startsWith(`${appOrigin}/`);
}

/**
 * Media requests come from the app shell (voice conversations use the
 * microphone; preview tab recording routes `getDisplayMedia` through the same
 * permission). Frames from any other origin never get media. On macOS the
 * microphone also needs the system's consent, asked for on first use.
 */
export function decideMainWindowMediaRequest(input: {
  readonly requestingUrl: string;
  readonly appUrl: string;
  readonly mediaTypes: ReadonlyArray<"audio" | "video">;
  readonly platform: NodeJS.Platform;
  readonly microphoneStatus: () => string;
}): MediaPermissionDecision {
  if (!isAppUrl(input.requestingUrl, input.appUrl)) return "deny";
  if (!input.mediaTypes.includes("audio") || input.platform !== "darwin") return "grant";
  return input.microphoneStatus() === "granted" ? "grant" : "ask-microphone";
}

export function isMainWindowPermissionAllowed(
  permission: string,
  origin: string | undefined,
  appUrl: string,
): boolean {
  if (permission === "media") return isAppUrl(origin, appUrl);
  // Chromium asks for `openExternal` before handing a navigation to an OS protocol handler, and
  // grants it when nothing answers. External links are opened through ElectronShell only.
  return permission !== "openExternal" && permission !== "deprecated-sync-clipboard-read";
}

/**
 * Installs the main window session's permission handlers. `media` is decided
 * per frame, `openExternal` is denied, and synchronous clipboard reads keep
 * Electron's default denial.
 */
export function installMainWindowPermissionHandlers(
  session: Electron.Session,
  options: { readonly appUrl: string; readonly platform: NodeJS.Platform },
): void {
  session.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    if (permission !== "media") {
      callback(isMainWindowPermissionAllowed(permission, details.requestingUrl, options.appUrl));
      return;
    }
    const decision = decideMainWindowMediaRequest({
      requestingUrl: details.requestingUrl,
      appUrl: options.appUrl,
      mediaTypes: "mediaTypes" in details ? (details.mediaTypes ?? []) : [],
      platform: options.platform,
      microphoneStatus: () => Electron.systemPreferences.getMediaAccessStatus("microphone"),
    });
    if (decision !== "ask-microphone") {
      callback(decision === "grant");
      return;
    }
    Electron.systemPreferences.askForMediaAccess("microphone").then(callback, () => {
      callback(false);
    });
  });
  session.setPermissionCheckHandler((_webContents, permission, requestingOrigin) =>
    isMainWindowPermissionAllowed(permission, requestingOrigin, options.appUrl),
  );
}
