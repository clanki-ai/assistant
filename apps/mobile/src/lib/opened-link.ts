/** Links that another app opens with this one, for the pairing screen, which may not be there yet. */
let waiting: string | null = null;
let listener: ((link: string) => void) | null = null;

export function receiveLink(link: string): void {
  if (listener) {
    listener(link);
  } else {
    waiting = link;
  }
}

export function listenForLinks(onLink: (link: string) => void): () => void {
  listener = onLink;
  if (waiting !== null) {
    onLink(waiting);
    waiting = null;
  }
  return () => {
    listener = null;
  };
}
