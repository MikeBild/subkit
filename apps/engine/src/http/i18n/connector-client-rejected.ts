import type { AuthLocale } from "../routes/oauth/ui.ts";

export const CLIENT_REJECTED_COPY: Record<AuthLocale, { title: string; line: string }> = {
  en: {
    title: "The provider no longer accepts this app",
    line: "The provider no longer accepts the app SubKit signs in with, so signing in again does not help. Enter the client ID and client secret of a valid app on the connector's page, then sign in.",
  },
  de: {
    title: "Der Anbieter akzeptiert diese App nicht mehr",
    line: "Der Anbieter akzeptiert die App nicht mehr, mit der sich SubKit anmeldet. Neu anmelden hilft deshalb nicht. Trag auf der Seite des Konnektors die Client-ID und das Client-Secret einer gültigen App ein und melde dich dann an.",
  },
};
