# chatcli-plugin: the terminal points ZDOTDIR here so that the integration is
# loaded without touching the user's files. Each startup file hands over to the
# user's own file of the same name, with ZDOTDIR pointing at their directory.
if [[ -f ${CHATCLI_HYPER_USER_ZDOTDIR:-$HOME}/.zshenv ]]; then
  CHATCLI_HYPER_ZDOTDIR=$ZDOTDIR
  ZDOTDIR=${CHATCLI_HYPER_USER_ZDOTDIR:-$HOME}
  . "$ZDOTDIR/.zshenv"
  # The user's .zshenv may relocate the rest of their startup files.
  if [[ $ZDOTDIR != "${CHATCLI_HYPER_USER_ZDOTDIR:-$HOME}" ]]; then
    CHATCLI_HYPER_USER_ZDOTDIR=$ZDOTDIR
    CHATCLI_HYPER_ZDOTDIR_WAS_SET=1
  fi
  ZDOTDIR=$CHATCLI_HYPER_ZDOTDIR
  unset CHATCLI_HYPER_ZDOTDIR
fi
