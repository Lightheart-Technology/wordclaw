import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { plan } from './release.mjs';

const script = fileURLToPath(new URL('./release.mjs', import.meta.url));

test('conventional commits select the highest bump and retain breaking change notes', () => {
    const next = (...messages) => plan('v1.55.2', messages.map(message => ({ message, sha: 'a'.repeat(40) })));
    assert.equal(next('docs: typo', 'ci: checks', 'chore(release): 1.55.2'), null);
    for (const kind of ['perf', 'fix', 'revert']) {
        assert.equal(next(kind + '(ui): update').version, '1.55.3');
    }
    assert.equal(next('fix: typo', 'feat(ui): add filters').version, '1.56.0');
    assert.equal(next('feat: add filters', 'fix(api)!: remove old field').version, '2.0.0');
    const breaking = next('refactor: rename\n\nBREAKING CHANGE: migrate the schema');
    assert.equal(breaking.version, '2.0.0');
    assert.match(breaking.notes, /migrate the schema/);
    assert.throws(() => plan('v2.0.0-beta.1', []));
});

function fixture(t) {
    const cwd = mkdtempSync(join(tmpdir(), 'checked-release-'));
    t.after(() => rmSync(cwd, { force: true, recursive: true }));
    const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    const write = (file, data) => writeFileSync(join(cwd, file), data);
    const read = file => readFileSync(join(cwd, file), 'utf8');
    const commit = message => {
        git('add', 'package.json', 'package-lock.json', 'CHANGELOG.md');
        git('commit', '--quiet', '--allow-empty', '-m', message);
    };
    const run = (mode, expectedError) => {
        const env = { ...process.env, GITHUB_OUTPUT: join(cwd, 'outputs') };
        write('outputs', '');
        const result = spawnSync(process.execPath, [script, mode], { cwd, env, encoding: 'utf8' });
        if (expectedError) {
            assert.notEqual(result.status, 0);
            assert.match(result.stderr, expectedError);
            return;
        }
        assert.equal(result.status, 0, result.stderr);
        return read('outputs').trim();
    };
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Release Test');
    git('config', 'user.email', 'test@example.invalid');
    git('config', 'commit.gpgsign', 'false');
    const version = '1.55.0';
    write('package.json', JSON.stringify({ version }));
    write('package-lock.json', JSON.stringify({ version, packages: { '': { version } } }));
    write('CHANGELOG.md', 'Previous changes\n');
    commit('chore(release): 1.55.0');
    git('tag', 'v1.55.0');
    return { git, read, write, commit, run };
}

test('prepare a branch, check the PR merge, publish once, and skip reruns', t => {
    const { git, read, commit, run } = fixture(t);
    commit('ci: verify versions');
    assert.equal(run('prepare'), 'action=none');
    commit('feat(api): add filters');
    assert.equal(run('check'), 'action=none');
    assert.equal(git('diff'), '');
    git('switch', '-q', '-c', 'release/test');
    assert.equal(run('prepare'), 'action=branch\nversion=1.56.0');
    assert.equal(JSON.parse(read('package-lock.json')).packages[''].version, '1.56.0');
    assert.match(read('CHANGELOG.md'), /v1\.55\.0\.\.\.v1\.56\.0/);
    commit('chore(release): 1.56.0');
    git('switch', '-q', 'main');
    git('merge', '--no-ff', '-q', 'release/test', '-m', 'Merge version PR');
    assert.equal(run('check'), 'action=publish\nversion=1.56.0');
    assert.equal(run('prepare'), 'action=publish\nversion=1.56.0');
    assert.match(read('release-notes.md'), /add filters/);
    git('tag', 'v1.56.0');
    assert.equal(run('prepare'), 'action=none');
});

test('reject stale notes, missing lock updates and an arbitrary version bump', t => {
    const { write, commit, run } = fixture(t);
    commit('fix: first change');
    run('prepare');
    commit('chore(release): 1.55.1');
    commit('fix: second change');
    run('check', /Stale or incomplete/);
    write('package.json', '{"version":"2.0.0"}');
    run('check', /lockfile version mismatch/);
    write('package-lock.json', '{"version":"2.0.0","packages":{"":{"version":"2.0.0"}}}');
    run('check', /Unexpected release version/);
});
