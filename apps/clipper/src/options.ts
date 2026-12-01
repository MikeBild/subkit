import { connectionErrorMessage, IntakeApi } from "./api.ts";
import { browserLogin } from "./browser-login.ts";
import { chromeApi, sendRuntimeMessage } from "./chrome-api.ts";
import {
  loadSettings,
  normalizeEngineUrl,
  parseInstallConfig,
  takeCaptureResume,
} from "./clipper.ts";
import { changeConnection, connectionLock, loadConnection } from "./connection.ts";
import type { Copy } from "./ui.ts";
import { applyText, copy, language as resolveLanguage, showHelpLink } from "./ui.ts";
import { showUpdateNotice } from "./update-notice.ts";

const form = document.querySelector<HTMLFormElement>("#settings-form");
const engineUrl = document.querySelector<HTMLInputElement>("#engine-url");
const apiKey = document.querySelector<HTMLInputElement>("#api-key");
const language = document.querySelector<HTMLSelectElement>("#language");
const status = document.querySelector<HTMLElement>("#status");
const clearKey = document.querySelector<HTMLButtonElement>("#clear-key");
const help = document.querySelector<HTMLAnchorElement>("#help");
const signIn = document.querySelector<HTMLButtonElement>("#sign-in");
const saveKey = document.querySelector<HTMLButtonElement>("#save-key");
let text: Copy = copy.de;

function setStatus(message: string, isError = false): void {
  if (!status) return;
  status.textContent = message;
  status.dataset.error = isError ? "true" : "false";
}

function applyLanguage(value: string | undefined): void {
  const selectedLanguage = resolveLanguage(value);
  text = copy[selectedLanguage];
  document.documentElement.lang = selectedLanguage;
  applyText(text);
}

async function installUrl(): Promise<string | undefined> {
  const response = await fetch(chromeApi.runtime.getURL("install-config.json"));
  if (!response.ok) return undefined;
  return parseInstallConfig(await response.json());
}

async function initialize(): Promise<void> {
  const settings = await loadSettings(chromeApi.storage);
  const initialUrl = settings.engineUrl || (await installUrl());
  if (clearKey) clearKey.hidden = !settings.apiKey;
  if (engineUrl) engineUrl.value = initialUrl || "";

  const selectedLanguage = resolveLanguage(settings.language);
  if (language) language.value = selectedLanguage;
  applyLanguage(selectedLanguage);
  showHelpLink(help, initialUrl);
  void showUpdateNotice(settings.engineUrl, text);
  if (settings.engineUrl && settings.apiKey) {
    try {
      const active = await loadConnection(chromeApi.storage);
      if (active.engineUrl && active.apiKey)
        await verifyConnection(active.engineUrl, active.apiKey);
    } catch {
      setStatus(text.invalidApiKey, true);
    }
  }
}

async function verifyConnection(engineUrl: string, apiKey: string): Promise<void> {
  setStatus(text.checkingConnection);
  try {
    const result = await new IntakeApi(engineUrl, apiKey).checkConnection();
    if (result.canCollect === false) {
      setStatus(text.missingIntakeWritePermission, true);
    } else if (result.canCollect === true) {
      setStatus(text.connectionVerified);
    } else {
      setStatus(text.connectionReadOnlyVerified);
    }
  } catch (error) {
    setStatus(connectionErrorMessage(error, text), true);
  }
}

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  let nextUrl: string;
  try {
    nextUrl = normalizeEngineUrl(engineUrl?.value || "");
  } catch {
    setStatus(text.invalidEngine, true);
    return;
  }
  const manual = event.submitter === saveKey;
  const key = manual ? apiKey?.value.trim() : undefined;
  if (manual && !key) {
    setStatus(text.keyRequired, true);
    return;
  }
  const lang = language?.value === "en" ? "en" : "de";
  applyLanguage(lang);
  setBusy(true);
  try {
    const origin = new URL(nextUrl).origin;
    const granted = await chromeApi.permissions.request({ origins: [`${origin}/*`] });
    if (!granted) {
      setStatus(text.permissionDenied, true);
      return;
    }
    const oldSettings = await loadSettings(chromeApi.storage);
    if (!manual) setStatus(text.signingIn);
    const session = manual
      ? undefined
      : await browserLogin(nextUrl, chromeApi.identity, chromeApi.storage);
    const revoked = await changeConnection(
      chromeApi.storage,
      { engineUrl: nextUrl, language: lang, ...(key ? { apiKey: key } : {}) },
      session,
    );
    if (apiKey) apiKey.value = "";
    if (clearKey) clearKey.hidden = false;
    if (oldSettings.engineUrl && new URL(oldSettings.engineUrl).origin !== origin) {
      await chromeApi.permissions.remove({
        origins: [`${new URL(oldSettings.engineUrl).origin}/*`],
      });
    }
    showHelpLink(help, nextUrl);
    void showUpdateNotice(nextUrl, text);
    await sendRuntimeMessage({ type: "settings-updated" });
    await verifyConnection(nextUrl, session?.accessToken ?? key ?? "");
    const resumeDraftId = await takeCaptureResume(chromeApi.storage);
    if (resumeDraftId) {
      const resume = new URL(chromeApi.runtime.getURL("popup.html"));
      resume.searchParams.set("draft", resumeDraftId);
      await chromeApi.tabs.create({ url: resume.toString() });
    }
    if (!revoked) setStatus(text.revocationFailed, true);
  } catch {
    setStatus(manual ? text.connectionFailed : text.signInFailed, true);
  } finally {
    setBusy(false);
  }
});

function setBusy(busy: boolean): void {
  for (const control of [signIn, saveKey, engineUrl, language, clearKey, apiKey])
    if (control) control.disabled = busy;
}

engineUrl?.addEventListener("input", () => {
  if (apiKey) apiKey.value = "";
});

language?.addEventListener("change", async () => {
  const lang = language.value === "en" ? "en" : "de";
  applyLanguage(lang);
  await navigator.locks.request(connectionLock, async () => {
    const saved = await chromeApi.storage.local.get("settings");
    const current = saved.settings as { engineUrl?: string } | undefined;
    await chromeApi.storage.local.set({
      settings: { engineUrl: current?.engineUrl, language: lang },
    });
  });
  await sendRuntimeMessage({ type: "settings-updated" });
});

clearKey?.addEventListener("click", async () => {
  setBusy(true);
  try {
    const stored = await loadSettings(chromeApi.storage);
    const { apiKey: _, ...settings } = stored;
    const revoked = await changeConnection(chromeApi.storage, settings);
    if (apiKey) apiKey.value = "";
    clearKey.hidden = true;
    await sendRuntimeMessage({ type: "settings-updated" });
    setStatus(revoked ? text.keyCleared : text.revocationFailed, !revoked);
  } catch {
    setStatus(text.connectionFailed, true);
  } finally {
    setBusy(false);
  }
});

void initialize();
