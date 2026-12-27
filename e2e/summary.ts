// Prints what was tested and how it ended.
import { execSync } from 'node:child_process';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestError, TestResult } from '@playwright/test/reporter';

const say = (s = '') => process.stdout.write(`${s}\n`);
const paint = (code: number, s: string) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[${code}m${s}\x1b[0m` : s);
// eslint-disable-next-line no-control-regex
const plain = (s = '') => s.replace(/\x1b\[[0-9;]*m/g, '');
const git = (args: string) => { try { return execSync(`git ${args}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };

export default class Summary implements Reporter {
  private suite!: Suite;
  private started = Date.now();
  private outside: string[] = [];

  onBegin(_config: FullConfig, suite: Suite) {
    this.suite = suite;
    say(`\nTesting ${suite.allTests().length} steps in a real browser, on a throwaway database…\n`);
  }

  onTestEnd(test: TestCase, result: TestResult) {
    if (result.status === 'passed') say(`  ${paint(32, 'ok')}    ${test.title}`);
    else if (result.status !== 'skipped') say(`  ${paint(31, 'FAIL')}  ${test.title}`);
  }

  /** The test server says here why it could not start. */
  onStdErr(chunk: string | Buffer, test?: TestCase) { if (!test) this.outside.push(plain(String(chunk)).trim()); }

  onError(e: TestError) { this.outside.push(plain(e.message)); }

  onEnd(run: FullResult) {
    const tests = this.suite?.allTests() ?? [];
    const last = (t: TestCase) => t.results.at(-1);
    const passed = tests.filter((t) => last(t)?.status === 'passed');
    const failed = tests.filter((t) => last(t) && !['passed', 'skipped'].includes(last(t)!.status));
    const missed = tests.length - passed.length - failed.length;
    const line = '─'.repeat(72);

    say(`\n${line}\nWHAT WAS TESTED\n${line}`);
    for (const flow of new Set(tests.map((t) => t.parent))) {
      say(`\n${flow.title}`);
      for (const t of flow.allTests()) {
        const s = last(t)?.status;
        const mark = s === 'passed' ? paint(32, 'ok        ') : !s || s === 'skipped' ? paint(33, 'not tested') : paint(31, 'FAILED    ');
        say(`  ${mark}  ${t.title}${s === 'passed' ? paint(90, `  (${(last(t)!.duration / 1000).toFixed(1)} s)`) : ''}`);
      }
    }
    const good = run.status === 'passed' && tests.length > 0 && passed.length === tests.length;
    if (!good) {
      say(`\n${line}\nWHAT WENT WRONG\n${line}`);
      for (const t of failed) {
        const r = last(t)!;
        say(`\n${t.parent.title} > ${t.title}`);
        for (const e of r.errors) say(plain(e.message ?? '').split('\n').filter((l) => l.trim()).slice(0, 8).map((l) => `  ${l}`).join('\n'));
        const at = r.errors.find((e) => e.location)?.location;
        if (at) say(`  In ${at.file}:${at.line}`);
        for (const a of r.attachments) if (a.contentType === 'image/png' && a.path) say(`  What ${a.name} saw: ${a.path}`);
      }
      for (const e of this.outside) say(`\n${e}`);
      if (failed.length) say('\nPictures and details: npx playwright show-report data/e2e/report');
    }

    const commit = [git('rev-parse --abbrev-ref HEAD'), git('rev-parse --short HEAD')].filter(Boolean).join(' ');
    say(`\n${line}`);
    say(`Tested version: ${commit || 'unknown'}${git('status --porcelain') ? ', plus changes that are not committed' : ''}`);
    say('Not covered:    emails, eSewa and Khalti payments');
    say(`${passed.length} of ${tests.length} passed${failed.length ? `, ${failed.length} failed` : ''}${missed ? `, ${missed} not tested` : ''}, in ${Math.round((Date.now() - this.started) / 1000)} s`);
    say(good ? paint(32, 'RESULT: PASSED. The main flows work.') : paint(31, tests.length ? 'RESULT: FAILED. Do not deploy this version.' : 'RESULT: NOT TESTED. The test site did not start.'));
    say(line);
  }

  printsToStdio() { return true; }
}
