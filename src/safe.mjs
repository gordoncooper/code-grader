// What a stranger's words may lead to. A project says how its tests run, and a report says how to fix things. Both are only text that
// somebody wrote, so here is what may be started without asking, and what a reader should look at before running it. This lowers a risk and
// doesn't end it: a plain `npm test` still runs whatever the project's author put there.

/** More than one command, or one that is put together while it runs. */
const MORE_THAN_ONE = /[;&|<>`$(){}\\\n\r]/;
/** Programs that take code right in the command. */
const TAKES_CODE =
  /^((ba|z)?sh|python[\d.]*)\s+(-\S+\s+)*-[a-z]*c(?=[\s=]|$)|^(node|bun|ruby|perl)\s+(-\S+\s+)*(-[a-z]*[ep]|--eval|--print)(?=[\s=]|$)|^php\s+(-\S+\s+)*-r\b|^deno eval\b/i;
/** What brings in code that isn't in the project, and then runs it. */
const BRINGS_CODE = /^(bunx|uvx|pipx)\b|^(npm (exec|x)|pnpm dlx|yarn dlx|deno run|uv tool|go run \S+@)\b|:\/\/|\s--with[\s=]/i;
const LEAVES_PROJECT = /(^|[\s=:])(~|\/)|(^|[\s=/])\.\.(\/|\s|$)/;
/** Tasks that reach further than a test. An option (`cargo test --release`) or a folder of that name doesn't. */
const DOES_MORE = /(?<![-\w/])(deploy|publish|release|push|upload|destroy|migrate)\b/i;

/** Whether a command that a project names is one plain command that stays inside it. Only such a command runs without somebody asking for it. */
export const isPlainCommand = (command) => ![MORE_THAN_ONE, TAKES_CODE, BRINGS_CODE, LEAVES_PROJECT, DOES_MORE].some((sign) => sign.test(command));

/** The same command, so that it uses what is installed and fetches nothing. */
export const withoutFetching = (command) => command.replace(/^npx (?!--no)/, 'npx --no-install ');

/** Starts something that was just downloaded, asks for all the rights there are, or wipes a folder. */
const NEVER_BLIND =
  /\|\s*(sudo\s+)?((ba|z|da)?sh|python[\d.]*|node|perl|ruby|iex)\b|\b(sudo|iex|Invoke-Expression|mkfs)\b|\brm\s+-\w*[rf]|\bchmod\s+(-R\s+)?(777|\+x)|\bbase64\s+(-d|--decode)/i;
const NOT_HERE = /\b(curl|wget|iwr|Invoke-WebRequest|git clone|download|install|fetch|run)\b[^|]*?\bhttps?:\/\/(?!(localhost|127\.|0\.0\.0\.0|\[::1\]))/i;
/** Adds or changes packages. */
const ADDS_PACKAGES =
  /\b(npm|pnpm|yarn|bun)\s+(i|install|ci|add|update|upgrade|audit fix)\b|\b(npx|bunx|uvx|pipx)\s+\S|\bpip[\d.]*\s+install\b|\b(uv|poetry|pdm)\s+(add|pip|sync|update|lock)\b|\b(cargo|go|gem|brew|composer|bundle|apk|dnf|yum|choco|winget|apt|apt-get)\s+(-\S+\s+)*(install|add|get|require|update)\b|\bdocker\s+(run|pull)\b/i;

/** Whether a reader should look at what this tells them to do before they do it. `isFix` is for advice: there, installing something counts too. */
export const needsALook = (text = '', { isFix = false } = {}) => NEVER_BLIND.test(text) || NOT_HERE.test(text) || (isFix && ADDS_PACKAGES.test(text));
