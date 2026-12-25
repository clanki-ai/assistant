/** Whether the sidebar was left open, from the cookie that `SidebarProvider` writes. */
export function isSidebarOpen() {
  return !/(?:^|; )sidebar_state=false/.test(document.cookie);
}
