import { ArrowLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import found from "virtual:licenses";

import { licensesSchema } from "@clanki/contracts/licenses";
import { parseUnknown } from "@clanki/contracts/parse";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const licenses = parseUnknown(licensesSchema, found, "The list of licenses is not readable.");

/** Comes with the whole list, so load it only when asked for. */
export function LicenseList({ onBack }: { onBack: () => void }) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const wanted = search.trim().toLowerCase();
  const shown = licenses.filter(({ name, license }) =>
    `${name} ${license ?? ""}`.toLowerCase().includes(wanted),
  );

  return (
    <div className="space-y-3">
      <Button variant="ghost" size="sm" className="-ml-2" onClick={onBack}>
        <ArrowLeft aria-hidden />
        About
      </Button>
      <Input
        type="search"
        aria-label="Search the licenses"
        placeholder="Search by package or license"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <p className="text-sm text-muted-foreground">
        {shown.length} of {licenses.length} packages
      </p>
      <ul className="divide-y rounded-2xl border">
        {shown.map(({ name, version, license, notice }) => {
          const key = `${name}@${version}`;
          const isOpen = open === key;
          return (
            <li key={key}>
              <button
                type="button"
                aria-expanded={isOpen}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
                onClick={() => setOpen(isOpen ? null : key)}
              >
                <ChevronRight
                  aria-hidden
                  className={cn("size-4 shrink-0 text-muted-foreground", isOpen && "rotate-90")}
                />
                <span className="min-w-0 flex-1 truncate">
                  {name} <span className="text-muted-foreground">{version}</span>
                </span>
                <span className="shrink-0 text-muted-foreground">{license}</span>
              </button>
              {isOpen ? (
                <pre className="max-h-80 overflow-auto px-3 pb-3 pl-9 font-mono text-xs whitespace-pre-wrap text-muted-foreground">
                  {notice ?? `This package comes without a notice. Its license is ${license}.`}
                </pre>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
