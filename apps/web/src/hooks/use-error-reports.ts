import { useEffect } from "react";

import { errorReportsQuery } from "@clanki/client/data/error-reports";
import { useQuery } from "@clanki/client/react";
import { log } from "@clanki/contracts/log";

const load = () => import("#/lib/sentry/start.ts");

/** Reports the errors of this page while the owner allows it. */
export function useErrorReports(): void {
  const { data: reports } = useQuery(errorReportsQuery());
  const dsn = reports?.isOn ? reports.dsn : null;

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- Sentry is outside React
  useEffect(() => {
    if (dsn !== null) {
      load().then(
        ({ startSentry }) => startSentry(dsn),
        (error: unknown) => log.warn(error),
      );
    }
  }, [dsn]);
}
