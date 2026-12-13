import { relative } from 'node:path';
import type { Reporter, TestCase, TestModule } from 'vitest/node';

/** A single test slower than this is flagged. Speed it up rather than raising its time limit. */
export const slowTestLimitMs = 2_000;
const slowestShownInCi = 10;

interface TestTiming {
  readonly name: string;
  readonly file: string;
  readonly durationMs: number;
}

function timingOf(test: TestCase): TestTiming {
  return {
    name: test.fullName,
    file: relative(process.cwd(), test.module.moduleId),
    durationMs: test.diagnostic()?.duration ?? 0,
  };
}

function timingsOf(testModules: ReadonlyArray<TestModule>): TestTiming[] {
  const timings: TestTiming[] = [];
  for (const testModule of testModules) {
    for (const test of testModule.children.allTests()) timings.push(timingOf(test));
  }
  return timings.sort((first, second) => second.durationMs - first.durationMs);
}

function describeTiming(timing: TestTiming): string {
  return `${String(Math.round(timing.durationMs)).padStart(6)} ms  ${timing.file} > ${timing.name}`;
}

/** Escapes a GitHub Actions annotation message, whose `%`, CR and LF are control characters. */
function annotationText(text: string): string {
  return text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

function flagSlowTests(slow: readonly TestTiming[]): void {
  if (slow.length === 0) return;
  console.log(`\nTests over ${String(slowTestLimitMs)} ms (speed them up; see src/test/user-event.ts):`);
  for (const timing of slow) console.log(describeTiming(timing));
  if (!process.env.GITHUB_ACTIONS) return;
  // Annotations put the slow tests on the pull request's checks page without failing the run, since runner speed
  // varies from run to run.
  for (const timing of slow) {
    const message = annotationText(`${timing.name} took ${String(Math.round(timing.durationMs))} ms`);
    console.log(`::warning file=${timing.file},title=Slow test::${message}`);
  }
}

/**
 * Lists the slowest web tests after a run and flags every test over the 2 second limit.
 *
 * Locally it prints only the flagged tests; in CI it also lists the slowest few, so a pull request that slows the
 * suite shows it in the job log.
 */
export class SlowTestsReporter implements Reporter {
  onTestRunEnd(testModules: ReadonlyArray<TestModule>): void {
    const timings = timingsOf(testModules);
    if (process.env.CI) {
      console.log(`\nSlowest ${String(slowestShownInCi)} tests:`);
      for (const timing of timings.slice(0, slowestShownInCi)) console.log(describeTiming(timing));
    }
    flagSlowTests(timings.filter((timing) => timing.durationMs > slowTestLimitMs));
  }
}
