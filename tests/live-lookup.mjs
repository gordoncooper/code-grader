// Asks the real lists about one version with a well-known hole for each ecosystem. That shows whether the names and versions that
// deps.mjs reads out of lock files are the ones the lists use. Run it by hand or in CI: node tests/live-lookup.mjs
import assert from 'node:assert/strict';
import { nodeTools } from '../src/cli.mjs';
import { lockedIn } from '../src/deps.mjs';
import { knownHoles } from '../src/holes.mjs';

const LOCKS = {
  'package-lock.json': '{"packages": {"node_modules/minimist": {"version": "1.2.0"}}}',
  'requirements.txt': 'gunicorn==21.2.0\n',
  'Cargo.lock': '[[package]]\nname = "smallvec"\nversion = "1.6.0"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n',
  'go.mod': 'module x\n\nrequire golang.org/x/net v0.10.0\n',
  'Gemfile.lock': 'GEM\n  specs:\n    rack (2.2.3)\n',
  'composer.lock': '{"packages": [{"name": "guzzlehttp/psr7", "version": "v1.8.3"}]}',
  'App.csproj': '<PackageReference Include="Newtonsoft.Json" Version="12.0.3" />',
  'pubspec.lock':
    'packages:\n  http:\n    dependency: "direct main"\n    description:\n      url: "https://pub.dev"\n    source: hosted\n    version: "0.13.2"\n',
  'pom.xml': '<dependency><groupId>org.apache.logging.log4j</groupId><artifactId>log4j-core</artifactId><version>2.14.1</version></dependency>',
  'Package.resolved': '{"pins": [{"location": "https://github.com/apple/swift-nio-http2.git", "state": {"version": "1.19.1"}}]}',
  'mix.lock': '%{\n  "phoenix": {:hex, :phoenix, "1.6.13", "x"},\n}\n',
};

const { ask } = await nodeTools();
const packages = lockedIn(Object.entries(LOCKS).map(([path, text]) => ({ path, text })));
assert.equal(packages.length, Object.keys(LOCKS).length);
const { holes, from, missed } = knownHoles(packages, ask);
console.log(`Asked ${from.join(' and ') || 'nobody'}${missed.length ? `; nobody answered about ${missed.join(', ')}` : ''}`);
for (const pkg of packages.filter((p) => !missed.includes(p.ecosystem))) {
  const [hole] = holes.filter((h) => h.pkg === pkg);
  assert.ok(hole, `${pkg.ecosystem}: ${pkg.name} ${pkg.version} has a known hole, and the list has none under that name`);
  console.log(`${pkg.ecosystem}: ${pkg.name} ${pkg.version}: ${hole.level ?? 'not rated'}, ${hole.id}, fixed in ${hole.fixedIn || '?'}`);
}
