# chatcli-plugin: see .zshenv. This is the last file that needs the redirect:
# ZDOTDIR goes back to the user's value here, so .zlogin, nested shells and
# tools that read ZDOTDIR all see the real one.
CHATCLI_HYPER_ZDOTDIR=$ZDOTDIR

# /etc/zshrc derives HISTFILE from ZDOTDIR before this file runs.
if [[ ${HISTFILE-} == "$CHATCLI_HYPER_ZDOTDIR"/* ]]; then
  HISTFILE=${CHATCLI_HYPER_USER_ZDOTDIR:-$HOME}/${HISTFILE:t}
fi

ZDOTDIR=${CHATCLI_HYPER_USER_ZDOTDIR:-$HOME}
if [[ -f $ZDOTDIR/.zshrc ]]; then
  . "$ZDOTDIR/.zshrc"
fi
if [[ $ZDOTDIR == "${CHATCLI_HYPER_USER_ZDOTDIR:-$HOME}" && -z ${CHATCLI_HYPER_ZDOTDIR_WAS_SET-} ]]; then
  unset ZDOTDIR
fi

. "${CHATCLI_HYPER_ZDOTDIR:h}/integration.zsh"
unset CHATCLI_HYPER_ZDOTDIR CHATCLI_HYPER_USER_ZDOTDIR CHATCLI_HYPER_ZDOTDIR_WAS_SET
