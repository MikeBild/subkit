import type { AlwaysAskClass } from "../local-policy/commit-classifier.ts";

export type DeviceStepLocale = "de" | "en";

export interface DeviceStepCopy {
  quote: (text: string) => string;
  question: (target: string) => string;
  open: (page: string) => string;
  openLink: (name: string, place: string) => string;
  click: (name: string, place: string) => string;
  clickUnnamed: (place: string) => string;
  key: (key: string, place: string) => string;
  fill: (field: string, place: string) => string;
  effect: Readonly<Record<AlwaysAskClass, string>>;
}

const de: DeviceStepCopy = {
  quote: (text) => `„${text}“`,
  question: (target) => `Soll SubKit das auf deinem Gerät ausführen? ${target}`,
  open: (page) => `${page} öffnen`,
  openLink: (name, place) => `Link ${name} auf ${place} öffnen`,
  click: (name, place) => `${name} auf ${place} anklicken`,
  clickUnnamed: (place) => `Element ohne Namen auf ${place} anklicken`,
  key: (key, place) => `Taste ${key} auf ${place} drücken`,
  fill: (field, place) => `${field} auf ${place} ausfüllen`,
  effect: {
    payment: "kann eine Zahlung oder Bestellung auslösen",
    deletion: "kann etwas löschen",
    sending: "kann etwas absenden oder veröffentlichen",
    credential: "betrifft Zugangsdaten",
    unclear: "Wirkung unklar, weil der Name oder die Adresse deine Eingabe enthält",
  },
};

const en: DeviceStepCopy = {
  quote: (text) => `“${text}”`,
  question: (target) => `Should SubKit do this on your device? ${target}`,
  open: (page) => `Open ${page}`,
  openLink: (name, place) => `Open the link ${name} on ${place}`,
  click: (name, place) => `Click ${name} on ${place}`,
  clickUnnamed: (place) => `Click an unnamed element on ${place}`,
  key: (key, place) => `Press ${key} on ${place}`,
  fill: (field, place) => `Fill in ${field} on ${place}`,
  effect: {
    payment: "can trigger a payment or an order",
    deletion: "can delete something",
    sending: "can send or publish something",
    credential: "involves sign-in details",
    unclear: "effect unclear, because the name or address contains what you entered",
  },
};

export const DEVICE_STEP_COPY: Readonly<Record<DeviceStepLocale, DeviceStepCopy>> = { de, en };
