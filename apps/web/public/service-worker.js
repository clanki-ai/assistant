/**
 * Removes the service worker that Clanki had until December 2026, which showed a page when the server
 * could not be reached. Browsers that still have it look here for a new version when they open a
 * page. It never stored anything, so there is no cache to clear. Can be deleted once every browser
 * that had it has been back, for example from July 2027.
 *
 * @type {{ skipWaiting(): Promise<void>, registration: ServiceWorkerRegistration,
 *   addEventListener(type: "activate", listener: () => void): void }}
 */
const worker = self;

// Takes over from the old one at once, or that would stay for as long as a page is open.
void worker.skipWaiting();
worker.addEventListener("activate", () => void worker.registration.unregister());
