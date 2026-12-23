// Masks secrets in code before it is quoted. Reports, briefs and links get passed around; a password in them shouldn't.
import { languageOf } from './code.mjs';

const TOKEN = /\b(AKIA|ASIA|gh[pousr]_|github_pat_|glpat-|[sr]k_live_|sk-|xox[baprs]-|AIza|eyJ)[\w-]{8,}/g;
const LONG_KEY = /[A-Za-z0-9+/]{40,}={0,2}/g; // the inside of a key file; a commit's 40 hex digits have no capitals
const IN_ADDRESS = /(\w:\/\/)[^\s/@"'`]+@/g;
const NAME =
  '[\\w-]*(?:secret|passw(?:or)?d|passphrase|pwd|credential|authorization|token|(?:api|private|signing|access|encryption)[_-]?key|[_-]key(?![a-z])|[_-]?pass(?![a-z]))[\\w-]*';
const QUOTED = new RegExp(`(${NAME}["'\`)\\]]*(?:\\s*:\\s*[\\w&<>' ]{1,40})?\\s*(?:=>|:=|[=:,(]|\\|\\||\\?\\?|\\bor\\b)\\s*)(["'\`])(?:(?!\\2).)+\\2`, 'gi');
const IN_TEXT = new RegExp(`([?&;"'\`]\\s*${NAME}\\s*=\\s*)[^\\s&;"'\`]+`, 'gi'); // ?api_key=… in an address, Password=… in a connection string
const SETTING = new RegExp(`(${NAME}["']?\\s*[:=]\\s*)\\S.*$`, 'gim');
const FOLDED = new RegExp(`(${NAME}["']?\\s*:\\s*[|>][-+\\d]*[ \\t]*\\n)((?:[ \\t]+\\S.*(?:\\n|$))+)`, 'gi'); // YAML puts a long value on the lines below
const ELEMENT = new RegExp(`(<(${NAME})\\b[^>]*>)[^<\\n]+(?=<|$)`, 'gim'); // <password>…</password>
const ON_COMMAND_LINE = new RegExp(`(--?${NAME}[ =]|\\b(?:mysql\\w*|mariadb\\w*|sshpass)\\b[^\\n|;&]*?\\s-p)(?![\\s-])\\S+`, 'gi');
const DOCKER_SETTING = new RegExp(`(${NAME}\\s+)[^\\s=].*$`, 'gim');

/** `text` without the secrets in it. In a file of settings, values need no quotes; `strict` hides every value there is. */
export function hideSecrets(text, { path = '', strict = false } = {}) {
  let out = text
    .replace(TOKEN, '$1…')
    .replace(LONG_KEY, (run) => (/[A-Z]/.test(run) && /[a-z]/.test(run) && /\d/.test(run) ? '…' : run))
    .replace(IN_ADDRESS, '$1…@')
    .replace(QUOTED, '$1$2…$2')
    .replace(IN_TEXT, '$1…')
    .replace(FOLDED, '$1  …\n')
    .replace(ELEMENT, '$1…')
    .replace(ON_COMMAND_LINE, '$1…');
  const lang = languageOf(path);
  if (!lang || lang.name === 'Shell') out = out.replace(SETTING, '$1…');
  if (/(^|\/)Dockerfile[^/]*$/.test(path)) out = out.replace(DOCKER_SETTING, '$1…');
  return strict ? out.replace(/(["'`])[^"'`\n]+\1/g, '$1…$1').replace(/([:=]\s*)\S.*$/gm, '$1…') : out;
}
