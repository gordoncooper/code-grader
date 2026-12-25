// What each file is: the project's own or not, source, test or something beside them, and what is in it.
import { functionsIn, languageOf, strip } from './code.mjs';

const IGNORED =
  /(^|\/)(node_modules|bower_components|vendor|third_party|dist|build|target|out|coverage|\.git|\.venv|venv|__pycache__|\.next|\.tox|site-packages)\//;
const GENERATED = /\.min\.(js|css)$|\.(pb|generated|g|gen|freezed|designer)\.\w+$|_pb2\.py$/i;
export const LOCKFILE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|.*\.lock|go\.sum)$/;
const TEST_PATH =
  /(^|\/)(tests?|test-d|__tests__|specs?|e2e|testdata|fixtures?|testing|features\/(steps|support|step_definitions))\/|(^|\/)[\w.-]*Tests?\/|(_test|_spec|\.test|\.spec|\.cy|-test|\.test-d)\.\w+$|(^|\/)(tests?|test_[^/]+|conftest|unit_test[^/]*|test-setup)\.\w+$|(Test|Tests|IT)\.(java|kt|cs|scala|php|swift)$/;
const ASIDE_FOLDER =
  /(^|\/)([\w-]+\.)?(examples?|samples?|docs?([-_](theme|site|website|src|source|assets|templates?|overrides|build))?|bench(marks?)?|profiling|demos?)\//i;
const ASIDE_FILE =
  /(^|\/)migrations\/|(^|\/)[^/]+\.config\.\w+$|(^|\/)(setup|conf)\.py$|^build\.rs$|\.gradle\.kts$|(^|\/)Package\.swift$|(^|\/)(gradlew|mvnw|configure|config\.(guess|sub)|install-sh|ltmain\.sh|depcomp|missing|test-driver)$|^millw?$|\wBench(marks?)?\.(php|java|kt|cs|scala|swift)$/;

/** Whether a file is the project's own: not installed, built or generated. */
export const isOwn = (path) => !IGNORED.test(path) && !GENERATED.test(path);

/** A path as the project lists it: `old` for `./old/`, `/old` and `old/**`. */
export const tidyPath = (path) => path.replace(/^(\.?\/)+|^\.$/, '').replace(/(\/\**)+$/, '');

/** A line break or another hidden character. Nobody can cite a file with one in its name, and in a list it could look like a line of ours. */
export const HIDDEN = /[\x00-\x1f\x7f\u2028\u2029]/;

export const worthReading = (path) => isOwn(path) && !LOCKFILE.test(path);

/** The path without Java's package folders: `org/springframework/samples/petclinic` holds no samples. */
const placeOf = (path) => path.replace(/((^|\/)src\/\w+\/(java|kotlin|scala|groovy)\/).*\//, '$1');
export const isTest = (path) => TEST_PATH.test(placeOf(path));
/** Beside the product: examples, documents, set-up. Inside src/ a folder called benchmark is the product. */
export const isAside = (path) => ASIDE_FILE.test(path) || ASIDE_FOLDER.test(placeOf(path).replace(/((^|\/)(src|lib|app)\/).*$/, '$1'));

export const isSource = (path) => worthReading(path) && !isTest(path) && !isAside(path);

const RUST_TESTS = /^#\[cfg\(test\)\]\s*\n\s*mod \w+ \{[^]*$|^#\[(?:\w+::)?test\]\n(?:#\[.*\]\n)*(?:async )?fn [^]*?\n\}$/gm;

/** Rust keeps tests in the source files, so those lines are split off as a test file of their own. Both keep their line numbers. */
function splitInlineTests(file) {
  if (file.lang.name !== 'Rust' || file.role !== 'source') return [file];
  const blank = (s) => s.replace(/[^\n]/g, '');
  let test = '';
  let from = 0;
  const text = file.text.replace(RUST_TESTS, (found, at) => {
    test += blank(file.text.slice(from, at)) + found;
    from = at + found.length;
    return blank(found);
  });
  return test
    ? [
        { ...file, text },
        { ...file, text: test, role: 'test' },
      ]
    : [file];
}

/** Every file that holds code, with its role (source, test or aside), stripped text and line count. */
export function readCode(files) {
  const code = files
    .filter((f) => f.text && worthReading(f.path))
    .map((f) => ({ ...f, lang: languageOf(f.path, f.text), role: isTest(f.path) ? 'test' : isAside(f.path) ? 'aside' : 'source' }))
    .filter((f) => f.lang);
  const isAllAside = !code.some((f) => f.role === 'source'); // a project of examples: they are what there is to grade
  return code
    .map((f) => (isAllAside && f.role === 'aside' ? { ...f, role: 'source' } : f))
    .flatMap(splitInlineTests)
    .map((f) => {
      const stripped = strip(f.text, f.lang);
      const units = f.role === 'source' ? functionsIn(stripped.bare, f.lang) : [];
      return { ...f, ...stripped, units, lines: stripped.code.split('\n').filter((l) => l.trim()).length };
    });
}

const COMMENT = /^\s*(\/\/|\/?\*+|#|--|;|<!--)+\s*/;
const SAYS_GENERATED =
  /^((this|the following) )?((file|code|module|class) )?((is|was|has been) )?(an? )?(auto(matically)?[- ]?)?generated( (by|from)\b| (file|code)$|$)/i;
const SAYS_BUILT = /^(generated (by|from|with|using|on)|(built|compiled) (by|from|with|using))\b/i;
const LEAVE_ALONE = /\b(do not|don't) (edit|modify|change)\b/i;

/** Whether a tool wrote this file: its code has very long lines throughout, or its first lines say so. A comment that only talks about generating doesn't count. */
export function isGenerated({ path, text }) {
  if (languageOf(path, text) && text.length > 5000 && text.length / text.split('\n').length > 250) return true;
  return text
    .split('\n', 5)
    .filter((line) => COMMENT.test(line))
    .some((line) => {
      const says = line
        .replace(COMMENT, '')
        .split(/[.,;:!-]+(?:\s+|$)/)
        .map((s) => s.trim());
      return /@generated\b/.test(line) || says.some((s) => SAYS_GENERATED.test(s)) || (LEAVE_ALONE.test(line) && says.some((s) => SAYS_BUILT.test(s)));
    });
}

/** What a machine settled about a check: the answer, why, and where to see it. */
export const verdict = (v, note, where = []) => ({ verdict: v, note, where });
