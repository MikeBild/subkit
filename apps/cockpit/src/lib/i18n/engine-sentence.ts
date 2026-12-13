export const engineSentenceEn = {
  "engine.hold.execution_authority_required":
    "No approval covers the current version, so automatic starts wait. Review and approve the workflow to start them again. Nothing has run since the hold.",
  "engine.hold.execution_authority_expired":
    "The approval has expired, so automatic starts wait. Renew the approval to start them again. Nothing has run since the hold.",
  "engine.hold.execution_authority_exhausted":
    "The approved number of runs is used up, so automatic starts wait. Renew the approval to start them again. Nothing has run since the hold.",
  "engine.hold.execution_authority_revoked":
    "The approval was revoked, so automatic starts wait. Approve the workflow again to start them. Nothing has run since the hold.",
  "engine.hold.execution_authority_changed":
    "The workflow changed since it was approved, so automatic starts wait. Review and approve the new version to start them again. Nothing has run since the hold.",
  "engine.hold.input_required":
    "The schedule has no input for a required field, so scheduled runs wait. Add the missing input to start them again.",
  "engine.class.auth_failed":
    "The connected service rejected the sign-in. Reconnect the connector, then run again. Nothing was changed by this step.",
  "engine.class.authority_mismatch":
    "The approval no longer covers what this run would do. Review and renew the approval, then run again.",
  "engine.class.connector_missing":
    "A connector this run needs does not exist in this environment. Add it, then run again.",
  "engine.class.connector_unavailable":
    "A connector this run needs is disabled or has no usable credential. Reconnect or enable it, then run again.",
  "engine.class.budget_exhausted":
    "The token allowance is used up. Raise the limit or wait for the month to roll over.",
  "engine.class.rate_limited":
    "The service’s rate limit stopped this run. Retry after the limit resets.",
  "engine.class.timeout": "A step took longer than its time limit. Retry, or raise the limit.",
  "engine.class.placeholder_unresolved":
    "A step referred to a value that was not available. Check the workflow’s inputs and earlier steps.",
  "engine.class.schema_mismatch":
    "The service answered in an unexpected shape. Check the step’s data selector against the response.",
  "engine.class.incomplete_read":
    "The run stopped before every page was read, so its result would be incomplete.",
  "engine.class.payload_invalid":
    "The message a step built is malformed and was not sent. Fix how the step builds it; the approval still fits.",
  "engine.code.output_transform_failed":
    "The workflow could not prepare its final result. Check the output expression against the last step’s result.",
  "engine.code.sensitive_execution_failure":
    "This run works with protected data, so the engine shows only the kind of failure, never the data. The run view names the failing step.",
  "engine.code.graphql_pagination_incomplete":
    "The pages of a GraphQL query are incomplete. Check pageInfo, totalCount, the cursors and the configured limits, then retry.",
  "engine.code.graphql_pagination_not_read_only":
    "Paging by cursor needs a read-only GraphQL query. Remove the mutations from this step.",
  "engine.code.data_selector_error":
    "The data selector of a step failed. Check its expression against the shape of the connector’s answer, then retry.",
  "engine.code.pagination_limit_reached":
    "Paging reached its configured limit of pages, items or size before the endpoint ended. Raise the limit or narrow the request.",
  "engine.code.pagination_link_foreign":
    "The link to the next page pointed to another host. Nothing was sent there; check the endpoint, then retry.",
  "engine.code.pagination_link_unsupported":
    "The link to the next page changed the request beyond the declared paging parameters. Check link_params, then retry.",
  "engine.code.pagination_link_loop":
    "The link to the next page repeated an earlier page. Check the endpoint’s paging, then retry.",
  "engine.code.pagination_duplicate_page":
    "A page repeated an earlier page, so paging stopped. The result of this step may be incomplete.",
  "engine.code.pagination_cursor_repeated":
    "The cursor for the next page repeated an earlier one. Check the cursor path, then retry.",
  "engine.code.pagination_stop_when_failed":
    "The stop_when check of the paging failed or did not answer true or false. Fix it, then retry.",
  "engine.code.pagination_short_page":
    "The server returned fewer items than requested although more pages exist. Lower page_size to the service’s maximum.",
  "engine.code.upstream_rate_limited":
    "The service’s rate limit does not reset before the deadline of the step or workflow. Retry after the limit resets.",
  "engine.code.graphql_endpoint_invalid":
    "The GraphQL address must be a fixed path ending in /graphql on the connector’s own host, for example /graphql.",
  "engine.code.graphql_path_required":
    "A GraphQL step on an HTTP connector needs a fixed path such as /graphql.",
  "engine.code.pagination_truncated":
    "Paging stopped at its configured limit, so the result of this step is incomplete.",
  "engine.code.skipped_dependency_held":
    "This step was skipped because an earlier writing step was held in the trial run.",
  "engine.code.skipped":
    "This step was skipped by the workflow’s control flow or after an earlier step failed.",
  "engine.code.caller_saved_workflow_required":
    "This caller can run only a saved workflow version, not a draft.",
  "engine.code.model_output_truncated":
    "The model’s answer hit the step’s output limit (max_output_tokens) before it was complete. Raise max_output_tokens on the model step or ask for a shorter answer, then run again.",
  "engine.code.model_output_invalid":
    "The model’s answer does not have the shape the step expects (output_schema). The run view names the fields that did not match; adjust the prompt or output_schema, then run again.",
  "engine.code.model_output_schema_invalid":
    "The model step’s output_schema cannot be used to check answers. Fix it, then run again.",
  "engine.code.model_provider_error":
    "The AI provider could not complete the model call. The run view names the kind of provider error; retry, or check the AI connection under Settings › AI & models.",
  "engine.code.model_declined":
    "The model declined the task because the prompt or the data did not give it what it needed. Check the prompt and the data handed to the step, then run again.",
  "engine.code.model_step_timeout":
    "The model step took longer than its timeout_ms. Raise timeout_ms or ask for a shorter answer, then run again.",
  "engine.code.engine_stopped_during_write":
    "SubKit stopped while this step was sending a change. The change may have arrived. Check the target before you run again.",
  "engine.code.mcp_transport_during_write":
    "The connection failed while sending a change. Check the target before running the step again.",
  "engine.code.mcp_timeout_during_write":
    "The tool did not answer in time while this step was sending a change. The change may have arrived. Check the target before you run again.",
  "engine.code.execution_authority_required":
    "No approval covers this run. Review and approve the workflow, then run again. Nothing was sent by this step.",
  "engine.code.execution_authority_expired":
    "The approval for this workflow has expired. Renew the approval, then run again. Nothing was sent by this step.",
  "engine.code.execution_authority_exhausted":
    "The approved number of runs is used up. Renew the approval, then run again. Nothing was sent by this step.",
  "engine.code.execution_authority_revoked":
    "The approval for this workflow was revoked. Approve the workflow again, then run again. Nothing was sent by this step.",
  "engine.code.execution_authority_changed":
    "This run would do something its approval does not cover. Review what changed and approve it, then run again. Nothing was sent by this step.",
} as const;

export const engineSentenceDe: Record<keyof typeof engineSentenceEn, string> = {
  "engine.hold.execution_authority_required":
    "Für die aktuelle Version gibt es keine Freigabe, deshalb warten automatische Starts. Prüfe den Workflow und gib ihn frei, dann laufen sie wieder. Seit dem Anhalten ist nichts gelaufen.",
  "engine.hold.execution_authority_expired":
    "Die Freigabe ist abgelaufen, deshalb warten automatische Starts. Erneuere die Freigabe, dann laufen sie wieder. Seit dem Anhalten ist nichts gelaufen.",
  "engine.hold.execution_authority_exhausted":
    "Die freigegebene Anzahl an Runs ist aufgebraucht, deshalb warten automatische Starts. Erneuere die Freigabe, dann laufen sie wieder. Seit dem Anhalten ist nichts gelaufen.",
  "engine.hold.execution_authority_revoked":
    "Die Freigabe wurde widerrufen, deshalb warten automatische Starts. Gib den Workflow erneut frei, dann laufen sie wieder. Seit dem Anhalten ist nichts gelaufen.",
  "engine.hold.execution_authority_changed":
    "Der Workflow wurde seit der Freigabe geändert, deshalb warten automatische Starts. Prüfe die neue Version und gib sie frei, dann laufen sie wieder. Seit dem Anhalten ist nichts gelaufen.",
  "engine.hold.input_required":
    "Dem Zeitplan fehlt die Eingabe für ein Pflichtfeld, deshalb warten die geplanten Runs. Trag die fehlende Eingabe nach, dann laufen sie wieder.",
  "engine.class.auth_failed":
    "Der verbundene Dienst hat die Anmeldung abgelehnt. Verbinde den Konnektor neu und starte den Run noch einmal. Dieser Schritt hat nichts verändert.",
  "engine.class.authority_mismatch":
    "Die Freigabe deckt nicht mehr ab, was dieser Run tun würde. Prüfe und erneuere die Freigabe und starte den Run noch einmal.",
  "engine.class.connector_missing":
    "Ein Konnektor, den dieser Run braucht, fehlt in dieser Umgebung. Leg ihn an und starte den Run noch einmal.",
  "engine.class.connector_unavailable":
    "Ein Konnektor, den dieser Run braucht, ist ausgeschaltet oder hat keine nutzbaren Zugangsdaten. Verbinde ihn neu oder schalte ihn ein und starte den Run noch einmal.",
  "engine.class.budget_exhausted":
    "Das Token-Kontingent ist aufgebraucht. Erhöhe das Limit oder warte auf den nächsten Monat.",
  "engine.class.rate_limited":
    "Das Anfragelimit des Dienstes hat diesen Run gestoppt. Versuch es noch einmal, sobald das Limit zurückgesetzt ist.",
  "engine.class.timeout":
    "Ein Schritt hat länger gebraucht als sein Zeitlimit. Versuch es noch einmal oder erhöhe das Limit.",
  "engine.class.placeholder_unresolved":
    "Ein Schritt hat sich auf einen Wert bezogen, den es nicht gab. Prüfe die Eingaben des Workflows und die früheren Schritte.",
  "engine.class.schema_mismatch":
    "Der Dienst hat in einer unerwarteten Form geantwortet. Prüfe die Datenauswahl des Schritts gegen die Antwort.",
  "engine.class.incomplete_read":
    "Der Run hat gestoppt, bevor alle Seiten gelesen waren. Sein Ergebnis wäre unvollständig.",
  "engine.class.payload_invalid":
    "Die Nachricht, die ein Schritt gebaut hat, ist fehlerhaft und wurde nicht gesendet. Korrigiere, wie der Schritt sie baut; die Freigabe passt weiterhin.",
  "engine.code.output_transform_failed":
    "Der Workflow konnte das Endergebnis nicht aufbereiten. Prüfe, ob der Ausgabeausdruck zum Ergebnis des letzten Schritts passt.",
  "engine.code.sensitive_execution_failure":
    "Dieser Run arbeitet mit geschützten Daten, deshalb zeigt die Engine nur die Art des Fehlers, nie die Daten. Die Run-Ansicht nennt den fehlgeschlagenen Schritt.",
  "engine.code.graphql_pagination_incomplete":
    "Die Seiten einer GraphQL-Abfrage sind unvollständig. Prüfe pageInfo, totalCount, die Cursor und die eingestellten Limits und versuch es noch einmal.",
  "engine.code.graphql_pagination_not_read_only":
    "Blättern per Cursor braucht eine GraphQL-Abfrage, die nur liest. Entferne die Mutationen aus diesem Schritt.",
  "engine.code.data_selector_error":
    "Die Datenauswahl eines Schritts ist fehlgeschlagen. Prüfe ihren Ausdruck gegen die Form der Konnektor-Antwort und versuch es noch einmal.",
  "engine.code.pagination_limit_reached":
    "Das Blättern hat sein eingestelltes Limit für Seiten, Einträge oder Größe erreicht, bevor der Endpunkt zu Ende war. Erhöhe das Limit oder grenze die Anfrage ein.",
  "engine.code.pagination_link_foreign":
    "Der Link zur nächsten Seite zeigte auf einen anderen Host. Dorthin wurde nichts gesendet; prüfe den Endpunkt und versuch es noch einmal.",
  "engine.code.pagination_link_unsupported":
    "Der Link zur nächsten Seite hat die Anfrage über die angegebenen Blätter-Parameter hinaus verändert. Prüfe link_params und versuch es noch einmal.",
  "engine.code.pagination_link_loop":
    "Der Link zur nächsten Seite hat eine frühere Seite wiederholt. Prüfe das Blättern des Endpunkts und versuch es noch einmal.",
  "engine.code.pagination_duplicate_page":
    "Eine Seite hat eine frühere Seite wiederholt, deshalb wurde das Blättern gestoppt. Das Ergebnis dieses Schritts ist vielleicht unvollständig.",
  "engine.code.pagination_cursor_repeated":
    "Der Cursor für die nächste Seite hat einen früheren wiederholt. Prüfe den Cursor-Pfad und versuch es noch einmal.",
  "engine.code.pagination_stop_when_failed":
    "Die stop_when-Prüfung des Blätterns ist fehlgeschlagen oder hat nicht true oder false geliefert. Korrigiere sie und versuch es noch einmal.",
  "engine.code.pagination_short_page":
    "Der Server hat weniger Einträge geliefert als angefragt, obwohl es weitere Seiten gibt. Senke page_size auf das Maximum des Dienstes.",
  "engine.code.upstream_rate_limited":
    "Das Anfragelimit des Dienstes wird nicht vor der Frist des Schritts oder des Workflows zurückgesetzt. Versuch es noch einmal, sobald das Limit zurückgesetzt ist.",
  "engine.code.graphql_endpoint_invalid":
    "Die GraphQL-Adresse muss ein fester Pfad auf dem eigenen Host des Konnektors sein, der auf /graphql endet, zum Beispiel /graphql.",
  "engine.code.graphql_path_required":
    "Ein GraphQL-Schritt auf einem HTTP-Konnektor braucht einen festen Pfad wie /graphql.",
  "engine.code.pagination_truncated":
    "Das Blättern hat an seinem eingestellten Limit gestoppt, das Ergebnis dieses Schritts ist deshalb unvollständig.",
  "engine.code.skipped_dependency_held":
    "Dieser Schritt wurde übersprungen, weil ein früherer schreibender Schritt im Probe-Run angehalten wurde.",
  "engine.code.skipped":
    "Dieser Schritt wurde durch den Ablauf des Workflows oder nach einem fehlgeschlagenen früheren Schritt übersprungen.",
  "engine.code.caller_saved_workflow_required":
    "Dieser Aufrufer kann nur eine gespeicherte Workflow-Version ausführen, keinen Entwurf.",
  "engine.code.model_output_truncated":
    "Die Antwort des Modells hat das Ausgabelimit des Schritts (max_output_tokens) erreicht, bevor sie vollständig war. Erhöhe max_output_tokens im Model-Step oder bitte um eine kürzere Antwort und starte den Run noch einmal.",
  "engine.code.model_output_invalid":
    "Die Antwort des Modells hat nicht die Form, die der Schritt erwartet (output_schema). Die Run-Ansicht nennt die Felder, die nicht gepasst haben; passe den Prompt oder output_schema an und starte den Run noch einmal.",
  "engine.code.model_output_schema_invalid":
    "Mit dem output_schema des Model-Steps lassen sich keine Antworten prüfen. Korrigiere es und starte den Run noch einmal.",
  "engine.code.model_provider_error":
    "Der KI-Anbieter konnte den Modellaufruf nicht abschließen. Die Run-Ansicht nennt die Art des Anbieterfehlers; versuch es noch einmal oder prüfe die KI-Verbindung unter Einstellungen › KI & Modelle.",
  "engine.code.model_declined":
    "Das Modell hat die Aufgabe abgelehnt, weil Prompt oder Daten ihm nicht gegeben haben, was es braucht. Prüfe den Prompt und die Daten für den Schritt und starte den Run noch einmal.",
  "engine.code.model_step_timeout":
    "Der Model-Step hat länger gedauert als sein timeout_ms. Erhöhe timeout_ms oder bitte um eine kürzere Antwort und starte den Run noch einmal.",
  "engine.code.engine_stopped_during_write":
    "SubKit wurde beendet, während dieser Schritt eine Änderung gesendet hat. Die Änderung ist vielleicht angekommen. Prüf das Ziel, bevor du den Run noch einmal startest.",
  "engine.code.mcp_transport_during_write":
    "Beim Senden einer Änderung ist die Verbindung abgebrochen. Prüfe das Ziel, bevor du den Schritt erneut startest.",
  "engine.code.mcp_timeout_during_write":
    "Das Tool hat nicht rechtzeitig geantwortet, während dieser Schritt eine Änderung gesendet hat. Die Änderung ist vielleicht angekommen. Prüf das Ziel, bevor du den Run noch einmal startest.",
  "engine.code.execution_authority_required":
    "Für diesen Run gibt es keine Freigabe. Prüfe den Workflow und gib ihn frei, dann starte den Run noch einmal. Dieser Schritt hat nichts gesendet.",
  "engine.code.execution_authority_expired":
    "Die Freigabe für diesen Workflow ist abgelaufen. Erneuere die Freigabe, dann starte den Run noch einmal. Dieser Schritt hat nichts gesendet.",
  "engine.code.execution_authority_exhausted":
    "Die freigegebene Anzahl an Runs ist aufgebraucht. Erneuere die Freigabe, dann starte den Run noch einmal. Dieser Schritt hat nichts gesendet.",
  "engine.code.execution_authority_revoked":
    "Die Freigabe für diesen Workflow wurde widerrufen. Gib den Workflow erneut frei, dann starte den Run noch einmal. Dieser Schritt hat nichts gesendet.",
  "engine.code.execution_authority_changed":
    "Dieser Run würde etwas tun, das seine Freigabe nicht abdeckt. Prüfe, was sich geändert hat, und gib es frei, dann starte den Run noch einmal. Dieser Schritt hat nichts gesendet.",
};
