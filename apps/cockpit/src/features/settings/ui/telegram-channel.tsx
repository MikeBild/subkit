import { type FormEvent, useState } from "react";
import { apiCall } from "@/api/call";
import { useSession } from "@/app/session";
import { PageTitle, SectionHeading } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import { useTelegramChannelStatus } from "../hooks/use-telegram-channel";
import "./telegram-channel.css";

export function TelegramChannel() {
  const session = useSession();
  return <Channel key={`${session.tenant.id}/${session.principal.id}`} />;
}

function Channel() {
  const { t } = useI18n();
  const session = useSession();
  const status = useTelegramChannelStatus(session.tenant.id);
  const [selected, select] = useState("");
  const [editing, edit] = useState(false);
  const [confirming, confirm] = useState(false);
  const [pending, busy] = useState(false);
  const [failed, fail] = useState(false);
  const [link, setLink] = useState("");
  const bots = status.data?.items ?? [];
  const bot = bots.find((item) => item.bot_id === selected) ?? bots[0];
  const canWrite = session.permissions.includes("chat_workspace:write");
  async function act(action: () => Promise<void>) {
    busy(true);
    fail(false);
    try {
      await action();
    } catch {
      fail(true);
    } finally {
      busy(false);
    }
  }
  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = new FormData(event.currentTarget).get("token");
    if (typeof token !== "string" || !token.trim()) return;
    void act(async () => {
      const saved = await apiCall("post", "/v1/channels/telegram/connect", {
        body: { bot_token: token.trim() },
      });
      select(saved.bot_id);
      edit(false);
      setLink("");
      await status.refetch();
    });
  }
  function pair() {
    if (!bot) return;
    void act(async () => {
      setLink("");
      const result = await apiCall("post", "/v1/channels/telegram/{botId}/pair", {
        path: { botId: bot.bot_id },
      });
      setLink(result.deep_link);
    });
  }
  function disconnect() {
    if (!bot) return;
    void act(async () => {
      await apiCall("delete", "/v1/channels/telegram/{botId}", { path: { botId: bot.bot_id } });
      confirm(false);
      setLink("");
      select("");
      await status.refetch();
    });
  }
  return (
    <div className="telegram-channel">
      <div className="telegram-content">
        <header>
          <span className="mark" aria-hidden="true">
            S
          </span>
          <div>
            <PageTitle className="text-[28px]">Telegram</PageTitle>
            <p className="muted">{t("settings.telegram.subtitle")}</p>
          </div>
        </header>
        <section>
          <div className="row">
            <div>
              <strong>
                {status.isPending
                  ? t("settings.telegram.loading")
                  : bot
                    ? t("settings.telegram.connected", { name: bot.username })
                    : status.isError
                      ? t("settings.telegram.failed")
                      : t("settings.telegram.empty")}
              </strong>
              <p className="muted">{t("settings.telegram.secret")}</p>
            </div>
            <button
              data-testid="telegram-connect"
              type="button"
              disabled={!canWrite || pending || editing}
              onClick={() => edit(true)}
            >
              {t("settings.telegram.connect")}
            </button>
          </div>
          {editing && (
            <form onSubmit={connect}>
              <label>
                {t("settings.telegram.token")}
                <input
                  data-testid="telegram-token"
                  type="password"
                  required
                  name="token"
                  autoComplete="off"
                />
              </label>
              <button data-testid="telegram-connect-submit" type="submit" disabled={pending}>
                {t("settings.telegram.connect")}
              </button>
              <button
                data-testid="telegram-connect-cancel"
                type="button"
                className="secondary"
                onClick={() => edit(false)}
              >
                {t("settings.telegram.cancel")}
              </button>
            </form>
          )}
          {bots.length > 1 && (
            <label>
              {t("settings.telegram.choose")}
              <select
                disabled={pending}
                value={bot?.bot_id}
                onChange={(event) => {
                  select(event.target.value);
                  setLink("");
                  confirm(false);
                }}
              >
                {bots.map((item) => (
                  <option key={item.bot_id} value={item.bot_id}>
                    @{item.username}
                  </option>
                ))}
              </select>
            </label>
          )}
        </section>
        <section>
          <SectionHeading className="my-[0.83em] text-[1.5em] font-bold">
            {t("settings.telegram.steps")}
          </SectionHeading>
          <ol>
            <li>
              {t("settings.telegram.open")} <strong>@BotFather</strong>{" "}
              {t("settings.telegram.first")}
            </li>
            <li>{t("settings.telegram.second")}</li>
            <li>{t("settings.telegram.third")}</li>
          </ol>
          <p className="muted">{t("settings.telegram.private")}</p>
        </section>
        <section>
          <div className="row">
            <div>
              <strong>{t("settings.telegram.pairing")}</strong>
              <p className="muted">{bot ? `@${bot.username}` : t("settings.telegram.none")}</p>
            </div>
            <button
              data-testid="telegram-pair"
              type="button"
              className="secondary"
              disabled={!bot || pending}
              onClick={pair}
            >
              {t("settings.telegram.pair")}
            </button>
          </div>
          {link && (
            <a
              data-testid="telegram-follow-link"
              className="btn"
              href={link}
              rel="noreferrer"
              target="_blank"
            >
              {t("settings.telegram.follow")}
            </a>
          )}
        </section>
        <section>
          <div className="row">
            <div>
              <strong>{t("settings.telegram.end")}</strong>
              <p className="muted">{t("settings.telegram.endHelp")}</p>
            </div>
            <button
              data-testid="telegram-disconnect"
              type="button"
              className="secondary"
              disabled={!canWrite || !bot || pending}
              onClick={() => confirm(true)}
            >
              {t("settings.telegram.disconnect")}
            </button>
          </div>
          {confirming && (
            <fieldset>
              <legend>{t("settings.telegram.confirm")}</legend>
              <button
                data-testid="telegram-disconnect-confirm"
                type="button"
                disabled={pending}
                onClick={disconnect}
              >
                {t("settings.telegram.disconnect")}
              </button>
              <button
                data-testid="telegram-disconnect-cancel"
                type="button"
                className="secondary"
                onClick={() => confirm(false)}
              >
                {t("settings.telegram.cancel")}
              </button>
            </fieldset>
          )}
        </section>
        {failed && <p role="alert">{t("settings.telegram.failed")}</p>}
        <p className="muted">{t("settings.telegram.footer")}</p>
      </div>
    </div>
  );
}
