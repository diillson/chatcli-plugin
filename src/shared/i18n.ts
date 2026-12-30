// Interface strings, English and Brazilian Portuguese.

const en = {
  'panel.title': 'chatcli',
  'panel.close': 'Close panel',
  'panel.new': 'New conversation',
  'panel.stop': 'Stop',
  'panel.send': 'Send',
  'panel.placeholder': 'Ask ChatCLI…  / for commands',
  'panel.empty.title': 'ChatCLI is ready in this terminal',
  'panel.empty.hint1': 'Type {0} followed by what you want at the prompt to get a command.',
  'panel.empty.hint2': 'Hover a finished command to explain it, fix it or attach its output.',
  'panel.empty.hint3': 'Ask anything here: the agent sees the directory of the active terminal.',
  'panel.mode': 'Mode',
  'panel.thinking': 'Thinking',
  'panel.working': 'Working…',
  'panel.cwd': 'Directory',
  'panel.attached': 'Attached: {0}',
  'panel.detach': 'Remove attachment',
  'panel.plan': 'Plan',
  'panel.restart': 'Restart agent',
  'panel.cancelled': 'Cancelled.',
  'status.starting': 'Starting ChatCLI…',
  'status.ready': '{0} {1}',
  'status.stopped': 'Agent stopped',
  'status.notFound': 'ChatCLI was not found. Install it or set "chatcli.binary" in the terminal config.',
  'status.spawnFailed': 'ChatCLI could not be started: {0}',
  'status.exited': 'ChatCLI stopped unexpectedly. {0}',
  'status.handshake': 'ChatCLI did not answer the handshake: {0}',
  'code.copy': 'Copy',
  'code.copied': 'Copied',
  'code.insert': 'Insert',
  'code.run': 'Run',
  'block.explain': 'Explain',
  'block.fix': 'Fix',
  'block.attach': 'Attach',
  'block.copy': 'Copy output',
  'block.ok': 'ok',
  'block.exit': 'exit {0}',
  'tool.pending': 'pending',
  'tool.in_progress': 'running',
  'tool.completed': 'done',
  'tool.failed': 'failed',
  'perm.title': 'Permission required',
  'perm.cancel': 'Cancel',
  'nl.generating': 'Generating command…',
  'nl.busy': 'ChatCLI is still answering in the panel. Try again when it finishes.',
  'nl.failed': 'No command came back: {0}',
  'nl.empty': 'ChatCLI returned no command for that request.',
  'nl.placeholder': 'Describe the command you need…',
  'nl.title': 'Command from description',
  'prompt.explain': 'Explain what this command did and what its output means.',
  'prompt.explainFailed':
    'This command failed. Explain the cause and give the corrected command in a shell code block.',
  'prompt.fix':
    'This command failed. Give only the corrected command in a shell code block, with one sentence on what was wrong.',
  'setup.title': 'Set up ChatCLI',
  'setup.intro': 'The panel talks to ChatCLI, which is not installed yet. Install it here; the panel then connects and asks which model provider to use.',
  'setup.installBrew': 'With Homebrew:',
  'setup.installGo': 'With Go:',
  'setup.installOr': 'Or with Go:',
  'setup.installBinary': 'Or get a signed binary from the [releases page]({0}).',
  'setup.done': 'The panel connects on its own once ChatCLI is installed.',
  'setup.check': 'Check again',
  'setup.installNow': 'Install ChatCLI',
  'setup.installNowBody': 'Downloads the latest release for this system, checks it against the published SHA-256 and puts it in {0}.',
  'setup.installing': 'Downloading ChatCLI… {0}%',
  'setup.retry': 'Try again',
  'setup.other': 'Other ways to install',
  'setup.err.download': 'The download failed ({0}). Check the connection and try again.',
  'setup.err.checksum': 'The downloaded file does not match the published checksum, so it was discarded.',
  'setup.err.unsupported': 'There is no ready-made ChatCLI for this system ({0}). Use one of the other ways below.',
  'setup.err.write': 'The file could not be written ({0}).',
  'setup.err.fields': 'Fill in: {0}.',
  'setup.err.status': 'ChatCLI could not list its providers ({0}).',
  'setup.err.notFound': 'ChatCLI was not found.',
  'setup.err.failed': 'That did not work ({0}).',
  'providers.title': 'Choose a model provider',
  'providers.intro': 'ChatCLI needs one provider to answer. Pick it and say how to reach it; you can change it here at any time.',
  'providers.open': 'Model provider',
  'providers.ready': 'ready',
  'providers.optional': 'optional',
  'providers.useLogin': 'Sign in with my account',
  'providers.useKey': 'Use an API key',
  'providers.loginSteps':
    '1. Start ChatCLI in the terminal:\n\n```sh\n{0}\n```\n\n2. Sign in there and follow the browser:\n\n```sh\n/auth login {1}\n```\n\n3. Leave ChatCLI with `/exit`, then press **Save and connect**.',
  'providers.note.bedrock': 'Uses the AWS credentials already on this machine (a profile, SSO, environment variables). Fill in only what differs from your default.',
  'providers.note.ollama': 'Ollama must be running on this machine, with the model already pulled (`ollama pull <model>`).',
  'providers.note.devin': 'Uses the `devin` command installed and signed in on this machine. Nothing else to configure.',
  'providers.note.stackspot': 'The client id and key come from your StackSpot account. Realm and agent keep their defaults when left empty.',
  'providers.note.copilot': 'Signing in uses the device code GitHub shows; a token is only for machines without a browser.',
  'providers.save': 'Save and connect',
  'providers.saving': 'Saving…',
  'providers.cancel': 'Cancel',
  'providers.stored': 'Stored in {0}, readable only by you. Variables exported in your shell take precedence over this file.',
  'providers.saved': '{0} is now the provider. Stored in {1}.',
  'providers.project': 'This folder has its own .env ({0}), and it is the file ChatCLI loaded here, in place of the one below. What you save applies where no such file is in effect.',
  'providers.model': 'Model',
  'providers.modelHint': 'empty uses the default of the provider',
  'providers.maxTokens': 'Most tokens in an answer',
  'providers.maxTokensHint': 'empty uses the default of the model',
  'providers.keep': 'already stored; leave empty to keep it',
  'providers.exported': 'exported by your shell; leave empty to keep using it',
  'providers.inUse': 'In use now: {0} · {1}',
  'providers.pinned': 'Set by `{0}` in the settings file of the terminal; change it there.',
  'providers.shadowed': 'Your shell exports {0}, and for ChatCLI what the shell exports wins over this file. What you save here takes effect once that line is changed or removed in the startup file of the shell (.zshrc, .bashrc, …).',
  'settings.notStored': 'The provider settings of the terminal could not be stored for ChatCLI: {0}',
  'settings.skipped': 'The provider in use has no setting for: {0}. That part of the settings of the terminal was left out.',
  'update.available': 'ChatCLI {0} is available.',
  'update.now': 'Update now',
  'update.updating': 'Updating ChatCLI to {0}…',
  'update.manual': 'ChatCLI could not update by itself. Run its updater in the terminal:',
  'update.done': 'ChatCLI was updated to {0}.',
  'update.doneLater': 'ChatCLI was updated to {0}. This conversation stays on the previous version; a new conversation uses the new one.',
  'menu.providers': 'Model Provider…',
  'menu.toggle': 'Toggle ChatCLI Panel',
  'menu.ask': 'Command from Description…',
  'menu.explain': 'Explain Last Command',
  'menu.fix': 'Fix Last Command',
  'menu.attach': 'Attach Last Command',
  'menu.copyOutput': 'Copy Output of Last Command',
  'menu.new': 'New Conversation',
  'fab.open': 'Open ChatCLI',
  'err.noBlock': 'No finished command in this terminal yet.',
  'err.busy': 'A request is still running in this conversation.'
};

export type MessageKey = keyof typeof en;

const pt: Record<MessageKey, string> = {
  'panel.title': 'chatcli',
  'panel.close': 'Fechar painel',
  'panel.new': 'Nova conversa',
  'panel.stop': 'Parar',
  'panel.send': 'Enviar',
  'panel.placeholder': 'Pergunte ao ChatCLI…  / para comandos',
  'panel.empty.title': 'O ChatCLI está pronto neste terminal',
  'panel.empty.hint1': 'Digite {0} seguido do que você quer no prompt para receber um comando.',
  'panel.empty.hint2': 'Passe o mouse em um comando concluído para explicar, corrigir ou anexar a saída.',
  'panel.empty.hint3': 'Pergunte qualquer coisa aqui: o agente enxerga o diretório do terminal ativo.',
  'panel.mode': 'Modo',
  'panel.thinking': 'Raciocínio',
  'panel.working': 'Trabalhando…',
  'panel.cwd': 'Diretório',
  'panel.attached': 'Anexado: {0}',
  'panel.detach': 'Remover anexo',
  'panel.plan': 'Plano',
  'panel.restart': 'Reiniciar agente',
  'panel.cancelled': 'Cancelado.',
  'status.starting': 'Iniciando o ChatCLI…',
  'status.ready': '{0} {1}',
  'status.stopped': 'Agente parado',
  'status.notFound': 'O ChatCLI não foi encontrado. Instale-o ou defina "chatcli.binary" na configuração do terminal.',
  'status.spawnFailed': 'Não foi possível iniciar o ChatCLI: {0}',
  'status.exited': 'O ChatCLI parou de forma inesperada. {0}',
  'status.handshake': 'O ChatCLI não respondeu ao handshake: {0}',
  'code.copy': 'Copiar',
  'code.copied': 'Copiado',
  'code.insert': 'Inserir',
  'code.run': 'Executar',
  'block.explain': 'Explicar',
  'block.fix': 'Corrigir',
  'block.attach': 'Anexar',
  'block.copy': 'Copiar saída',
  'block.ok': 'ok',
  'block.exit': 'saída {0}',
  'tool.pending': 'pendente',
  'tool.in_progress': 'executando',
  'tool.completed': 'concluído',
  'tool.failed': 'falhou',
  'perm.title': 'Permissão necessária',
  'perm.cancel': 'Cancelar',
  'nl.generating': 'Gerando comando…',
  'nl.busy': 'O ChatCLI ainda está respondendo no painel. Tente de novo quando ele terminar.',
  'nl.failed': 'Nenhum comando voltou: {0}',
  'nl.empty': 'O ChatCLI não devolveu um comando para esse pedido.',
  'nl.placeholder': 'Descreva o comando de que você precisa…',
  'nl.title': 'Comando a partir da descrição',
  'prompt.explain': 'Explique o que este comando fez e o que a saída significa.',
  'prompt.explainFailed':
    'Este comando falhou. Explique a causa e dê o comando corrigido em um bloco de código shell.',
  'prompt.fix':
    'Este comando falhou. Dê apenas o comando corrigido em um bloco de código shell, com uma frase sobre o que estava errado.',
  'setup.title': 'Configurar o ChatCLI',
  'setup.intro': 'O painel conversa com o ChatCLI, que ainda não está instalado. Instale por aqui; o painel conecta em seguida e pergunta qual provedor de modelo usar.',
  'setup.installBrew': 'Com o Homebrew:',
  'setup.installGo': 'Com o Go:',
  'setup.installOr': 'Ou com o Go:',
  'setup.installBinary': 'Ou baixe um binário assinado na [página de releases]({0}).',
  'setup.done': 'O painel conecta sozinho assim que o ChatCLI estiver instalado.',
  'setup.check': 'Verificar de novo',
  'setup.installNow': 'Instalar o ChatCLI',
  'setup.installNowBody': 'Baixa a última release para este sistema, confere com o SHA-256 publicado e coloca em {0}.',
  'setup.installing': 'Baixando o ChatCLI… {0}%',
  'setup.retry': 'Tentar de novo',
  'setup.other': 'Outras formas de instalar',
  'setup.err.download': 'O download falhou ({0}). Confira a conexão e tente de novo.',
  'setup.err.checksum': 'O arquivo baixado não confere com o checksum publicado e foi descartado.',
  'setup.err.unsupported': 'Não há ChatCLI pronto para este sistema ({0}). Use uma das outras formas abaixo.',
  'setup.err.write': 'Não foi possível gravar o arquivo ({0}).',
  'setup.err.fields': 'Preencha: {0}.',
  'setup.err.status': 'O ChatCLI não conseguiu listar os provedores ({0}).',
  'setup.err.notFound': 'O ChatCLI não foi encontrado.',
  'setup.err.failed': 'Não deu certo ({0}).',
  'providers.title': 'Escolha um provedor de modelo',
  'providers.intro': 'O ChatCLI precisa de um provedor para responder. Escolha e diga como acessá-lo; dá para trocar aqui a qualquer momento.',
  'providers.open': 'Provedor de modelo',
  'providers.ready': 'pronto',
  'providers.optional': 'opcional',
  'providers.useLogin': 'Entrar com a minha conta',
  'providers.useKey': 'Usar uma chave de API',
  'providers.loginSteps':
    '1. Inicie o ChatCLI no terminal:\n\n```sh\n{0}\n```\n\n2. Entre por lá e siga o navegador:\n\n```sh\n/auth login {1}\n```\n\n3. Saia do ChatCLI com `/exit` e clique em **Salvar e conectar**.',
  'providers.note.bedrock': 'Usa as credenciais da AWS que já estão nesta máquina (um perfil, SSO, variáveis de ambiente). Preencha só o que for diferente do seu padrão.',
  'providers.note.ollama': 'O Ollama precisa estar rodando nesta máquina, com o modelo já baixado (`ollama pull <modelo>`).',
  'providers.note.devin': 'Usa o comando `devin` instalado e autenticado nesta máquina. Não há mais nada a configurar.',
  'providers.note.stackspot': 'O client id e a chave vêm da sua conta StackSpot. Realm e agente ficam no padrão quando vazios.',
  'providers.note.copilot': 'A entrada usa o código de dispositivo que o GitHub mostra; o token é só para máquinas sem navegador.',
  'providers.save': 'Salvar e conectar',
  'providers.saving': 'Salvando…',
  'providers.cancel': 'Cancelar',
  'providers.stored': 'Guardado em {0}, legível só por você. Variáveis exportadas no seu shell prevalecem sobre este arquivo.',
  'providers.saved': '{0} agora é o provedor. Guardado em {1}.',
  'providers.project': 'Esta pasta tem o seu próprio .env ({0}), e foi ele que o ChatCLI carregou aqui, no lugar do arquivo abaixo. O que você salvar vale onde não houver um arquivo assim em vigor.',
  'providers.model': 'Modelo',
  'providers.modelHint': 'vazio usa o padrão do provedor',
  'providers.maxTokens': 'Máximo de tokens por resposta',
  'providers.maxTokensHint': 'vazio usa o padrão do modelo',
  'providers.keep': 'já guardada; deixe vazio para manter',
  'providers.exported': 'exportada pelo seu shell; deixe vazio para continuar usando',
  'providers.inUse': 'Em uso agora: {0} · {1}',
  'providers.pinned': 'Definido por `{0}` no arquivo de configuração do terminal; altere lá.',
  'providers.shadowed': 'O seu shell exporta {0}, e para o ChatCLI o que o shell exporta prevalece sobre este arquivo. O que você salvar aqui passa a valer quando essa linha for alterada ou removida no arquivo de inicialização do shell (.zshrc, .bashrc, …).',
  'settings.notStored': 'Não foi possível guardar para o ChatCLI as opções de provedor do terminal: {0}',
  'settings.skipped': 'O provedor em uso não tem opção para: {0}. Essa parte da configuração do terminal ficou de fora.',
  'update.available': 'O ChatCLI {0} está disponível.',
  'update.now': 'Atualizar agora',
  'update.updating': 'Atualizando o ChatCLI para {0}…',
  'update.manual': 'O ChatCLI não conseguiu se atualizar sozinho. Rode o atualizador dele no terminal:',
  'update.done': 'O ChatCLI foi atualizado para {0}.',
  'update.doneLater': 'O ChatCLI foi atualizado para {0}. Esta conversa continua na versão anterior; uma nova conversa usa a nova.',
  'menu.providers': 'Provedor de Modelo…',
  'menu.toggle': 'Alternar Painel do ChatCLI',
  'menu.ask': 'Comando a partir da Descrição…',
  'menu.explain': 'Explicar Último Comando',
  'menu.fix': 'Corrigir Último Comando',
  'menu.attach': 'Anexar Último Comando',
  'menu.copyOutput': 'Copiar Saída do Último Comando',
  'menu.new': 'Nova Conversa',
  'fab.open': 'Abrir o ChatCLI',
  'err.noBlock': 'Ainda não há comando concluído neste terminal.',
  'err.busy': 'Ainda há um pedido em andamento nesta conversa.'
};

const catalogs = {en, pt};

export type Locale = keyof typeof catalogs;

let current: Locale = 'en';

/**
 * Picks the catalog: the plugin's own setting first, then the language the
 * terminal was set to (Chatty's `language`), then the system language.
 */
export function resolveLocale(
  setting: 'auto' | Locale,
  systemLanguage: string | undefined,
  terminalLanguage?: unknown
): Locale {
  if (setting !== 'auto') {
    return setting;
  }
  if (typeof terminalLanguage === 'string' && Object.prototype.hasOwnProperty.call(catalogs, terminalLanguage)) {
    return terminalLanguage as Locale;
  }
  return (systemLanguage ?? '').toLowerCase().startsWith('pt') ? 'pt' : 'en';
}

/**
 * The language someone chose, in the plugin's settings or in the terminal's:
 * null when nothing was chosen and the system's language is all there is.
 */
export function chosenLocale(setting: 'auto' | Locale, terminalLanguage?: unknown): Locale | null {
  if (setting !== 'auto') {
    return setting;
  }
  if (typeof terminalLanguage === 'string' && Object.prototype.hasOwnProperty.call(catalogs, terminalLanguage)) {
    return terminalLanguage as Locale;
  }
  return null;
}

export function setLocale(locale: Locale): void {
  current = locale;
}

export function getLocale(): Locale {
  return current;
}

export function t(key: MessageKey, ...args: Array<string | number>): string {
  const template = catalogs[current][key] ?? en[key];
  return template.replace(/\{(\d+)\}/g, (_m, index: string) => String(args[Number(index)] ?? ''));
}

export const messageKeys = Object.keys(en) as MessageKey[];
export const allCatalogs: Record<Locale, Record<MessageKey, string>> = catalogs;
