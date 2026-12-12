import { buttonVariants } from "@ui/atoms/button";
import { Label } from "@ui/atoms/label";
import { Panel } from "@ui/atoms/pill";
import { Skeleton } from "@ui/atoms/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui/molecules/select";
import { SettingsRow } from "@ui/molecules/settings-row";
import { type FormEvent, useState } from "react";
import { apiCall } from "@/api/call";
import { useSession } from "@/app/session";
import {
  Button,
  Input,
  Loadable,
  Page,
  PageHeader,
  SectionHeading,
} from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import { useTelegramChannelStatus } from "../hooks/use-telegram-channel";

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
  const label = (text: string) => <span className="text-sm font-medium">{text}</span>;
  return (
    <Page
      kind="settings"
      scroll="page"
      testId="settings-telegram"
      header={
        <PageHeader
          title="Telegram"
          purpose={
            <span title={t("settings.telegram.footer")}>{t("settings.telegram.subtitle")}</span>
          }
          back={{ to: "/settings", label: t("nav.settings") }}
        />
      }
    >
      <div className="grid gap-4">
        <Panel className="py-1">
          <SettingsRow
            rawLabel
            label={
              status.isPending ? (
                <Loadable loading skeleton={<Skeleton className="h-4 w-40" />}>
                  {null}
                </Loadable>
              ) : (
                label(
                  bot
                    ? t("settings.telegram.connected", { name: bot.username })
                    : status.isError
                      ? t("settings.telegram.failed")
                      : t("settings.telegram.empty"),
                )
              )
            }
            hint={t("settings.telegram.secret")}
            below={
              editing || bots.length > 1 ? (
                <div className="grid gap-4">
                  {editing && (
                    <form onSubmit={connect} className="flex flex-wrap items-end gap-2">
                      <div className="grid min-w-0 flex-1 basis-56 gap-2">
                        <Label htmlFor="telegram-token">{t("settings.telegram.token")}</Label>
                        <Input
                          id="telegram-token"
                          data-testid="telegram-token"
                          type="password"
                          required
                          name="token"
                          autoComplete="off"
                        />
                      </div>
                      <Button
                        data-testid="telegram-connect-submit"
                        type="submit"
                        disabled={pending}
                      >
                        {t("settings.telegram.connect")}
                      </Button>
                      <Button
                        data-testid="telegram-connect-cancel"
                        type="button"
                        variant="outline"
                        onClick={() => edit(false)}
                      >
                        {t("settings.telegram.cancel")}
                      </Button>
                    </form>
                  )}
                  {bots.length > 1 && (
                    <div className="grid gap-2">
                      <Label htmlFor="telegram-bot">{t("settings.telegram.choose")}</Label>
                      <Select
                        disabled={pending}
                        value={bot?.bot_id ?? ""}
                        onValueChange={(value) => {
                          select(value);
                          setLink("");
                          confirm(false);
                        }}
                      >
                        <SelectTrigger id="telegram-bot" data-testid="telegram-bot">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {bots.map((item) => (
                            <SelectItem
                              key={item.bot_id}
                              value={item.bot_id}
                              data-testid={`telegram-bot-${item.bot_id}`}
                            >
                              @{item.username}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
              ) : undefined
            }
          >
            <Button
              data-testid="telegram-connect"
              type="button"
              disabled={!canWrite || pending || editing}
              onClick={() => edit(true)}
            >
              {t("settings.telegram.connect")}
            </Button>
          </SettingsRow>
        </Panel>
        <Panel className="grid gap-3">
          <SectionHeading>{t("settings.telegram.steps")}</SectionHeading>
          <ol className="grid list-decimal gap-1 pl-5 text-sm">
            <li>
              {t("settings.telegram.open")} <strong>@BotFather</strong>{" "}
              {t("settings.telegram.first")}
            </li>
            <li>{t("settings.telegram.second")}</li>
            <li>{t("settings.telegram.third")}</li>
          </ol>
          <p className="text-xs text-muted-foreground">{t("settings.telegram.private")}</p>
        </Panel>
        <Panel className="divide-y py-1">
          <SettingsRow
            rawLabel
            label={label(t("settings.telegram.pairing"))}
            hint={bot ? `@${bot.username}` : t("settings.telegram.none")}
            below={
              link ? (
                <a
                  data-testid="telegram-follow-link"
                  className={buttonVariants()}
                  href={link}
                  rel="noreferrer"
                  target="_blank"
                >
                  {t("settings.telegram.follow")}
                </a>
              ) : undefined
            }
          >
            <Button
              data-testid="telegram-pair"
              type="button"
              variant="outline"
              disabled={!bot || pending}
              onClick={pair}
            >
              {t("settings.telegram.pair")}
            </Button>
          </SettingsRow>
          <SettingsRow
            rawLabel
            label={label(t("settings.telegram.end"))}
            hint={t("settings.telegram.endHelp")}
            below={
              confirming ? (
                <fieldset className="flex flex-wrap items-center gap-2">
                  <legend className="mb-2 text-sm font-medium">
                    {t("settings.telegram.confirm")}
                  </legend>
                  <Button
                    data-testid="telegram-disconnect-confirm"
                    type="button"
                    variant="destructive"
                    disabled={pending}
                    onClick={disconnect}
                  >
                    {t("settings.telegram.disconnect")}
                  </Button>
                  <Button
                    data-testid="telegram-disconnect-cancel"
                    type="button"
                    variant="outline"
                    onClick={() => confirm(false)}
                  >
                    {t("settings.telegram.cancel")}
                  </Button>
                </fieldset>
              ) : undefined
            }
          >
            <Button
              data-testid="telegram-disconnect"
              type="button"
              variant="outline"
              disabled={!canWrite || !bot || pending}
              onClick={() => confirm(true)}
            >
              {t("settings.telegram.disconnect")}
            </Button>
          </SettingsRow>
        </Panel>
        {failed && (
          <p role="alert" className="text-sm text-destructive">
            {t("settings.telegram.failed")}
          </p>
        )}
      </div>
    </Page>
  );
}
