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

__chatcli_precmd() {
  local ret=$?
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

# Runs last in PROMPT_COMMAND: from here on, the next DEBUG trap is a command.
__chatcli_prompt_ready() {
  local ret=$?
  __chatcli_at_prompt=1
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
    # A PROMPT_COMMAND that ends in ';' would leave an empty command behind.
    __chatcli_pc=${PROMPT_COMMAND-}
    __chatcli_pc=${__chatcli_pc%"${__chatcli_pc##*[![:space:];]}"}
    PROMPT_COMMAND="__chatcli_precmd${__chatcli_pc:+;$__chatcli_pc};__chatcli_prompt_ready"
    unset __chatcli_pc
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
