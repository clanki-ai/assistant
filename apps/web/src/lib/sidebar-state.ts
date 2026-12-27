/** `SidebarProvider` writes this cookie. */
export function isSidebarOpen() {
  return !/(?:^|; )sidebar_state=false/.test(document.cookie);
}
