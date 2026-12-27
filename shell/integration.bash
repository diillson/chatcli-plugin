# chatcli-plugin shell integration for bash.
#
# Passed to bash as --init-file, which replaces the usual startup files, so
# this script first loads the ones bash would have read and then installs the
# hooks. Command boundaries reach the terminal as private OSC 7773 sequences
# carrying a per-session nonce (see integration.zsh).

if [ -n "${CHATCLI_HYPER_LOGIN-}" ]; then
  [ -r /etc/profile ] && . /etc/profile
  if [ -r "$HOME/.bash_profile" ]; then
    . "$HOME/.bash_profile"
  elif [ -r "$HOME/.bash_login" ]; then
    . "$HOME/.bash_login"
  elif [ -r "$HOME/.profile" ]; then
    . "$HOME/.profile"
  fi
else
  [ -r "$HOME/.bashrc" ] && . "$HOME/.bashrc"
fi
unset CHATCLI_HYPER_LOGIN

case $- in
  *i*) ;;
  *) return 0 ;;
esac
[ -n "${__chatcli_nonce-}" ] && return 0
[ -n "${CHATCLI_HYPER_NONCE-}" ] || return 0

__chatcli_nonce=$CHATCLI_HYPER_NONCE
__chatcli_nl_prefix=${CHATCLI_HYPER_NL_PREFIX-}
__chatcli_running=
__chatcli_announced=
__chatcli_at_prompt=
unset CHATCLI_HYPER_NONCE CHATCLI_HYPER_NL_PREFIX

# Escapes free text for an OSC payload; the result is left in REPLY.
__chatcli_escape() {
  local s=$1
  s=${s//\\/\\\\}
  s=${s//$'\e'/\\e}
  s=${s//$'\a'/\\a}
  s=${s//$'\n'/\\n}
  s=${s//$'\r'/\\r}
  s=${s//[[:cntrl:]]/}
  REPLY=${s:0:8192}
}

__chatcli_emit() {
  builtin printf '\e]7773;%s;%s;%s\a' "$1" "$__chatcli_nonce" "${2-}"
}

# Text of the command about to run, left in REPLY. History has the full line;
# when the line was not recorded (HISTCONTROL) the entry number does not move
# and the simple command bash is about to execute is used instead.
__chatcli_history_number=
__chatcli_last_command() {
  local line number
  line=$(HISTTIMEFORMAT='' builtin history 1)
  line=${line#"${line%%[![:space:]]*}"}
  number=${line%%[[:space:]]*}
  if [ "$number" = "$__chatcli_history_number" ]; then
    REPLY=${1-}
    return 0
  fi
  __chatcli_history_number=$number
  line=${line#*[[:space:]]}
  REPLY=${line#"${line%%[![:space:]]*}"}
}

__chatcli_preexec() {
  __chatcli_running=1
  __chatcli_escape "${1-}"
  __chatcli_emit cmd "$REPLY"
  __chatcli_emit C
}

# Keeps the hooks around everything else in PROMPT_COMMAND: __chatcli_precmd
# first, __chatcli_prompt_ready last. Other startup scripts extend the variable
# whenever they like (systemd's shell integration does, from /etc/profile.d),
# and from bash 5.1 on it may be an array.
__chatcli_arrange() {
  local entry kept
  case $(declare -p PROMPT_COMMAND 2>/dev/null) in
    'declare -a'*)
      if [ "${#PROMPT_COMMAND[@]}" -ge 2 ] && [ "${PROMPT_COMMAND[0]}" = __chatcli_precmd ] &&
        [ "${PROMPT_COMMAND[@]: -1}" = __chatcli_prompt_ready ]; then
        return
      fi
      kept=()
      for entry in "${PROMPT_COMMAND[@]}"; do
        __chatcli_strip_hooks "$entry"
        [ -n "$REPLY" ] && kept+=("$REPLY")
      done
      PROMPT_COMMAND=(__chatcli_precmd "${kept[@]}" __chatcli_prompt_ready)
      ;;
    *)
      case ${PROMPT_COMMAND-} in
        __chatcli_precmd*__chatcli_prompt_ready) return ;;
      esac
      __chatcli_strip_hooks "${PROMPT_COMMAND-}"
      PROMPT_COMMAND="__chatcli_precmd${REPLY:+;$REPLY};__chatcli_prompt_ready"
      ;;
  esac
}

# REPLY: a PROMPT_COMMAND entry without our hooks and without the separators
# left at its ends (a trailing ';' would leave an empty command behind).
__chatcli_strip_hooks() {
  REPLY=$1
  # Each hook goes with the separator that joined it to its neighbor.
  REPLY=${REPLY//__chatcli_precmd;/}
  REPLY=${REPLY//;__chatcli_prompt_ready/}
  REPLY=${REPLY//__chatcli_precmd/}
  REPLY=${REPLY//__chatcli_prompt_ready/}
  REPLY=${REPLY#"${REPLY%%[![:space:];]*}"}
  REPLY=${REPLY%"${REPLY##*[![:space:];]}"}
}

__chatcli_precmd() {
  local ret=$?
  # What follows in PROMPT_COMMAND is the prompt's business, not a command.
  __chatcli_at_prompt=
  [ -n "$__chatcli_own_trap" ] && __chatcli_arrange
  if [ -z "$__chatcli_announced" ]; then
    __chatcli_announced=1
    __chatcli_emit init "bash $BASH_VERSION"
  fi
  if [ -n "$__chatcli_running" ]; then
    __chatcli_running=
    __chatcli_emit D "$ret"
  fi
  __chatcli_escape "$PWD"
  __chatcli_emit cwd "$REPLY"
  __chatcli_emit A
  return "$ret"
}

# The next DEBUG trap is a command only once the prompt itself has been
# drawn: PS1 is expanded after everything in PROMPT_COMMAND has run, whatever
# order other scripts left it in, so the flag is raised from there. This hook
# only makes sure the mark is still in PS1, which themes like to rebuild.
__chatcli_arm=()
__chatcli_ps1_mark='${__chatcli_arm[__chatcli_at_prompt=1]-}'
__chatcli_prompt_ready() {
  local ret=$?
  if shopt -q promptvars; then
    case $PS1 in
      *"$__chatcli_ps1_mark"*) ;;
      *) PS1=$PS1$__chatcli_ps1_mark ;;
    esac
  else
    # Prompts are not expanded in this shell: the last hook is the best signal.
    __chatcli_at_prompt=1
  fi
  return "$ret"
}

if [ -n "${bash_preexec_imported-}${__bp_imported-}" ]; then
  # bash-preexec owns the DEBUG trap: register through it.
  __chatcli_bp_preexec() { __chatcli_preexec "$1"; }
  preexec_functions+=(__chatcli_bp_preexec)
  precmd_functions+=(__chatcli_precmd)
else
  # The first DEBUG trap after a prompt is the command about to run; the ones
  # fired by completion and by the prompt hook itself are skipped.
  __chatcli_debug() {
    [ -n "${COMP_LINE-}" ] && return 0
    [ -z "$__chatcli_at_prompt" ] && return 0
    case $BASH_COMMAND in
      __chatcli_*) return 0 ;;
    esac
    __chatcli_at_prompt=
    __chatcli_last_command "$BASH_COMMAND"
    __chatcli_preexec "$REPLY"
  }
  if [ -z "$(trap -p DEBUG)" ]; then
    trap '__chatcli_debug' DEBUG
    __chatcli_own_trap=1
    __chatcli_arrange
  fi
fi

# A prompt line that starts with the prefix is a request in plain language
# (bash 4 or newer: older versions cannot read the line from a key binding).
if [ -n "$__chatcli_nl_prefix" ] && [ "${BASH_VERSINFO[0]}" -ge 4 ]; then
  __chatcli_nl_check() {
    case $READLINE_LINE in
      "$__chatcli_nl_prefix"?*)
        __chatcli_escape "${READLINE_LINE#"$__chatcli_nl_prefix"}"
        __chatcli_emit nl "$REPLY"
        READLINE_LINE=
        READLINE_POINT=0
        ;;
    esac
  }
  bind -x '"\C-x\C-]1": __chatcli_nl_check'
  bind '"\C-x\C-]2": accept-line'
  bind '"\C-m": "\C-x\C-]1\C-x\C-]2"'
fi
