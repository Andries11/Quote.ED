// Ticket #599 (owner: "fix the smoke test workflow"). The workflow checked out whatever branch it was started from (master), so the smoke SCENARIOS
// never matched the release under test: the S07 fix (#594, in dev only) was not in master until the next release, and v0.9.2 failed S07 three
// times in a row on a scenario bug, not an app bug. Requirement: the scenarios come from the tested release's own source by default, and the
// person can choose another branch or tag (for example dev, for a scenario fix newer than the release). Checked statically; whether it works on
// GitHub is shown by a run (#599).
//   S1 an optional input `scenarios_ref` exists, empty by default
//   S2 a "pick" step runs BEFORE the checkout, works out the tag and the ref (the ref defaults to the tag) and gives both as outputs
//   S3 the checkout takes its ref from that step's output, never straight from an input (script-injection rule W3 of #48)
//   S4 the ref is checked against a safe character set before use
//   S5 the install step uses the picked tag; the latest release is looked up once, in the pick step
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const wf = readFileSync('.github/workflows/smoke-installer.yml', 'utf8').replace(/\r\n/g, '\n');
const at = (s: string) => wf.indexOf(s);

describe('smoke-installer scenarios come from the tested release (#599)', () => {
  it('S1 optional scenarios_ref input, empty by default', () => {
    expect(wf).toMatch(/scenarios_ref:\n\s+description: [^\n]+\n\s+required: false\n\s+default: ''/);
  });
  it('S2 a pick step comes before the checkout and defaults the ref to the tag', () => {
    expect(at('id: pick')).toBeGreaterThan(0);
    expect(at('id: pick')).toBeLessThan(at('actions/checkout@'));
    expect(wf).toContain('SCENARIOS_INPUT: ${{ inputs.scenarios_ref }}');
    expect(wf).toMatch(/\$ref = \$env:SCENARIOS_INPUT\n\s+if \(-not \$ref\) \{ \$ref = \$tag \}/);
    expect(wf).toContain('"ref=$ref"');
  });
  it('S3 checkout uses the step output, not an input', () => {
    expect(wf).toMatch(/actions\/checkout@[^\n]+\n\s+with:\n\s+ref: \$\{\{ steps\.pick\.outputs\.ref \}\}/);
    expect(wf).not.toMatch(/ref: \$\{\{\s*inputs\./);
  });
  it('S4 the ref is validated', () => {
    expect(wf).toContain("'^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$'");
  });
  it('S5 the latest release is looked up once, in the pick step', () => {
    expect(wf.match(/releases\/latest/g)).toHaveLength(1);
    expect(at('releases/latest')).toBeLessThan(at('actions/checkout@'));
    expect(wf).toContain('TAG: ${{ steps.pick.outputs.tag }}');
  });
});
