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
  it('finds disclosure rules and limits with line links', () => {
    const r = analysePolicies([
      src(
        'AI_POLICY.md',
        'We support AI tools.\n\nAI-generated content must be clearly disclosed (e.g. in the PR template).\n\nWe do not accept contributions created by fully autonomous agents.\n',
      ),
    ]);
    // Refusing only fully autonomous agents is a limit, not a ban; disclosure outranks it.
    expect(r.ai.stance).toBe('disclosure');
    expect(r.ai.disclosure).toBe(true);
    const prohib = r.ai.quotes.find((q) => /autonomous/.test(q.text))!;
    expect(prohib.url).toBe('https://github.com/o/r/blob/main/AI_POLICY.md#L5');
  });

  it('reads a blanket refusal of AI contributions as a ban', () => {
    // yt-dlp, localsend
    for (const text of [
      'This project strictly forbids the usage of LLMs, agents, or any other AI tools for any kind of contribution.',
      'LocalSend disallows AI generated contributions unless:\n\n- they are bug fixes or\n- very small',
    ]) {
      expect(analysePolicies([src('CONTRIBUTING.md', text)]).ai.stance).toBe('prohibited');
    }
  });

  it('reads a refusal narrowed to some AI use as a limit, not a ban', () => {
    // immich, neovim
    for (const text of [
      'Using LLMs to fix issues labelled as "good first issue" is forbidden, and those PRs will be closed automatically.',
      'Do not send AI "one-shot" PRs.',
    ]) {
      expect(analysePolicies([src('CONTRIBUTING.md', text)]).ai.stance).toBe('restricted');
    }
  });

  it('does not read "not banned" as a ban', () => {
    // rust-lang/rust
    const r = analysePolicies([
      src('.github/pull_request_template.md', 'LLM contributions are not banned, but are held to a higher standard of review and correctness.\n'),
    ]);
    expect(r.ai.stance).toBe('restricted');
  });

  it('reads a threat to close undisclosed AI work as a disclosure rule', () => {
    // denoland/deno
    const r = analysePolicies([src('.github/CONTRIBUTING.md', 'There is no penalty for using AI tools, but PRs will be rejected if there is suspicion of undisclosed AI usage.\n')]);
    expect(r.ai.stance).toBe('disclosure');
  });

  it('does not read "no disclosure is required" as a disclosure rule', () => {
    // openclaw/openclaw
    let r = analysePolicies([src('CONTRIBUTING.md', '## AI-assisted PRs\n\nNo AI-assistance label or disclosure is required.\n')]);
    expect(r.ai.stance).toBe('welcome');
    expect(r.ai.disclosure).toBe(false);
    // heygen-com/hyperframes: the limit still stands, but nothing has to be disclosed.
    r = analysePolicies([
      src(
        'CONTRIBUTING.md',
        "If you used AI to help write a PR, there is no need to disclose it — we review all code on its merits.\n\nDo not submit AI-generated code you don't understand.\n",
      ),
    ]);
    expect(r.ai.stance).toBe('restricted');
    expect(r.ai.disclosure).toBe(false);
  });

  it('recognises an explicit welcome of AI-assisted work', () => {
    // vercel/next.js
    const r = analysePolicies([
      src('.github/pull_request_template.md', 'We encourage you to use AI to assist you in researching, creating, and reviewing changes.\n'),
    ]);
    expect(r.ai.stance).toBe('welcome');
    expect(r.ai.quotes).toHaveLength(1);
  });

  it('keeps CLA sentences under an AI heading out of the AI rules', () => {
    // debpalash/VoiceStudio
    const r = analysePolicies([
      src(
        'CONTRIBUTING.md',
        '### Contributing with AI agents\n\nKeep one open PR per head commit. CLA checks reject duplicate heads because GitHub commit statuses are shared by SHA.\n',
      ),
    ]);
    expect(r.ai.stance).toBe('none');
    expect(r.cla).toHaveLength(1);
  });

  it('splits a CLA sentence from an AI question in the same blockquote', () => {
    // debpalash/VoiceStudio
    const r = analysePolicies([
      src('CONTRIBUTING.md', '> Every other human commit author must also sign the CLA before the check passes.\n>\n> Using an AI coding agent?\n'),
    ]);
    expect(r.ai.stance).toBe('none');
    expect(r.cla).toHaveLength(1);
  });

  it('quotes sentences that name AI before ones that only sit under an AI heading', () => {
    // n8n-io/n8n
    const r = analysePolicies([
      src(
        'CONTRIBUTING.md',
        '#### Using AI Tools\n\nWe welcome AI-assisted contributions.\n\n- If you cannot, do not open the PR yet.\n- Do not submit raw AI model output as your PR description.\n',
      ),
    ]);
    expect(r.ai.stance).toBe('restricted');
    expect(r.ai.quotes[0].text).toBe('Do not submit raw AI model output as your PR description.');
  });

  it('quotes clear limits before sentences that only say "do not"', () => {
    // farion1231/cc-switch
    const r = analysePolicies([
      src(
        'CONTRIBUTING.md',
        'AI tools lower the cost of writing code — they do not lower the cost of reviewing it.\n\nPRs that appear to be unreviewed AI output may be closed at the maintainer\'s discretion.\n',
      ),
    ]);
    expect(r.ai.stance).toBe('restricted');
    expect(r.ai.quotes[0].text).toMatch(/^PRs that appear/);
  });

  it('recognises disclosure requests that never say "disclose"', () => {
    for (const [file, text] of [
      // kubernetes/kubernetes
      ['.github/PULL_REQUEST_TEMPLATE.md', '#### AI usage\n\nMention "YES" or "NO". If yes, briefly describe how AI was used.\n'],
      // axios/axios
      ['.github/PULL_REQUEST_TEMPLATE.md', 'If AI assisted with the changes or this pull request description, apply the existing ai-assisted repository label.\n'],
      // paperclipai/paperclip
      ['.github/PULL_REQUEST_TEMPLATE.md', 'Specify which AI model was used to produce or assist with this change.\n'],
      // Significant-Gravitas/AutoGPT
      ['.github/PULL_REQUEST_TEMPLATE.md', '### Agents used\n\nList each agent platform with its model name/version (e.g. Claude Code with Claude Opus 4.1).\n'],
    ]) {
      expect(analysePolicies([src(file, text)]).ai.stance, text).toBe('disclosure');
    }
  });

  it('recognises limits phrased without prohibition words', () => {
    for (const [file, text] of [
      // nodejs/node
      ['CONTRIBUTING.md', 'Pull requests containing AI-generated code the contributor has not personally understood, tested, and verified will likely be closed without review.'],
      // pingdotgg/t3code
      ['CONTRIBUTING.md', 'We close PRs when the author says that a Gemini model or Muse Wonder wrote any of the code.'],
      // microsoft/PowerToys
      ['.github/pull_request_template.md', 'AI tools and agents: Do NOT write the Summary, Detailed Description, or Validation Steps sections.'],
      // langgenius/dify
      ['CONTRIBUTING.md', 'AI tools are welcome, but you are responsible for understanding and verifying every change you submit.'],
      // n8n-io/n8n: "explain what it does" is not a disclosure request.
      ['CONTRIBUTING.md', 'You must understand every line you submit and be able to explain what it does and how it fits the rest of the system, without the AI.'],
      // microsoft/terminal
      ['CONTRIBUTING.md', 'If you use AI when contributing or interacting in this repository, please read and follow our AI Usage Policy.'],
      // odysseus-dev/odysseus: an attestation checkbox, not a statement of use
      ['.github/pull_request_template.md', '- [ ] I am not an LLM agent submitting a bulk PR.'],
      // flutter/flutter
      ['.github/PULL_REQUEST_TEMPLATE.md', '- [ ] I read the AI contribution guidelines and understand my responsibilities, or I am not using AI tools.'],
      // zed-industries/zed: labelling only applies if you choose to share chat output
      ['CONTRIBUTING.md', "If you think it's helpful to share context from a chat with an LLM, put it in a quote block and disclose it as AI-generated."],
      // rustdesk/rustdesk: naming the models that reviewed the diff is not disclosure
      ['.github/pull_request_template.md', '## AI cross-review\n\nReviewers can be wrong, so do not apply AI findings blindly.\n\nUnder "Models used", name each model\'s exact version and reasoning effort.\n'],
    ]) {
      expect(analysePolicies([src(file, text)]).ai.stance, text).toBe('restricted');
    }
  });

  it('does not read "must say what you want to do" under an AI heading as disclosure', () => {
    // farion1231/cc-switch
    const r = analysePolicies([
      src('CONTRIBUTING.md', '## AI-assisted contributions\n\nThe Human Note section must say, in your own words, what you want to do. It must not be AI-generated.\n'),
    ]);
    expect(r.ai.stance).toBe('restricted');
    expect(r.ai.disclosure).toBe(false);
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

  it('does not count product descriptions, code paths or the text cursor as AI rules', () => {
    for (const text of [
      // nvm-sh/nvm
      'For example, if you moved the cursor to the end of a line, explain if you used the mouse.',
      // ollama/ollama
      '- llm/backend/mlx: support the llama architecture',
      // huggingface/transformers
      'For causal language models, inherit from the causal LM tester where possible.',
      // NousResearch/hermes-agent
      "Include helper scripts for complex logic — don't expect the LLM to write parsers inline every time.",
      // infiniflow/ragflow
      '- Not verified: what you did not run and why (needs a real LLM or GPU).',
      // langgenius/dify
      'We have grand ambitions to design the most intuitive workflow for building and managing LLM applications.',
    ]) {
      expect(analysePolicies([src('CONTRIBUTING.md', text)]).ai.stance, text).toBe('none');
    }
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
