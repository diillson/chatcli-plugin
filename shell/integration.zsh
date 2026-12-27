# chatcli-plugin shell integration for zsh.
#
# Marks command boundaries for the terminal with private OSC 7773 sequences,
# each one carrying a per-session nonce so that a program printing arbitrary
# bytes cannot forge them. Sourced by shell/zsh/.zshrc after the user's own
# startup files.

[[ -o interactive ]] || return 0
[[ -n ${__chatcli_nonce-} ]] && return 0
[[ -n ${CHATCLI_HYPER_NONCE-} ]] || return 0

typeset -g __chatcli_nonce=$CHATCLI_HYPER_NONCE
typeset -g __chatcli_nl_prefix=${CHATCLI_HYPER_NL_PREFIX-}
typeset -g __chatcli_running=
typeset -g __chatcli_announced=
unset CHATCLI_HYPER_NONCE CHATCLI_HYPER_NL_PREFIX

# Escapes free text for an OSC payload: backslash, ESC, BEL, CR and LF become
# two-character escapes, any other control character is dropped.
__chatcli_escape() {
  emulate -L zsh
  local s=$1
  s=${s//\\/\\\\}
  s=${s//$'\e'/\\e}
  s=${s//$'\a'/\\a}
  s=${s//$'\n'/\\n}
  s=${s//$'\r'/\\r}
  s=${s//[[:cntrl:]]/}
  REPLY=${s[1,8192]}
}

__chatcli_emit() {
  builtin printf '\e]7773;%s;%s;%s\a' "$1" "$__chatcli_nonce" "${2-}"
}

__chatcli_precmd() {
  local ret=$?
  if [[ -z $__chatcli_announced ]]; then
    __chatcli_announced=1
    __chatcli_emit init "zsh $ZSH_VERSION"
  fi
  if [[ -n $__chatcli_running ]]; then
    __chatcli_running=
    __chatcli_emit D "$ret"
  fi
  __chatcli_escape "$PWD"
  __chatcli_emit cwd "$REPLY"
  __chatcli_emit A
}

__chatcli_preexec() {
  __chatcli_running=1
  __chatcli_escape "$1"
  __chatcli_emit cmd "$REPLY"
  __chatcli_emit C
}

autoload -Uz add-zsh-hook
add-zsh-hook precmd __chatcli_precmd
add-zsh-hook preexec __chatcli_preexec

# A prompt line that starts with the prefix is a request in plain language:
# it goes to the terminal instead of the shell, and the generated command
# comes back typed at the prompt for review.
if [[ -n $__chatcli_nl_prefix ]]; then
  __chatcli_accept_line() {
    if [[ $CONTEXT == start && $BUFFER == "$__chatcli_nl_prefix"?* && $BUFFER != *$'\n'* ]]; then
      __chatcli_escape "${BUFFER#"$__chatcli_nl_prefix"}"
      __chatcli_emit nl "$REPLY"
      BUFFER=
      return 0
    fi
    zle __chatcli_orig_accept_line
  }
  zle -A accept-line __chatcli_orig_accept_line
  zle -N accept-line __chatcli_accept_line
fi
