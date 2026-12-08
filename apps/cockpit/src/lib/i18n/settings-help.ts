export const settingsHelpEn = {
  "settings.help.llm.connection_policy":
    "Choose which AI connections this workspace may use and whether a gateway is required.",
  "settings.help.llm.gateway_headers":
    "Choose the headers sent to each gateway, for example the workspace or cost center.",
  "settings.help.llm.chunk_timeout_ms":
    "How long a model may stay silent mid-answer before the reply stops, in milliseconds per AI connection. Without an entry: 180 s for hosted providers, 30 min for local model servers.",
  "settings.help.llm.cost_center": "Used in gateway headers that include the cost center.",
  "settings.help.platform.telegram.mode":
    "Polling fetches messages. A webhook receives them at a public URL. Restart to apply.",
  "settings.help.platform.telegram.webhook_url":
    "Public HTTPS address where Telegram delivers updates in webhook mode. Restart to apply.",
  "settings.help.connectors.cloud_broker.enabled":
    "Use the configured OAuth apps to connect self-hosted instances. Restart to apply.",
  "settings.brokerSecretHelp": "Enter the client secret from the OAuth app and restart the engine.",
  "settings.brokerAppHelp":
    "Configures the app used to sign in to this service. Restart the engine to apply changes.",
  "settings.help.auth.hosted.enabled":
    "Enable identity-first hosted browser authentication for explicitly selected providers. Requires a restart.",
  "settings.help.auth.hosted.registration_enabled":
    "Allow new identities to create a workspace. Existing memberships and reviewed invitations remain available while registration is closed.",
  "settings.help.auth.hosted.admission.tenant_creations_per_minute":
    "Global ceiling for new self-service workspaces per minute. Idempotent callbacks do not consume it.",
  "settings.help.auth.hosted.admission.retained_tenants":
    "Ceiling for retained workspace records, including erased ownership records. Zero blocks new workspaces.",
  "settings.help.auth.hosted.admission.mcp_clients_per_peer_per_minute":
    "Hosted dynamic MCP client registrations allowed per verified peer per minute.",
  "settings.help.auth.hosted.admission.mcp_clients_per_minute":
    "Global ceiling for hosted dynamic MCP client registrations per minute.",
  "settings.help.auth.hosted.admission.retained_mcp_clients":
    "Ceiling for retained MCP clients, including retired and disabled registrations. Zero blocks new clients.",
  "settings.help.storage.hosted.tenant_bytes":
    "Shared logical byte quota for files, reservations and retained content, including copies and revisions. This is not a physical disk quota.",
  "settings.help.storage.hosted.retained_rows_per_resource":
    "Retained row ceiling per resource table, including histories and soft-deleted rows. Zero blocks creation.",
  "settings.help.storage.hosted.max_file_bytes":
    "Maximum declared bytes for each new hosted file. Zero blocks file admission.",
  "settings.help.auth.enable_signup":
    "Creates a member account for someone signing in by SSO for the first time. Off: only people who already have an account get in.",
  "settings.help.auth.mcp_oauth.access_token_ttl_seconds":
    "How long a connected client's access stays valid before it renews it silently.",
  "settings.help.auth.mcp_oauth.authorization_code_ttl_seconds":
    "How long the one-time code of a sign-in stays valid. Rarely needs changing.",
  "settings.help.auth.mcp_oauth.dynamic_registration_enabled":
    "Lets such clients register themselves on first connect. Off: each client has to be registered by hand.",
  "settings.help.auth.mcp_oauth.enabled":
    "Lets AI clients such as ChatGPT, Claude or Cursor connect by signing in. Off: they need an API key.",
  "settings.help.auth.mcp_oauth.refresh_token_ttl_seconds":
    "How long a client stays connected without anyone signing in again.",
  "settings.help.auth.mcp_oauth.scopes_supported":
    "The permissions a client may ask for. metrics:read always stays in the list.",
  "settings.help.products":
    "Per product: the environment its signed-in users run in, and the assistant workflow whose daily limit the app shows.",
  "settings.help.auth.providers":
    "How people sign in to the cockpit. Keep at least one provider you can use yourself; removing the last one locks everybody out.",
  "settings.help.auth.session.secret":
    "Signs sign-in sessions. Generated on first start if empty; replacing it signs everybody out.",
  "settings.help.deployment.mode":
    "server for a shared engine, local_workspace when SubKit Desktop runs the engine on this device. Set only through SUBKIT_DEPLOYMENT_MODE at startup.",
  "settings.help.storage.backend":
    "Where files are kept: s3 uses the object store below, filesystem keeps them in a folder on this device. Set only through OBJECT_STORAGE_BACKEND at startup.",
  "settings.help.storage.filesystem.root":
    "The folder for files when the backend is filesystem. Set only through OBJECT_STORAGE_ROOT at startup; its parent folder must exist.",
  "settings.help.egress.mode":
    "Whether workflows may reach addresses inside your network: strict blocks private and local hosts, permissive allows them. Not set follows the environment.",
  "settings.help.connectors.local_servers":
    "Whether a connector may reach its own local address, such as localhost, 127.0.0.1, ::1 or host.docker.internal: allow lets it on self-hosted workspaces, deny blocks it. Hosted workspaces are always blocked.",
  "settings.help.connectors.mcp.stdio":
    "Whether the engine may start MCP servers as local commands: auto allows it only in the local workspace of SubKit Desktop, on allows it on this host, off blocks it. An engine in a container refuses on. Each command starts only after a person allows it.",
  "settings.help.llm.api_key":
    "Key for the primary provider. A key stored under the provider below takes the same role; one of the two is enough.",
  "settings.help.llm.context_1m":
    "Lets supported models read up to one million tokens per turn. Long turns then cost markedly more.",
  "settings.help.llm.reasoning_effort":
    "How much the model thinks before each authoring step. Default: deep thinking on Claude models only once a draft is validated, saved or being reworked. none, low, medium or high applies to every authoring stage on OpenAI reasoning models and supported Claude models; a forced tool call still turns thinking off on Claude. More effort costs more output tokens.",
  "settings.help.llm.critic.enabled":
    "Has a second model review every workflow draft after the automatic checks pass. Catches more mistakes and costs an extra call per draft.",
  "settings.help.llm.critic.max_consecutive_rejections":
    "After this many rejections in a row the review is skipped, so a draft cannot loop forever.",
  "settings.help.llm.critic.min_steps": "Drafts with fewer steps skip the review.",
  "settings.help.llm.fallback_model":
    "The model the fallback provider runs. Empty uses that provider's default model.",
  "settings.help.llm.fallback_provider":
    "Takes over when the primary provider fails or is out of quota. Not set means no fallback: a failure ends the turn.",
  "settings.help.llm.model":
    "The model the primary provider runs. Empty uses that provider's own default model.",
  "settings.help.llm.output_guard":
    "What happens when a reply trips the safety check: soft rewrites and logs, hard stops the reply, off skips the check. Never off in production.",
  "settings.help.llm.allow_mock": "Allows simulated responses when AI test mode is selected.",
  "settings.help.llm.provider":
    "The AI provider every conversation and authoring step uses first. Its key must be stored under that provider below.",
  "settings.help.llm.providers.ai_gateway.api_key":
    "Key for the AI gateway. Needed only when the AI gateway is the primary, fallback or summary provider.",
  "settings.help.llm.providers.ai_gateway.model":
    "Model the AI gateway runs when it is chosen. Empty uses the model set above.",
  "settings.help.llm.providers.anthropic.api_key":
    "Key for Anthropic. Needed only when Anthropic is the primary, fallback or summary provider.",
  "settings.help.llm.providers.anthropic.base_url":
    "Only for a proxy or a private endpoint in front of Anthropic. Empty uses the provider's public address.",
  "settings.help.llm.providers.anthropic.model":
    "Model Anthropic runs when it is chosen. Empty uses the model set above.",
  "settings.help.llm.providers.azure.api_key":
    "Key for Azure OpenAI. Needed only when Azure OpenAI is the primary, fallback or summary provider.",
  "settings.help.llm.providers.azure.api_version":
    "The Azure OpenAI API version sent with each request. Empty uses the client's default.",
  "settings.help.llm.providers.azure.base_url":
    "Only for a proxy or a private endpoint in front of Azure OpenAI. Empty uses the provider's public address.",
  "settings.help.llm.providers.azure.model":
    "Model Azure OpenAI runs when it is chosen. Empty uses the model set above.",
  "settings.help.llm.providers.azure.resource_name":
    "Name of your Azure OpenAI resource; the endpoint address is built from it unless a base URL is set.",
  "settings.help.llm.providers.azure.use_deployment_based_urls":
    "Addresses the model through its deployment name in the URL, as older Azure deployments expect.",
  "settings.help.llm.providers.bedrock.access_key_id":
    "AWS access key ID with Bedrock permission. Stored together with the secret access key.",
  "settings.help.llm.providers.bedrock.base_url":
    "Only for a proxy or a private endpoint in front of Amazon Bedrock. Empty uses the provider's public address.",
  "settings.help.llm.providers.bedrock.model":
    "Model Amazon Bedrock runs when it is chosen. Empty uses the model set above.",
  "settings.help.llm.providers.bedrock.region":
    "AWS region the Bedrock models run in, for example eu-central-1.",
  "settings.help.llm.providers.bedrock.secret_access_key": "The secret half of the AWS access key.",
  "settings.help.llm.providers.bedrock.session_token":
    "Only for temporary AWS credentials; permanent keys need none.",
  "settings.help.llm.providers.gemini.api_key":
    "Key for Gemini. Needed only when Gemini is the primary, fallback or summary provider.",
  "settings.help.llm.providers.gemini.base_url":
    "Only for a proxy or a private endpoint in front of Gemini. Empty uses the provider's public address.",
  "settings.help.llm.providers.gemini.model":
    "Model Gemini runs when it is chosen. Empty uses the model set above.",
  "settings.help.llm.providers.openai.api_key":
    "Key for OpenAI. Needed only when OpenAI is the primary, fallback or summary provider.",
  "settings.help.llm.providers.openai.base_url":
    "Only for a proxy or a private endpoint in front of OpenAI. Empty uses the provider's public address.",
  "settings.help.llm.providers.openai.model":
    "Model OpenAI runs when it is chosen. Empty uses the model set above.",
  "settings.help.llm.providers.vertex.api_key":
    "Key for Google Vertex AI. Needed only when Google Vertex AI is the primary, fallback or summary provider.",
  "settings.help.llm.providers.vertex.client_email":
    "Service account email; together with its private key an alternative to an API key.",
  "settings.help.llm.providers.vertex.google_application_credentials":
    "Path to a service account key file on the engine's host, instead of email and key.",
  "settings.help.llm.providers.vertex.location":
    "Google Cloud region for Vertex AI, for example europe-west4.",
  "settings.help.llm.providers.vertex.model":
    "Model Google Vertex AI runs when it is chosen. Empty uses the model set above.",
  "settings.help.llm.providers.vertex.private_key":
    "Private key of the service account named above.",
  "settings.help.llm.providers.vertex.project":
    "Google Cloud project that runs the Vertex AI models.",
  "settings.help.llm.suggestion_model":
    "Small model that proposes the next questions after a reply. It runs often, so a cheap model keeps costs down.",
  "settings.help.llm.summarize_model":
    "Model for summaries. A small, cheap model is usually enough.",
  "settings.help.llm.result_question_check":
    "Has the model check every question of a task run that the exact comparison lets through, and holds it back when it asks for the result in other words. Costs an extra call per question; if the call fails, the question gets through.",
  "settings.help.llm.summarize_provider":
    "Provider for summarising long conversations. Not set uses the primary provider.",
  "settings.help.llm.transcription_provider":
    "Who turns dictation into text. Auto uses a configured OpenAI, Azure or Gemini key and falls back to the speech model on this server; off hides the microphone.",
  "settings.help.llm.transcription_model":
    "Speech-to-text model of that provider. Empty uses its default.",
  "settings.help.llm.web_search":
    "Lets the assistant search the web on Anthropic models. Every search is billed by the provider.",
  "settings.help.notifications.inbox.retention_days":
    "How long a finished inbox task is kept before it is deleted.",
  "settings.help.notifications.push.enabled":
    "Sends a desktop notification when a long run in subkit finishes.",
  "settings.help.notifications.push.quietHoursEnd": "End of the quiet hours, as HH:MM.",
  "settings.help.notifications.push.quietHoursStart":
    "Start of the quiet hours, as HH:MM. Empty: no quiet hours.",
  "settings.help.notifications.push.thresholdSec": "Only runs longer than this notify you.",
  "settings.help.platform.googlechat.audience":
    "Audience Google Chat signs its requests for; they are checked against it. Read at startup: takes effect after a restart.",
  "settings.help.platform.googlechat.client_email":
    "Service account email the Chat app replies with. Read at startup: takes effect after a restart.",
  "settings.help.platform.googlechat.private_key":
    "Private key of that service account. Read at startup: takes effect after a restart.",
  "settings.help.platform.googlechat.project_id":
    "Google Cloud project of your Chat app. Read at startup: takes effect after a restart.",
  "settings.help.platform.slack.client_id":
    "Client ID of your Slack app. Read at startup: takes effect after a restart.",
  "settings.help.platform.slack.client_secret":
    "Client secret of your Slack app. Read at startup: takes effect after a restart.",
  "settings.help.platform.slack.signing_secret":
    "Verifies that incoming Slack requests really come from Slack. Read at startup: takes effect after a restart.",
  "settings.help.tokens.currency":
    "Currency of the prices below. The built-in price list is in USD and applies only while this is USD.",
  "settings.help.tokens.prices":
    "Your own prices per million tokens, per model. An entry replaces that model's built-in price; a model with neither is shown as unpriced.",
} as const;

export const settingsHelpDe: Record<keyof typeof settingsHelpEn, string> = {
  "settings.help.llm.connection_policy":
    "Lege fest, welche KI-Verbindungen dieser Arbeitsbereich nutzen darf und ob ein Gateway Pflicht ist.",
  "settings.help.llm.gateway_headers":
    "Lege je Gateway fest, welche Header mitgesendet werden, etwa Arbeitsbereich oder Kostenstelle.",
  "settings.help.llm.chunk_timeout_ms":
    "Wie lange ein Modell mitten in der Antwort schweigen darf, bevor die Antwort abbricht – in Millisekunden je KI-Verbindung. Ohne Eintrag: 180 s bei gehosteten Anbietern, 30 min bei lokalen Modellservern.",
  "settings.help.llm.cost_center":
    "Wird in Gateway-Headern verwendet, die die Kostenstelle enthalten.",
  "settings.help.platform.telegram.mode":
    "Polling ruft Nachrichten ab. Ein Webhook empfängt sie an einer öffentlichen URL. Wirksam nach Neustart.",
  "settings.help.platform.telegram.webhook_url":
    "Öffentliche HTTPS-Adresse für Telegram-Nachrichten im Webhook-Modus. Wirksam nach Neustart.",
  "settings.help.connectors.cloud_broker.enabled":
    "Verwendet die eingerichteten OAuth-Apps für Verbindungen von Self-Host-Instanzen. Wirksam nach Neustart.",
  "settings.brokerSecretHelp":
    "Gib den geheimen Schlüssel der OAuth-App ein und starte die Engine neu.",
  "settings.brokerAppHelp":
    "Legt die App für die Anmeldung bei diesem Dienst fest. Starte die Engine nach Änderungen neu.",
  "settings.help.auth.hosted.enabled":
    "Aktiviert die identitätsbasierte Hosted-Browseranmeldung für ausdrücklich ausgewählte Anbieter. Erfordert einen Neustart.",
  "settings.help.auth.hosted.registration_enabled":
    "Erlaubt neuen Identitäten, einen Arbeitsbereich anzulegen. Bestehende Mitgliedschaften und geprüfte Einladungen bleiben bei geschlossener Registrierung nutzbar.",
  "settings.help.auth.hosted.admission.tenant_creations_per_minute":
    "Globale Grenze neuer Self-Service-Arbeitsbereiche pro Minute. Wiederholte identische Callbacks verbrauchen das Kontingent nicht.",
  "settings.help.auth.hosted.admission.retained_tenants":
    "Grenze aufbewahrter Arbeitsbereichsdatensätze einschließlich gelöschter Eigentumsnachweise. Null sperrt neue Arbeitsbereiche.",
  "settings.help.auth.hosted.admission.mcp_clients_per_peer_per_minute":
    "Erlaubte dynamische Hosted-MCP-Clientregistrierungen je geprüfter Gegenstelle pro Minute.",
  "settings.help.auth.hosted.admission.mcp_clients_per_minute":
    "Globale Grenze dynamischer Hosted-MCP-Clientregistrierungen pro Minute.",
  "settings.help.auth.hosted.admission.retained_mcp_clients":
    "Grenze aufbewahrter MCP-Clients einschließlich stillgelegter und deaktivierter Registrierungen. Null sperrt neue Clients.",
  "settings.help.storage.hosted.tenant_bytes":
    "Gemeinsames logisches Bytekontingent für Dateien, Reservierungen und aufbewahrte Inhalte einschließlich Kopien und Revisionen. Dies ist kein physisches Datenträgerlimit.",
  "settings.help.storage.hosted.retained_rows_per_resource":
    "Datensatzgrenze je Ressourcentabelle einschließlich Historien und vorgemerkter Löschungen. Null sperrt neue Datensätze.",
  "settings.help.storage.hosted.max_file_bytes":
    "Maximale angegebene Bytezahl je neuer Hosted-Datei. Null sperrt die Dateiübernahme.",
  "settings.help.auth.enable_signup":
    "Legt beim ersten SSO-Login ein Mitgliedskonto an. Aus: nur wer schon ein Konto hat, kommt hinein.",
  "settings.help.auth.mcp_oauth.access_token_ttl_seconds":
    "Wie lange der Zugang eines verbundenen Clients gilt, bevor er ihn still erneuert.",
  "settings.help.auth.mcp_oauth.authorization_code_ttl_seconds":
    "Wie lange der Einmal-Code einer Anmeldung gilt. Muss selten geändert werden.",
  "settings.help.auth.mcp_oauth.dynamic_registration_enabled":
    "Lässt diese Clients sich beim ersten Verbinden selbst registrieren. Aus: jeder Client muss von Hand eingetragen werden.",
  "settings.help.auth.mcp_oauth.enabled":
    "Lässt KI-Clients wie ChatGPT, Claude oder Cursor per Anmeldung verbinden. Aus: sie brauchen einen API-Schlüssel.",
  "settings.help.auth.mcp_oauth.refresh_token_ttl_seconds":
    "Wie lange ein Client verbunden bleibt, ohne dass sich jemand erneut anmeldet.",
  "settings.help.auth.mcp_oauth.scopes_supported":
    "Die Berechtigungen, die ein Client anfragen darf. metrics:read bleibt immer in der Liste.",
  "settings.help.products":
    "Je Produkt: die Umgebung, in der seine angemeldeten Personen ausführen, und der Assistenz-Workflow, dessen Tageslimit die App zeigt.",
  "settings.help.auth.providers":
    "Wie sich Menschen im Cockpit anmelden. Behalte mindestens einen Anbieter, den du selbst nutzen kannst; ohne ihn ist niemand mehr drin.",
  "settings.help.auth.session.secret":
    "Signiert Anmelde-Sitzungen. Wird beim ersten Start erzeugt, wenn leer; ein neuer Wert meldet alle ab.",
  "settings.help.deployment.mode":
    "„server“ für eine gemeinsame Engine, „local_workspace“, wenn SubKit Desktop die Engine auf diesem Gerät ausführt. Wird nur beim Start über SUBKIT_DEPLOYMENT_MODE gesetzt.",
  "settings.help.storage.backend":
    "Wo Dateien liegen: „s3“ nutzt den Objektspeicher unten, „filesystem“ einen Ordner auf diesem Gerät. Wird nur beim Start über OBJECT_STORAGE_BACKEND gesetzt.",
  "settings.help.storage.filesystem.root":
    "Der Ordner für Dateien, wenn das Backend „filesystem“ ist. Wird nur beim Start über OBJECT_STORAGE_ROOT gesetzt; der übergeordnete Ordner muss existieren.",
  "settings.help.egress.mode":
    "Ob Workflows Adressen im eigenen Netz erreichen dürfen: „strict“ sperrt private und lokale Hosts, „permissive“ erlaubt sie. Nicht gesetzt: je nach Umgebung.",
  "settings.help.connectors.local_servers":
    "Ob ein Konnektor seine eigene lokale Adresse erreichen darf, etwa localhost, 127.0.0.1, ::1 oder host.docker.internal: „allow“ erlaubt das in selbst betriebenen Workspaces, „deny“ sperrt es. Gehostete Workspaces bleiben immer gesperrt.",
  "settings.help.connectors.mcp.stdio":
    "Ob die Engine MCP-Server als lokale Befehle starten darf: „auto“ erlaubt das nur im lokalen Arbeitsbereich von SubKit Desktop, „on“ auf diesem Host, „off“ sperrt es. Eine Engine im Container lehnt „on“ ab. Jeder Befehl startet erst, wenn eine Person ihn erlaubt.",
  "settings.help.llm.api_key":
    "Schlüssel für den Hauptanbieter. Ein weiter unten beim Anbieter hinterlegter Schlüssel erfüllt denselben Zweck; einer von beiden genügt.",
  "settings.help.llm.context_1m":
    "Erlaubt unterstützten Modellen bis zu einer Million Tokens je Schritt. Lange Schritte kosten dann deutlich mehr.",
  "settings.help.llm.reasoning_effort":
    "Wie stark das Modell vor jedem Authoring-Schritt nachdenkt. Standard: tiefes Nachdenken nur bei Claude-Modellen, sobald ein Entwurf geprüft, gespeichert oder nachgebessert wird. none, low, medium oder high gilt für jede Authoring-Stufe bei OpenAI-Reasoning-Modellen und unterstützten Claude-Modellen; ein erzwungener Tool-Aufruf schaltet das Nachdenken bei Claude weiterhin ab. Mehr Stärke kostet mehr Ausgabe-Tokens.",
  "settings.help.llm.critic.enabled":
    "Lässt ein zweites Modell jeden Workflow-Entwurf prüfen, nachdem die automatischen Prüfungen bestanden sind. Findet mehr Fehler, kostet einen Aufruf je Entwurf.",
  "settings.help.llm.critic.max_consecutive_rejections":
    "Nach so vielen Ablehnungen in Folge entfällt die Prüfung, damit ein Entwurf nicht endlos kreist.",
  "settings.help.llm.critic.min_steps": "Entwürfe mit weniger Schritten überspringen die Prüfung.",
  "settings.help.llm.fallback_model":
    "Das Modell des Ersatzanbieters. Leer: dessen Standardmodell.",
  "settings.help.llm.fallback_provider":
    "Springt ein, wenn der Hauptanbieter ausfällt oder sein Kontingent erschöpft ist. Nicht gesetzt: kein Ersatz, ein Fehler beendet den Schritt.",
  "settings.help.llm.model":
    "Das Modell, das der Hauptanbieter verwendet. Leer: das Standardmodell des Anbieters.",
  "settings.help.llm.output_guard":
    "Was geschieht, wenn eine Antwort die Sicherheitsprüfung auslöst: „soft“ schreibt um und protokolliert, „hard“ bricht ab, „off“ prüft nicht. Im Betrieb nie „off“.",
  "settings.help.llm.allow_mock":
    "Erlaubt simulierte Antworten, wenn der KI-Testmodus ausgewählt ist.",
  "settings.help.llm.provider":
    "Der KI-Anbieter, den jedes Gespräch und jeder Entwurf zuerst nutzt. Sein Schlüssel muss weiter unten beim Anbieter hinterlegt sein.",
  "settings.help.llm.providers.ai_gateway.api_key":
    "Schlüssel für das KI-Gateway. Nur nötig, wenn das KI-Gateway Haupt-, Ersatz- oder Zusammenfassungsanbieter ist.",
  "settings.help.llm.providers.ai_gateway.model":
    "Modell, das das KI-Gateway verwendet, wenn der Anbieter gewählt ist. Leer: das oben gesetzte Modell.",
  "settings.help.llm.providers.anthropic.api_key":
    "Schlüssel für Anthropic. Nur nötig, wenn Anthropic Haupt-, Ersatz- oder Zusammenfassungsanbieter ist.",
  "settings.help.llm.providers.anthropic.base_url":
    "Nur für einen Proxy oder privaten Endpunkt vor Anthropic. Leer: die öffentliche Adresse des Anbieters.",
  "settings.help.llm.providers.anthropic.model":
    "Modell, das Anthropic verwendet, wenn der Anbieter gewählt ist. Leer: das oben gesetzte Modell.",
  "settings.help.llm.providers.azure.api_key":
    "Schlüssel für Azure OpenAI. Nur nötig, wenn Azure OpenAI Haupt-, Ersatz- oder Zusammenfassungsanbieter ist.",
  "settings.help.llm.providers.azure.api_version":
    "Die Azure-OpenAI-API-Version, die jede Anfrage mitschickt. Leer: der Standard des Clients.",
  "settings.help.llm.providers.azure.base_url":
    "Nur für einen Proxy oder privaten Endpunkt vor Azure OpenAI. Leer: die öffentliche Adresse des Anbieters.",
  "settings.help.llm.providers.azure.model":
    "Modell, das Azure OpenAI verwendet, wenn der Anbieter gewählt ist. Leer: das oben gesetzte Modell.",
  "settings.help.llm.providers.azure.resource_name":
    "Name deiner Azure-OpenAI-Ressource; daraus entsteht die Endpunkt-Adresse, solange keine Basisadresse gesetzt ist.",
  "settings.help.llm.providers.azure.use_deployment_based_urls":
    "Spricht das Modell über den Deployment-Namen in der Adresse an, wie ältere Azure-Deployments es erwarten.",
  "settings.help.llm.providers.bedrock.access_key_id":
    "AWS-Zugriffsschlüssel-ID mit Bedrock-Berechtigung. Gehört zum geheimen Zugriffsschlüssel.",
  "settings.help.llm.providers.bedrock.base_url":
    "Nur für einen Proxy oder privaten Endpunkt vor Amazon Bedrock. Leer: die öffentliche Adresse des Anbieters.",
  "settings.help.llm.providers.bedrock.model":
    "Modell, das Amazon Bedrock verwendet, wenn der Anbieter gewählt ist. Leer: das oben gesetzte Modell.",
  "settings.help.llm.providers.bedrock.region":
    "AWS-Region, in der die Bedrock-Modelle laufen, etwa eu-central-1.",
  "settings.help.llm.providers.bedrock.secret_access_key":
    "Der geheime Teil des AWS-Zugriffsschlüssels.",
  "settings.help.llm.providers.bedrock.session_token":
    "Nur für temporäre AWS-Zugangsdaten; dauerhafte Schlüssel brauchen keinen.",
  "settings.help.llm.providers.gemini.api_key":
    "Schlüssel für Gemini. Nur nötig, wenn Gemini Haupt-, Ersatz- oder Zusammenfassungsanbieter ist.",
  "settings.help.llm.providers.gemini.base_url":
    "Nur für einen Proxy oder privaten Endpunkt vor Gemini. Leer: die öffentliche Adresse des Anbieters.",
  "settings.help.llm.providers.gemini.model":
    "Modell, das Gemini verwendet, wenn der Anbieter gewählt ist. Leer: das oben gesetzte Modell.",
  "settings.help.llm.providers.openai.api_key":
    "Schlüssel für OpenAI. Nur nötig, wenn OpenAI Haupt-, Ersatz- oder Zusammenfassungsanbieter ist.",
  "settings.help.llm.providers.openai.base_url":
    "Nur für einen Proxy oder privaten Endpunkt vor OpenAI. Leer: die öffentliche Adresse des Anbieters.",
  "settings.help.llm.providers.openai.model":
    "Modell, das OpenAI verwendet, wenn der Anbieter gewählt ist. Leer: das oben gesetzte Modell.",
  "settings.help.llm.providers.vertex.api_key":
    "Schlüssel für Google Vertex AI. Nur nötig, wenn Google Vertex AI Haupt-, Ersatz- oder Zusammenfassungsanbieter ist.",
  "settings.help.llm.providers.vertex.client_email":
    "E-Mail des Dienstkontos; mit dessen privatem Schlüssel eine Alternative zum API-Schlüssel.",
  "settings.help.llm.providers.vertex.google_application_credentials":
    "Pfad zu einer Dienstkonto-Schlüsseldatei auf dem Rechner der Engine, statt E-Mail und Schlüssel.",
  "settings.help.llm.providers.vertex.location":
    "Google-Cloud-Region für Vertex AI, etwa europe-west4.",
  "settings.help.llm.providers.vertex.model":
    "Modell, das Google Vertex AI verwendet, wenn der Anbieter gewählt ist. Leer: das oben gesetzte Modell.",
  "settings.help.llm.providers.vertex.private_key":
    "Privater Schlüssel des oben genannten Dienstkontos.",
  "settings.help.llm.providers.vertex.project":
    "Google-Cloud-Projekt, in dem die Vertex-AI-Modelle laufen.",
  "settings.help.llm.suggestion_model":
    "Kleines Modell, das nach einer Antwort nächste Fragen vorschlägt. Es läuft oft; ein günstiges Modell hält die Kosten niedrig.",
  "settings.help.llm.summarize_model":
    "Modell für Zusammenfassungen. Meist genügt ein kleines, günstiges Modell.",
  "settings.help.llm.result_question_check":
    "Lässt das Modell jede Frage eines Aufgaben-Runs prüfen, die der wörtliche Vergleich durchlässt, und hält sie zurück, wenn sie mit anderen Worten nach dem Ergebnis fragt. Kostet einen Aufruf je Frage; schlägt der Aufruf fehl, kommt die Frage durch.",
  "settings.help.llm.summarize_provider":
    "Anbieter für Zusammenfassungen langer Gespräche. Nicht gesetzt: der Hauptanbieter.",
  "settings.help.llm.transcription_provider":
    "Wer Diktate in Text umwandelt. Auto nutzt einen eingerichteten OpenAI-, Azure- oder Gemini-Schlüssel und sonst das Sprachmodell auf diesem Server; aus blendet das Mikrofon aus.",
  "settings.help.llm.transcription_model":
    "Spracherkennungsmodell dieses Anbieters. Leer nutzt seine Voreinstellung.",
  "settings.help.llm.web_search":
    "Erlaubt dem Assistenten bei Anthropic-Modellen die Websuche. Jede Suche berechnet der Anbieter.",
  "settings.help.notifications.inbox.retention_days":
    "Wie lange eine erledigte Postfach-Aufgabe aufbewahrt wird, bevor sie gelöscht wird.",
  "settings.help.notifications.push.enabled":
    "Schickt eine Desktop-Mitteilung, wenn ein langer Run in subkit fertig ist.",
  "settings.help.notifications.push.quietHoursEnd": "Ende der Ruhezeit, als HH:MM.",
  "settings.help.notifications.push.quietHoursStart":
    "Beginn der Ruhezeit, als HH:MM. Leer: keine Ruhezeit.",
  "settings.help.notifications.push.thresholdSec": "Nur Runs, die länger dauern, melden sich.",
  "settings.help.platform.googlechat.audience":
    "Empfänger, für den Google Chat seine Anfragen signiert; sie werden dagegen geprüft. Wird beim Start gelesen: wirkt nach einem Neustart.",
  "settings.help.platform.googlechat.client_email":
    "E-Mail des Dienstkontos, mit dem die Chat-App antwortet. Wird beim Start gelesen: wirkt nach einem Neustart.",
  "settings.help.platform.googlechat.private_key":
    "Privater Schlüssel dieses Dienstkontos. Wird beim Start gelesen: wirkt nach einem Neustart.",
  "settings.help.platform.googlechat.project_id":
    "Google-Cloud-Projekt deiner Chat-App. Wird beim Start gelesen: wirkt nach einem Neustart.",
  "settings.help.platform.slack.client_id":
    "Client-ID deiner Slack-App. Wird beim Start gelesen: wirkt nach einem Neustart.",
  "settings.help.platform.slack.client_secret":
    "Client-Secret deiner Slack-App. Wird beim Start gelesen: wirkt nach einem Neustart.",
  "settings.help.platform.slack.signing_secret":
    "Prüft, dass eingehende Slack-Anfragen wirklich von Slack stammen. Wird beim Start gelesen: wirkt nach einem Neustart.",
  "settings.help.tokens.currency":
    "Währung der Preise darunter. Die eingebaute Preisliste ist in USD und gilt nur, solange hier USD steht.",
  "settings.help.tokens.prices":
    "Eigene Preise je Million Tokens und Modell. Ein Eintrag ersetzt den eingebauten Preis; ein Modell ohne beides erscheint als „ohne Preis“.",
};
