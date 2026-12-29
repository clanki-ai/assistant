/** Whether this page is in a window of the desktop app, which then answers `data/desktop.ts`. */
export const isDesktopApp = / Clanki\/.* Electron\//.test(navigator.userAgent);
