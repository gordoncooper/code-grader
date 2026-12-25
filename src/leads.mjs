// Leads: lines worth a look, by check. A pattern never settles anything: that takes judgement.
import { JS_FAMILY } from './code.mjs';
import { isTest, worthReading } from './files.mjs';
import { hideSecrets } from './secrets.mjs';

const PLACEHOLDER = /\b(example|changeme|placeholder|dummy|your[-_ ]|xxx+|test|fake|sample)|<[^>]+>|process\.env|os\.(environ|getenv)|\$\{|\{\{/i;
/** A name or a value that is about a secret without being one: `SECRETS_PATH = "../secrets"`, `token_url = "…"`, `secrets="app.backup:keys"`. */
const NOT_THE_SECRET =
  /(path|file|dir|folder|ur[il]|name|label|field|header|prefix|suffix|title|text|message|type|pattern|kind)\w*["']?\s*(:=|=|:)|["'`]([a-z_-]*[./:])+[a-z_-]*["'`]/i;
/** A value that is a message: `Password = "Enter your password: "`. Not `"A Very Strong One!!@#$"`, nor a passphrase in small letters. */
const SAYS_SOMETHING = /[:=]\s*(["'`])[A-Z][\w ,.;:?!'{}()-]* [\w,.;:?!'{}()-]+ [\w ,.;:?!'{}()-]*\1/;

/**
 * check    the check it is for
 * pattern  what a line looks like
 * means    what it might mean
 * langs    the languages it's for; any when left out
 * look     which files: source (when left out), test, all, manifest or markup
 * unless   what clears it, and `needs` what has to be there too: on the same line, or in the `whole` call, block, file or lines near it
 * within   what is searched: code (when left out: comments are gone), text (all of it) or bare (strings are gone too)
 */
export const LEADS = [
  {
    check: 'secrets',
    pattern: /AKIA[0-9A-Z]{16}|gh[pousr]_\w{36}|sk_live_\w{16,}|xox[baprs]-[\w-]{10,}|AIza[\w-]{35}/,
    means: 'looks like a real credential',
    look: 'all',
  },
  {
    check: 'secrets',
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    means: 'looks like a real credential',
    look: 'all',
    needs: /[A-Za-z0-9+/]{40}/, // a made-up one in a test holds a word or two
    whole: 'near',
  },
  {
    check: 'secrets',
    pattern: /\b\w*(secret|passwd|password|api_?key|private_?key|signing_?key|auth_?token)\w*["']?\s*(:=|=|:)\s*["'`][^"'`\s][^"'`]{7,}["'`]/i,
    means: 'a secret written into the code?',
    unless: { test: (line) => PLACEHOLDER.test(line) || NOT_THE_SECRET.test(line) || SAYS_SOMETHING.test(line) },
  },
  {
    check: 'injection',
    pattern: /\.(execute|executemany|query|raw|exec)\(\s*(f["']|["'`][^"'`]*["'`]\s*(%|\+|\.format)|`[^`]*\$\{)|Sprintf\(\s*"(SELECT|INSERT|UPDATE|DELETE)/i,
    means: 'SQL built from pieces',
  },
  {
    check: 'injection',
    // spawn and execFile start a program without a shell, so nothing in their arguments can become a command
    pattern: /\bshell\s*[=:]\s*[Tt]rue|os\.(system|popen)\(|\bexecSync\(|\b(child_?process|cp)\.exec\(|Runtime\.getRuntime\(\)\.exec/i,
    means: 'runs a shell command',
  },
  {
    check: 'injection',
    pattern: /(^|[^.\w])(eval|exec)\(|new Function\(|pickle\.loads?\(|yaml\.load\((?!.*Safe)|unserialize\(|weights_only\s*=\s*False/,
    means: 'runs or unpacks data as code',
  },
  {
    check: 'injection',
    pattern: /\.innerHTML\s*=(?!\s*["'][^"'<]*["'])|dangerouslySetInnerHTML|v-html|\{@html|bypassSecurityTrust|\[innerHTML\]/,
    means: 'puts raw HTML on the page',
  },
  {
    check: 'safe-defaults',
    pattern: /verify\s*=\s*False|InsecureSkipVerify:\s*true|rejectUnauthorized:\s*false|CURLOPT_SSL_VERIFYPEER,\s*(0|false)/,
    means: 'TLS checks are off',
  },
  {
    check: 'safe-defaults',
    pattern: /\bDEBUG\s*=\s*True\b|debug\s*=\s*True\)|Access-Control-Allow-Origin["'],?\s*:?\s*["']\*/,
    means: 'an open or debug setting',
  },
  { check: 'crypto', pattern: /\b(md5|sha1)\s*\(|createHash\(\s*["'](md5|sha1)/i, means: 'a weak hash; fine for checksums, not for secrets' },
  { check: 'crypto', pattern: /MODE_ECB|createCipher\(|\bDES\b|\brc4\b/i, means: 'an old or broken cipher' },
  {
    check: 'crypto',
    pattern: /(token|secret|password|session|otp|code|nonce|key)\w*\s*[:=].*(Math\.random\(|random\.(random|randint|choice)\(|\brand\(|rand\.Int)/i,
    means: 'a guessable random number where a secret one may be needed',
  },
  {
    check: 'sign-in',
    pattern: /jwt\.decode\(|verify_signature["']?\s*:\s*False|algorithms?["']?\s*[:=]\s*\[?\s*["']none|ignoreExpiration/i,
    means: 'a token that may be read without being checked',
  },
  { check: 'sign-in', pattern: /\b(md5|sha1|sha256|sha512)\b.*passw|passw\w*.*\b(md5|sha1|sha256|sha512)\b/i, means: 'a password and a fast hash' },
  {
    check: 'server-decides',
    pattern: /\b(req|request)\.(body|json|form|data|query|params)\b.*\b(price|amount|total|role|is_?admin|owner|user_?id|discount|credits)\b/i,
    means: 'something valuable, taken from the request',
  },
  {
    check: 'server-fetch',
    pattern:
      /((?<![.\w])fetch|\baxios(\.\w+)?|\brequests\.\w+|urlopen|http\.Get|got)\(\s*(req|request|params|args|body|query|url|target|input)\b|\bredirect\(\s*(req|request|params|args|next|url)\b/,
    means: 'opens or forwards to an address that may come from outside',
  },
  {
    check: 'browser-guards',
    pattern: /csrf_exempt|\b(set_cookie|res\.cookie|setCookie|http\.SetCookie)\(|origin:\s*(true|["']\*["'])|\bcors\(\s*\)|supports_credentials/,
    means: 'a cookie or a cross-site setting',
  },
  {
    check: 'fails-closed',
    pattern: /catch\s*(\([^)]*\))?\s*\{\s*(return\s+(true|next\(\))|next\(\))|except[^:]*:\s*return\s+True/,
    means: 'an error that may let a request through',
  },
  {
    check: 'prompt-safe',
    pattern: /\b(openai|anthropic|generativeai|langchain|ollama)\b|chat\.completions|messages\.create\(|generateContent\(|generateText\(/i,
    means: 'talks to an AI model',
  },
  {
    check: 'memory-safe',
    pattern: /\b(strcpy|strcat|sprintf|gets|memcpy|alloca)\(|\bunsafe\b/,
    means: 'memory handled by hand',
    langs: ['C', 'C++', 'Rust', 'Go'],
  },
  {
    check: 'build-trust',
    pattern: /pull_request_target|curl [^|\n]*\|\s*(sudo )?(ba)?sh\b|uses:\s*(?!actions\/|github\/|\.\/)[^@\s]+@(main|master|v?\d+)\b/,
    means: "somebody else's code in a build",
    look: 'all',
  },
  { check: 'light', pattern: /"(pre|post)?install"\s*:/, means: 'runs a script when it is installed', look: 'manifest' },
  {
    check: 'for-real',
    pattern:
      /\b(not (yet )?implemented|coming soon|placeholder (data|text|value|implementation|for now|until)|(is|as) a placeholder|mock(ed)? data|dummy data|lorem ipsum|simulat(e|ed|ing) (an? )?(api|call|request|delay|response|network))\b|\braise NotImplementedError|\bunimplemented!|\btodo!\(/i,
    means: 'may only look finished',
    unless: /\b501\b|\bplaceholder=/,
    within: 'text',
  },
  {
    check: 'tests-honest',
    pattern: /expect\(true\)\.|assert\.ok\(true\)|\bassert True\s*(,|$|#)|assertTrue\(true\)|toBeDefined\(\);?\s*$/i,
    means: 'a test that may prove nothing',
    look: 'test',
  },
  {
    check: 'way-back',
    pattern: /\bDROP (TABLE|COLUMN)\b|\bdrop_(column|table)\(|\bRENAME (TO|COLUMN)\b|IrreversibleMigration/i,
    means: "a data change that can't simply be undone",
    look: 'all',
  },
  {
    check: 'errors-surface',
    pattern: /except(\s+\(?(Exception|BaseException)\b[^:]*)?:\s*(pass|continue|\.\.\.)?\s*$/,
    means: 'an error may be dropped',
    langs: ['Python'],
    unless: /\b(raise|log(ger|ging)?|print|warn\w*|fail\w*|exit|echo|traceback|exc_info|set_exception)\b|\bas (\w+):[^]*\b\3\b/,
    whole: 'block',
  },
  {
    check: 'errors-surface',
    pattern: /\bcatch\b\s*(\([^)]*\))?\s*\{\s*$/,
    means: 'an error may be dropped',
    unless: /\n\s*\S/, // anything at all in the block
    whole: 'block',
  },
  {
    check: 'errors-surface',
    pattern: /catch\s*(\([^)]*\))?\s*\{\s*\}|\.catch\(\s*\(?\w*\)?\s*=>\s*(\{\s*\}|null|undefined)\s*\)/,
    means: 'an error may be dropped',
  },
  { check: 'errors-surface', pattern: /^\s*_\s*(,\s*_\s*)?=\s*\w[\w.]*\(/, means: 'an error may be dropped', langs: ['Go'], unless: /\bfmt\.F?[Pp]rint/ },
  {
    check: 'errors-surface',
    pattern: /\blet _ = |\.ok\(\);|unwrap_or_default\(\)|\b(if|while) let Ok\(/,
    means: 'an error may be dropped',
    langs: ['Rust'],
    unless: /\bwrite(ln)?!/,
  },
  { check: 'errors-surface', pattern: /\btry\?/, means: 'an error may be dropped', langs: ['Swift'] },
  {
    check: 'outside-calls',
    within: 'bare',
    pattern: /\brequests\.(get|post|put|delete|request)\(|\burlopen\(|\bsubprocess\.(run|check_output|check_call|call)\(/,
    means: 'an outside call with no timeout in sight',
    langs: ['Python'],
    unless: /timeout/i,
    whole: 'call',
  },
  {
    check: 'outside-calls',
    within: 'bare',
    pattern: /(?:(?<![.\w#$])|\b(?:window|globalThis|self)\.)fetch\(|axios\.(get|post|put|patch|delete)\(/,
    means: 'an outside call with no timeout in sight',
    langs: JS_FAMILY,
    unless: /timeout|signal/i,
    whole: 'call',
  },
  {
    check: 'outside-calls',
    within: 'bare',
    pattern: /\bhttp\.(Get|Post|Head|DefaultClient)\b|\breqwest::(get\(|Client::new\()|\bcurl_exec\(|\.openConnection\(/,
    means: 'an outside call with no timeout in sight',
    unless: /timeout/i,
    whole: 'file',
  },
  {
    check: 'limits',
    pattern: /\bhttp\.ListenAndServe(TLS)?\(|\bhttp\.Server\{|\b(Threading)?HTTPServer\(/,
    means: 'a server with no timeout in sight: a caller that sends nothing may hold on to it forever',
    langs: ['Go', 'Python'],
    unless: /^\s+timeout\s*(:\s*\w+\s*)?=|\bRead(Header)?Timeout\b|settimeout\(|setdefaulttimeout\(/m,
    whole: 'file',
  },
  {
    check: 'data-safe',
    pattern:
      /\b(rmtree|removeSync|rmSync|RemoveAll|remove_dir_all|unlink|truncate)\(|\btorch\.save\(|open\([^)]*["']wb?["']|\bwriteFileSync\(|\bWriteFile\(|File::create\(|\b(DROP TABLE|DELETE FROM)\b/,
    means: 'writes or deletes data',
  },
  {
    check: 'races',
    pattern: /[\w})\]]?\.(partial|tmp|temp)["'`]|["'`]\/tmp\/[\w.-]+["'`]/,
    means: 'a temporary name that never changes: two runs at once may share it',
    unless: /\b\w*(pid|uuid|random|rand|nonce|mkd?temp|mkdtemp|tempfile|NamedTemp\w*|now|hex)\b|endsWith|endswith|ignore|glob|suffix\s*[!=]=|import /i,
  },
  {
    check: 'races',
    pattern:
      /\bthreading\.(Thread|Timer|R?Lock|Condition|Semaphore)\(|\bgo func\(|\bthread::spawn|\bPromise\.(all|race)\(|\.subscribe\(|\bsetInterval\(|\bThreadPool\w*\(|\basyncio\.(gather|create_task)\(|FirstOrCreate\(/,
    means: 'work that overlaps',
  },
  {
    check: 'edge-cases',
    pattern: /\bdatetime\.(now|utcnow)\(\)|\bnew Date\(\)(?!\.getFullYear)|\btime\.Now\(\)|\.localize\(|\bparseFloat\((\w*\.)*\w*(price|amount|total)/i,
    means: 'clock, time zone or money math',
  },
  {
    check: 'honest-types',
    pattern: /@ts-(ignore|nocheck)|#\s*type:\s*ignore|:\s*any\b|\bas any\b|as unknown as/,
    means: 'type checking switched off',
    within: 'text',
  },
  {
    check: 'settings',
    pattern:
      /^(?!.*\$schema).*(?<!["'`])["'`]https?:\/\/(?![{$%(\\<]|[^"'`\s]*\\|localhost|127\.|www\.w3\.org|schemas?\.|json-schema|github\.com|stackoverflow\.com|[\w.-]*\bexample\.|[\w.-]+\.(invalid|test|example)\b)[^"'`\s]+["'`]/,
    means: 'an address written into the code',
  },
  {
    check: 'tests-steady',
    pattern: /\bsleep\(\s*[\d.]|setTimeout\(|requests\.get\(\s*["']http|\b(assert|expect)\w*\b.*\b(now|Now)\(\)/,
    means: 'real time or network in a test',
    look: 'test',
  },
  {
    check: 'tests-bite',
    pattern: /@(pytest\.mark\.)?skip|\b(it|test|describe)\.(skip|only|todo)\(|\bt\.Skip\(|#\[ignore\]|\bxit\(/,
    means: 'a test that is skipped, or that hides others',
    look: 'test',
  },
  { check: 'no-dead-weight', pattern: /\b(TODO|FIXME|HACK|XXX)\b/, means: 'left for later', within: 'text' },
  {
    check: 'access',
    pattern:
      /@(app|router|bp|blueprint|api)\.(route|get|post|put|patch|delete)\(|\b(app|router|r|api|group|g|v\d)\.(get|post|put|patch|delete|GET|POST|PUT|PATCH|DELETE)\(\s*["'`]([/:*]|["'`]\s*,)|@(Get|Post|Put|Patch|Delete|Request)Mapping/,
    means: 'a route',
  },
  {
    check: 'keyboard',
    pattern: /<(div|span|i|li|img)\b[^>]*(onclick|onClick|\(click\)|@click|on:click)=|<img\b(?![^>]*\balt\b)[^>]*>/,
    means: 'clickable or an image, with no keyboard or text support',
    look: 'markup',
  },
  { check: 'data-checked', pattern: /\bdropna\(|errors\s*=\s*["'](coerce|ignore)["']|\bfillna\(/, means: 'bad data dropped or replaced' },
];

const FURTHEST = 25; // lines to read on for the end of a call or a block

/** The call that starts on line `i`: up to where its brackets close, and what comes right after them. */
function callAt(lines, i) {
  const text = lines.slice(i, i + FURTHEST).join('\n');
  let depth = 0;
  for (let at = text.indexOf('('); at >= 0 && at < text.length; at++) {
    if (text[at] === '(') depth++;
    else if (text[at] === ')' && --depth === 0) return { call: text.slice(0, at + 1), after: text.slice(at + 1) };
  }
  return { call: text, after: '' };
}

/** Line `i` with the deeper lines below it. */
function blockAt(lines, i) {
  const indent = lines[i].search(/\S/);
  const end = lines.slice(i + 1, i + FURTHEST).findIndex((l) => l.trim() && l.search(/\S/) <= indent);
  return lines.slice(i, end < 0 ? i + FURTHEST : i + 1 + end).join('\n');
}

const DECLARED =
  /\b(?:def|fun|func|function|fn|sub|void|abstract|override|virtual|static|public|private|protected|actual|expect)\b[^(=]*?([\w$]+)\s*(?:<[^>(]*>)?\(/;
const LIKE_A_METHOD = /^\s*(?:(?:async|static|readonly)\s+|[*#])*([\w$]+)\s*(?:<[^>(]*>)?\(/;

/** The line without the name of a function that it declares: `def fetch(key)` fetches nothing. */
function withoutDeclared(lines, i) {
  const line = lines[i];
  const declared = DECLARED.exec(line);
  if (declared) {
    const at = declared.index + declared[0].lastIndexOf(declared[1]); // the name itself, not the same letters in a type before it
    return `${line.slice(0, at)}_${line.slice(at + declared[1].length)}`;
  }
  const method = LIKE_A_METHOD.exec(line);
  const isMethod = method && !/^(if|for|while|switch|catch|return|function|await)$/.test(method[1]) && /^\s*(\{|:\s*[\w[{(])/.test(callAt(lines, i).after);
  return isMethod ? line.replace(method[1], '_') : line;
}

const PATTERN_CALL = /\b(re\.\w+|regexp\.\w+|Regex(::new|\.\w+)?|RegExp|Pattern\.\w+|preg_\w+)\(\s*[rR]?(["'`])(?:(?!\3).)*\3/g;

/** The line without the insides of its patterns. Code that looks for `eval(` runs nothing. */
function withoutPatterns(line, bare) {
  let out = line.replace(PATTERN_CALL, (call) => call.replace(/["'`].*/s, '""'));
  if (out !== line || !bare || !/\/.+\//.test(line)) return out;
  // In the bare line a pattern is blank, and so is a string. A pattern is the one that starts with a slash.
  for (const { index, 0: gap } of bare.matchAll(/ {2,}/g)) {
    const hidden = line.slice(index, index + gap.length).trim();
    if (/^\/[^/]/.test(hidden)) out = out.replace(hidden, () => '//');
  }
  return out;
}

const EXAMPLE = /^\s*(>>>|\.\.\. )/; // Python shows examples in its documents this way

/** Whether line `i` is a lead by this rule. */
function isLead({ pattern, unless, needs, whole }, lines, i, text, bare) {
  const line = lines[i];
  if (line.length > 500 || !pattern.test(line) || EXAMPLE.test(line) || !pattern.test(withoutDeclared(lines, i))) return false;
  if (!pattern.test(withoutPatterns(line, bare?.[i]))) return false;
  if (!unless && !needs) return true;
  const parts = { call: () => callAt(lines, i).call, block: () => blockAt(lines, i), file: () => text, near: () => lines.slice(i, i + 4).join('\n') };
  const around = whole ? parts[whole]() : line;
  return !unless?.test(around) && (needs?.test(around) ?? true);
}

const MARKUP = /\.(html?|jsx|tsx|vue|svelte|ts|js)$/;
const PER_CHECK = 4; // leads to show with their line
const FILES_AFTER = 20; // files to name after those
const LINES_AFTER = 6; // and lines in each of them

/**
 * Every lead: `found` has them for each check, `doubtsByFile` the checks that each file is a lead for. `others` are the leads that come
 * from more than one line.
 */
export function findLeads(files, code, changed, others) {
  const roles = {
    source: code.filter((f) => f.role === 'source'),
    test: code.filter((f) => f.role === 'test'),
    all: files.filter((f) => f.text && worthReading(f.path)),
    manifest: files.filter((f) => f.text && /(^|\/)package\.json$/.test(f.path) && worthReading(f.path)),
    markup: files.filter((f) => f.text && MARKUP.test(f.path) && worthReading(f.path) && !isTest(f.path)),
  };
  const found = {};
  for (const { check, ...place } of others) if (!changed || changed.includes(place.path)) (found[check] ??= []).push(place);
  for (const rule of LEADS) {
    for (const f of roles[rule.look ?? 'source']) {
      if ((rule.langs && !rule.langs.includes(f.lang.name)) || (changed && !changed.includes(f.path))) continue;
      const text = f[rule.within ?? 'code'] ?? f.text;
      if (!new RegExp(rule.pattern, `${rule.pattern.flags}m`).test(text)) continue; // most files have none
      const lines = text.split('\n');
      const show = rule.within === 'bare' ? f.code.split('\n') : lines;
      const bare = f.lang?.regex ? f.bare?.split('\n') : null;
      lines.forEach((_, i) => {
        if (isLead(rule, lines, i, text, bare)) (found[rule.check] ??= []).push({ path: f.path, n: i + 1, means: rule.means, line: show[i] });
      });
    }
  }
  const doubtsByFile = new Map();
  for (const [check, all] of Object.entries(found)) for (const { path } of all) doubtsByFile.set(path, (doubtsByFile.get(path) ?? new Set()).add(check));
  return { found, doubtsByFile };
}

/**
 * What to show of them, for each check: { total, shown, rest, isShort }. Those in the files that matter most (`read`, in order) come first.
 * `rest` names where more of them are, as `path:3,9`, and `isShort` says that it doesn't name them all. With `isAll`, all are shown.
 */
export function leadsToShow(found, read, isAll = false) {
  const rank = new Map(read.map((f, i) => [f.path, i]));
  const place = (lead) => rank.get(lead.path) ?? Infinity;
  const inWords = (check, { path, n, means, line }) => ({
    where: n ? `${path}:${n}` : path,
    means,
    line: hideSecrets(line, { path, strict: check === 'secrets' })
      .trim()
      .slice(0, 100),
  });
  const forCheck = ([check, list]) => {
    const all = [...list].sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
    const first = isAll ? all : spread(all, PER_CHECK);
    return [check, { total: all.length, shown: first.map((lead) => inWords(check, lead)), ...byFile(all.filter((lead) => !first.includes(lead))) }];
  };
  return Object.fromEntries(Object.entries(found).map(forCheck));
}

/** `path:3,9` for the first few files, and whether that names them all. */
function byFile(leads) {
  const files = new Map();
  for (const { path, n } of leads) files.set(path, [...(files.get(path) ?? []), n].filter(Boolean));
  const lines = (list) => (list.length ? `:${list.slice(0, LINES_AFTER).join(',')}${list.length > LINES_AFTER ? ',…' : ''}` : '');
  const isShort = files.size > FILES_AFTER || [...files.values()].some((list) => list.length > LINES_AFTER);
  return { rest: [...files].slice(0, FILES_AFTER).map(([path, list]) => path + lines(list)), isShort };
}

/** The first few, taking a different file and meaning each time while there are any. */
function spread(all, n) {
  const groups = new Map();
  for (const lead of all) {
    const key = `${lead.means} ${lead.path}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(lead);
  }
  const picked = [];
  for (let round = 0; picked.length < Math.min(n, all.length); round++) {
    for (const g of groups.values()) if (g[round] && picked.length < n) picked.push(g[round]);
  }
  return picked;
}
