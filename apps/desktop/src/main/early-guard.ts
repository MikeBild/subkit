import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { app, clipboard, dialog } from "electron";
import { earlyLogFile, earlyLogFolder, installEarlyGuard } from "../shared/early-guard.ts";
import { resolveLocale, t } from "../shared/i18n.ts";

const folder = earlyLogFolder(process.platform, process.env, homedir());

export const releaseEarlyGuard = installEarlyGuard({
  on: (event, listener) => process.on(event, listener),
  off: (event, listener) => process.off(event, listener),
  write: (line) => {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    appendFileSync(earlyLogFile(folder, process.platform), line, { mode: 0o600 });
  },
  fatal: (error) => {
    void app
      .whenReady()
      .then(async () => {
        const locale = resolveLocale("system", app.getLocale());
        const reason = error instanceof Error ? error.message : String(error);
        // The dialog shows the human sentence; the raw reason and the log path only go to the clipboard.
        const { response } = await dialog.showMessageBox({
          type: "error",
          title: t(locale, "app.name"),
          message: t(locale, "startup.title"),
          detail: t(locale, "startup.engine.next"),
          buttons: [t(locale, "report.copy"), t(locale, "tray.quit")],
          defaultId: 0,
          cancelId: 1,
          noLink: true,
        });
        if (response === 0) {
          clipboard.writeText([reason, t(locale, "startup.logs", { folder })].join("\n\n"));
        }
      })
      .catch(() => undefined)
      .finally(() => app.exit(1));
  },
  now: () => new Date(),
  home: homedir(),
});
