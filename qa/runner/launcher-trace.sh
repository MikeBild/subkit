# The runner loads this file into every launcher through BASH_ENV.
if [[ -n ${QA_LAUNCHER_TRACE:-} ]]; then
  _qa_launcher_trace() {
    [[ $- == *e* ]] || return 0
    if grep -qs "^$$ " "$QA_LAUNCHER_TRACE"; then return 0; fi
    printf '%s %s:%s: %s exited %s\n' "$$" "${2##*/}" "$3" "${4//$'\n'/ }" "$1" >> "$QA_LAUNCHER_TRACE"
  }
  set -E
  trap '_qa_launcher_trace "$?" "${BASH_SOURCE[0]:-$0}" "$LINENO" "$BASH_COMMAND"' ERR
fi
