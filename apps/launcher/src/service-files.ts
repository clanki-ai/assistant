type ServiceOptions = {
  /** The program and its arguments. */
  command: string[];
  log: string;
};

/** Of systemd, which gives a meaning to `%` everywhere and to `$` in a command. */
const quoteForSystemd = (text: string) =>
  `"${text.replaceAll(/["\\]/g, String.raw`\$&`).replaceAll("%", "%%")}"`;

export function describeUnit({ command, log }: ServiceOptions): string {
  const program = command.map((part) => quoteForSystemd(part).replaceAll("$", "$$$$")).join(" ");
  return `[Unit]
Description=Clanki
StartLimitIntervalSec=0

[Service]
ExecStart=${program}
StandardOutput=append:${log.replaceAll("%", "%%")}
StandardError=inherit
Restart=always
RestartSec=5
KillMode=mixed
TimeoutStopSec=30

[Install]
WantedBy=default.target
`;
}

const escapeXml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const listStrings = (values: string[]) =>
  values.map((value) => `<string>${escapeXml(value)}</string>`).join("");

export function describeAgent(label: string, { command, log }: ServiceOptions): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${listStrings([label])}
  <key>ProgramArguments</key><array>${listStrings(command)}</array>
  <key>StandardOutPath</key>${listStrings([log])}
  <key>StandardErrorPath</key>${listStrings([log])}
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>ExitTimeOut</key><integer>30</integer>
</dict>
</plist>
`;
}
