import { OLLAMA_PRESET } from "@shared/llm-providers.ts";
import { loopbackModelOrigin } from "@shared/local-model-server.ts";
import { Button } from "@ui/atoms/button";
import { Label } from "@ui/atoms/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui/molecules/select";
import { Copy, Server } from "lucide-react";
import { useState } from "react";
import { useSignIn } from "../../adapter/index.ts";
import type { FormChange, SetupForm } from "./local-setup-model.ts";

export function LocalModelOptions({
  form,
  edit,
}: {
  form: SetupForm;
  edit: (change: FormChange) => void;
}) {
  const { main, t, dispatch, copyText } = useSignIn();
  const [copied, setCopied] = useState<boolean | null>(null);
  const servers = main?.local.modelServers;
  if (!servers) return null;
  if (!servers.length) {
    const command = `ollama pull ${OLLAMA_PRESET.starterModel}`;
    return (
      <details
        className="mb-4 rounded-control border px-3 py-2 text-xs"
        data-testid="local-model-install"
      >
        <summary className="cursor-pointer font-semibold">{t("workspace.noServers")}</summary>
        <div className="mt-2 grid gap-2">
          <a
            href={OLLAMA_PRESET.macDownload}
            target="_blank"
            rel="noreferrer"
            className="text-primary underline"
            data-testid="local-ollama-download"
          >
            {t("workspace.installOllama")}
          </a>
          <p>{t("workspace.pullModel")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="select-all font-mono">{command}</code>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              data-testid="local-copy-pull"
              onClick={() => void copyText(command).then(setCopied)}
            >
              <Copy className="size-4" aria-hidden />
              {t(copied ? "err.copied" : "err.copy")}
            </Button>
          </div>
          {copied === false && <p role="status">{t("workspace.copyFailed")}</p>}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="justify-self-start"
            data-testid="local-search-again"
            onClick={() => dispatch({ type: "LocalDiscover" })}
          >
            {t("workspace.scanAgain")}
          </Button>
        </div>
      </details>
    );
  }
  const selected = servers.find((server) => server.origin === loopbackModelOrigin(form.origin));
  return (
    <>
      <fieldset className="mb-4 flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t("workspace.foundServers")}</legend>
        {servers.map((server) => (
          <Button
            key={server.origin}
            data-testid={`local-server-${server.origin}`}
            size="choice"
            variant={selected?.origin === server.origin ? "secondary" : "outline"}
            aria-pressed={selected?.origin === server.origin}
            onClick={() => edit({ field: "origin", value: server.origin })}
          >
            <Server className="size-5 shrink-0" aria-hidden />
            <span className="min-w-0 break-all">
              {server.origin} ·{" "}
              {server.models.length === 1
                ? server.models[0]
                : t("workspace.modelCount", { count: server.models.length })}
            </span>
          </Button>
        ))}
      </fieldset>
      {selected && selected.models.length > 1 && (
        <div className="mb-4">
          <Label htmlFor="local-model-choice">{t("workspace.chatModel")}</Label>
          <Select
            value={form.model ?? ""}
            onValueChange={(value) => edit({ field: "model", origin: selected.origin, value })}
          >
            <SelectTrigger
              id="local-model-choice"
              data-testid="local-model-choice"
              className="mt-2"
            >
              <SelectValue placeholder={t("workspace.chooseModel")} />
            </SelectTrigger>
            <SelectContent>
              {selected.models.map((model) => (
                <SelectItem key={model} value={model}>
                  {model}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </>
  );
}
