// chatcli-plugin: ChatCLI inside the Hyper terminal.
//
// Hyper loads this one module twice: in the Electron main process, where it
// uses the session, environment, keymap and menu hooks, and in each window's
// renderer, where it uses the component decorators and the middleware. Each
// side ignores the other's exports.

export {onApp, onWindow, onUnload, decorateSessionClass, decorateEnv, decorateKeymaps, decorateMenu} from './main/index.ts';
export {decorateTerm, decorateTerms, decorateHyper, middleware, onRendererUnload} from './renderer/index.ts';
