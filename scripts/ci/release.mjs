import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const read = file => readFileSync(file, 'utf8');
const repo = 'https://github.com/Lightheart-Technology/wordclaw';

export function plan(tag, commits) {
    assert.match(tag, /^v\d+\.\d+\.\d+$/);
    const [major, minor, patch] = tag.slice(1).split('.').map(Number);
    const changes = [];
    let bump = 0;
    for (const { sha, message } of commits) {
        const [title] = message.split('\n');
        const match = /^([a-z]+)(?:\([^)]+\))?(!)?:\s+/.exec(title);
        if (!match) continue;
        const breaking = message.match(/^BREAKING[ -]CHANGE:\s*(.+)$/m);
        const level = match[2] || breaking ? 3 : match[1] === 'feat' ? 2 :
            ['fix', 'perf', 'revert'].includes(match[1]) ? 1 : 0;
        if (!level) continue;
        bump = Math.max(bump, level);
        changes.push('* ' + title + ' ([' + sha.slice(0, 7) + '](' + repo + '/commit/' + sha + '))' +
            (breaking ? '\n  **Breaking change** ' + breaking[1] : ''));
    }
    if (!bump) return null;
    const version = [null, [major, minor, patch + 1], [major, minor + 1, 0], [major + 1, 0, 0]][bump].join('.');
    const header = '## [' + version + '](' + repo + '/compare/' + tag + '...v' + version + ')';
    const notes = changes.join('\n');
    return { version, notes, section: header + '\n\n' + notes + '\n\n' };
}

export function release(mode) {
    assert(['check', 'prepare'].includes(mode));
    const tag = git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', '--first-parent', 'HEAD').trim();
    const log = git('log', '--no-merges', '-z', '--format=%H%x00%B', tag + '..HEAD');
    const parts = log.split('\0');
    const commits = [];
    for (let i = 0; i + 1 < parts.length; i += 2) commits.push({ sha: parts[i], message: parts[i + 1] });
    const next = plan(tag, commits);
    const pkg = JSON.parse(read('package.json'));
    const lock = JSON.parse(read('package-lock.json'));
    assert.equal(lock.version, pkg.version, 'Root lockfile version mismatch');
    assert.equal(lock.packages[''].version, pkg.version, 'Locked package version mismatch');
    const history = read('CHANGELOG.md');
    if (pkg.version !== tag.slice(1)) {
        assert.equal(pkg.version, next?.version, 'Unexpected release version');
        assert.equal(history, next.section + git('show', tag + ':CHANGELOG.md'), 'Stale or incomplete release notes');
        if (mode === 'prepare') writeFileSync('release-notes.md', next.notes + '\n');
        return { action: 'publish', version: next.version };
    }
    assert.equal(history, git('show', tag + ':CHANGELOG.md'), 'Changelog changed outside the release process');
    if (!next || mode === 'check') return { action: 'none' };

    pkg.version = lock.version = lock.packages[''].version = next.version;
    for (const [file, value] of [['package.json', pkg], ['package-lock.json', lock]]) {
        writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
    }
    writeFileSync('CHANGELOG.md', next.section + history);
    return { action: 'branch', version: next.version };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const result = release(process.argv[2]);
    console.log(result);
    if (process.env.GITHUB_OUTPUT) {
        for (const [key, value] of Object.entries(result)) appendFileSync(process.env.GITHUB_OUTPUT, key + '=' + value + '\n');
    }
}
