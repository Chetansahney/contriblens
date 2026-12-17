import { describe, expect, it } from 'vitest';
import { analysePolicies, cleanQuote, segment, splitSentences } from '../src/core/policy';

const src = (path: string, text: string) => ({ path, url: `https://github.com/o/r/blob/main/${path}`, text });

describe('splitSentences', () => {
  it('does not split on URLs, versions, e.g. or code spans', () => {
    const s = splitSentences(
      'Read the guide (https://numpy.org/devdocs/dev/index.html#guidelines) first. Name the model (e.g. `gpt-4.1-mini`, not just `gpt`). Done.',
    ).map((x) => x.text);
    expect(s).toEqual([
      'Read the guide (https://numpy.org/devdocs/dev/index.html#guidelines) first.',
      'Name the model (e.g. `gpt-4.1-mini`, not just `gpt`).',
      'Done.',
    ]);
  });
});

describe('segment', () => {
  it('tracks line numbers across wrapped paragraphs and skips code fences', () => {
    const text = ['# Title', '', 'First sentence wraps', 'onto line four. Second one', 'is here.', '```', 'Ignored. Code.', '```'].join('\n');
    const segs = segment(text);
    expect(segs.map((s) => [s.text, s.line])).toEqual([
      ['First sentence wraps onto line four.', 3],
      ['Second one is here.', 4],
    ]);
    expect(segs[0].heading).toBe('Title');
  });

  it('understands reStructuredText headings', () => {
    const segs = segment('Use of AI\n=========\n\nYou must say which tools you used.\n');
    expect(segs[0].heading).toBe('Use of AI');
  });
});

describe('cleanQuote', () => {
  it('strips markdown decoration', () => {
    expect(cleanQuote('- [x] **Please** read [the docs](https://x.y) and `run tests`')).toBe('Please read the docs and run tests');
  });
});

describe('analysePolicies', () => {
  it('finds prohibitions and disclosure rules with line links', () => {
    const r = analysePolicies([
      src(
        'AI_POLICY.md',
        'We support AI tools.\n\nAI-generated content must be clearly disclosed (e.g. in the PR template).\n\nWe do not accept contributions created by fully autonomous agents.\n',
      ),
    ]);
    expect(r.ai.stance).toBe('prohibited');
    expect(r.ai.disclosure).toBe(true);
    const prohib = r.ai.quotes.find((q) => /autonomous/.test(q.text))!;
    expect(prohib.url).toBe('https://github.com/o/r/blob/main/AI_POLICY.md#L5');
  });

  it('treats AI checkboxes in a PR template as a disclosure requirement', () => {
    const r = analysePolicies([
      src('.github/PULL_REQUEST_TEMPLATE.md', '- [ ] I did not use AI to develop this pull request.\n- [ ] I used AI to develop this pull request.\n'),
    ]);
    expect(r.ai.stance).toBe('disclosure');
  });

  it('uses the section heading as AI context', () => {
    const r = analysePolicies([src('CONTRIBUTING.md', '## Generative AI\n\nPlease tell us which tools helped you write the change.\n')]);
    expect(r.ai.stance).toBe('disclosure');
  });

  it('ignores table-of-contents links and reports passing mentions only when there is no rule', () => {
    const r = analysePolicies([
      src('CONTRIBUTING.md', '- [AI-Assisted Development](#ai-assisted-development)\n\nOur CI uses an AI reviewer to label issues sometimes.\n'),
    ]);
    expect(r.ai.stance).toBe('mentioned');
    expect(r.ai.quotes).toHaveLength(1);
  });

  it('does not mistake "said" or "maintain" for AI', () => {
    const r = analysePolicies([src('CONTRIBUTING.md', 'As said before, maintainers maintain the main branch carefully.\n')]);
    expect(r.ai.stance).toBe('none');
  });

  it('finds CLA and issue-first norms', () => {
    const r = analysePolicies([
      src(
        'CONTRIBUTING.md',
        'You must sign the Contributor License Agreement before we can merge.\n\nPlease comment on the issue and ask to be assigned before starting work.\n',
      ),
    ]);
    expect(r.cla).toHaveLength(1);
    expect(r.issueFirst).toHaveLength(1);
  });
});
