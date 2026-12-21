import type { AiStance, PolicyQuote, PolicyReport, PolicySource } from './types';

interface Segment {
  text: string;
  line: number; // 1-based
  heading: string;
}

const AI_TERMS =
  /\b(large language models?|generative models?|machine[- ]generated|AI[- ](?:assisted|generated|tools?|agents?|assistance|usage|use|written)|coding (?:agents?|assistants?)|code assistants?|autonomous agents?)\b/i;
// Case-sensitive, so "ai" inside words, the text "cursor" and paths such as llm/backend don't count.
const AI_WORD = /\bAI\b/;
const AI_NAMES = /\b(LLMs?|ChatGPT|GPT-?\d|Copilot|Claude|Gemini|Cursor)\b(?!\/)/;
/** A passing mention of AI only matters when it is about contributing, not about the product. */
const CONTRIBUTING = /\b(contribut\w*|pull requests?|PRs?|patch(?:es)?|commits?|submit\w*|review\w*|issues?)\b/i;

const PROHIBIT =
  /\b(not (?:be )?(?:accept|allow|permit|welcome)|no longer accept|prohibit|forbid|banned?\b|must not|may not|cannot be used|do not (?:use|submit|open|send)|don't (?:use|submit|open|send)|will be (?:closed|rejected|banned)|reject(?:ed)?\b|not permitted|strictly)/i;
/** A blanket refusal of AI contributions, as opposed to a limit on one kind of AI use. */
const BAN =
  /\b(forbids?|forbidden|prohibits?|prohibited|disallows?|bans?|banned|(?:do|does|will) not accept|no longer accept(?:s|ing)?|not (?:be )?accepted)\b/i;
const BAN_OBJECT = /\b(contributions?|code|pull requests?|PRs|patches|submissions|any)\b/i;
/** Wording that narrows a refusal to some AI use, which makes it a limit rather than a ban. */
const NARROWED =
  /\b(fully autonomous|autonomous|one[- ]shot|at scale|bulk|mass|unreviewed|without (?:\w+ )?(?:review|understanding|oversight)|(?:don't|do not|cannot|can't) (?:understand|explain)|good first issues?|review comments?|descriptions?|comments|low[- ]quality|appear to)\b/i;
const NOT_BANNED = /\bnot (?:banned|prohibited|forbidden|disallowed)\b/i;
/** Words that are about disclosure whatever they ask for. */
const DISCLOSE =
  /\b((?:un)?disclos|prefac|clearly (?:mark|label)|be transparent|labell?ed as (?:AI|LLM|machine|generated|assisted)|(?:section|header|heading) (?:that )?(?:labels|marks|states))/i;
/**
 * Requests to say something ("tell us", "describe how", "apply the ai-assisted label"); they are
 * disclosure rules only when what is to be said is which AI, tools or models were used.
 */
const DISCLOSE_ASK =
  /\b(declare|(?:must|should|please) (?:state|mention|indicate|note|say|clearly|describe|specify|list)|let (?:us|reviewers|maintainers) know|tell us|acknowledg|indicate (?:whether|if|that|which)|mention (?:that|if|whether|which)|marked as|(?:describe|specify|state|list|name)\b[^.]{0,30}\b(?:how|which|what|whether|each)\b|(?:which|what) (?:AI|LLM|models?|tools?)\b[^.]{0,40}\b(?:used|state)|(?:apply|add)\b[^.]{0,40}\blabel)/i;
/** "If you think it's helpful to share a chat with an LLM, …": a rule for an optional step, not a disclosure rule. */
/** Plain "do not" / "must" wording, a limit only when it is about the contribution itself. */
const MODAL = /\b(do not|don't|never|should not|shouldn't|must|need to|have to|are expected to|responsible for)\b/i;
const ABOUT_WORK = /\b(contribut\w*|pull requests?|PRs?|patch(?:es)?|commits?|submit\w*|review\w*|issues?|code|changes?|descriptions?|sections?)\b/i;
const OPTIONAL_STEP = /^if you (?:think|feel|want|wish|choose|decide|prefer)\b/i;
const ABOUT_USE = /\b(tools?|models?|assistan\w*|agents?|helped|used)\b/i;
/** A PR-template checkbox that states whether AI was used ("I used AI", "AI assistance was used"). */
const USE_STATEMENT = /\b(?:I|we)\b[^.]{0,20}\b(?:used|did not use|didn't use|have not used|haven't used)\b|\b(?:was|were) used\b/i;
/** Limits that don't use the classic prohibition words. */
const LIMIT =
  /\b((?:will|may|might|can|could|would)\s+(?:\w+\s+)?be (?:closed|ignored|rejected|blocked|removed|locked)|we (?:close|reject|ignore|block)|(?:has|have) not (?:\w+ )?(?:understood|reviewed|tested|verified)|extra scrutiny|higher standard|should only|only (?:be )?(?:included|accepted|allowed)|(?:read(?: and follow)?|follow) (?:our|the|these)\b[^.]{0,40}\b(?:polic(?:y|ies)|guidelines?)|apply whether)\b/i;

/** "There is no need to disclose it", "No AI label or disclosure is required". */
const NO_DISCLOSE =
  /\b(no need to (?:disclose|declare|label)|(?:does not|doesn't|don't|do not|not) (?:need|have|required) to (?:be )?(?:disclosed?|declared?|labell?ed)|(?:doesn't|does not|don't|do not) need (?:a |any )?(?:disclosure|label)|\bno\b[^.]{0,40}\b(?:disclosure|label) (?:is |are )?(?:required|needed|necessary)|disclosure is (?:not required|optional)|not required to disclose)/i;
const WELCOME =
  /\b(we (?:also )?(?:welcome|encourage|support)|(?:are|is) (?:welcome|fine|allowed|encouraged)|(?:you )?(?:can|may) use|no penalty|not a problem|happy to (?:accept|review))\b/i;

const CLA = /\b(contributor license agreement|developer certificate of origin|signed-off-by|sign[- ]off|git commit -s|easycla)\b|\b(CLA|DCO)\b/i;
const ISSUE_FIRST =
  /(assign(?:ed)? (?:it )?(?:to )?(?:yourself|you)\b|ask (?:to be|for (?:it|the issue) to be) assigned|claim (?:an?|the) issue|comment on the issue|open an issue (?:first|before)|(?:create|file|open) an issue (?:to discuss|first)|discuss(?:ed)? (?:it |the change |your (?:idea|change|proposal) )?(?:first|in an issue|beforehand|with (?:the )?maintainers)|before (?:you )?(?:start(?:ing)?|work(?:ing)?|open(?:ing)?|submit(?:ting)?)\b[^.]{0,80}\b(?:issue|discuss)|not (?:been )?assigned|without (?:an )?(?:associated |linked )?issue)/i;

/** Strip Markdown / reStructuredText decoration so a quote reads as plain text. */
export function cleanQuote(s: string): string {
  return s
    .replace(/<!--|-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/:\w+:`([^`<]+?)\s*(?:<[^>]*>)?`/g, '$1')
    .replace(/`([^`]+)`_*/g, '$1')
    .replace(/(\*\*|__|\*|_)(\S[^*_]*?\S|\S)\1/g, '$2')
    .replace(/^\s*(?:[-*+]|\d+[.)]|#+)\s+/, '')
    .replace(/^\s*(?:\[[ xX]\])\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const ABBREV = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|cf|approx|incl|resp|Dr|Mr|Ms|Mrs|No|Fig|al|St)\.$/i;

/**
 * Sentence boundaries are terminal punctuation followed by whitespace and a
 * plausible sentence start. Periods in URLs, versions, "e.g." and inside
 * `code spans` never split.
 */
export function splitSentences(para: string): { text: string; offset: number }[] {
  const out: { text: string; offset: number }[] = [];
  const re = /[.!?]+["')\]*_]*\s+(?=[A-Z0-9"'(\[*_`<>]|$)/g;
  let start = 0;
  let m: RegExpExecArray | null;
  const push = (end: number) => {
    const chunk = para.slice(start, end);
    const text = chunk.trim();
    if (text) out.push({ text, offset: start + (chunk.length - chunk.trimStart().length) });
    start = end;
  };
  while ((m = re.exec(para))) {
    const upTo = para.slice(start, m.index + 1);
    if (ABBREV.test(upTo.trimEnd())) continue;
    if ((upTo.match(/`/g) ?? []).length % 2) continue;
    push(m.index + m[0].length);
  }
  push(para.length);
  return out;
}

/** Split a document into sentences, each tagged with its line and section heading. */
export function segment(text: string): Segment[] {
  const lines = text.split(/\r?\n/);
  const out: Segment[] = [];
  let heading = '';
  let inFence = false;
  let buf: { text: string; line: number }[] = [];

  const flush = () => {
    if (!buf.length) return;
    let para = '';
    const starts: { offset: number; line: number }[] = [];
    for (const b of buf) {
      starts.push({ offset: para.length, line: b.line });
      para += b.text.trim() + ' ';
    }
    for (const s of splitSentences(para)) {
      let line = starts[0].line;
      for (const st of starts) if (st.offset <= s.offset) line = st.line;
      out.push({ text: s.text, line, heading });
    }
    buf = [];
  };

  lines.forEach((rawLine, i) => {
    const line = i + 1;
    const t = rawLine.trim();
    if (/^(```|~~~)/.test(t)) {
      flush();
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const md = t.match(/^#{1,6}\s+(.*)$/);
    // reST heading: a text line followed by a line of ===, ---, ~~~ or ^^^.
    const next = lines[i + 1]?.trim() ?? '';
    const rst = t && /^([=\-~^*#"])\1{2,}$/.test(next) && !/^([=\-~^*#"])\1+$/.test(t);
    if (md || rst) {
      flush();
      heading = cleanQuote(md ? md[1] : t);
      return;
    }
    if (/^([=\-~^*#"])\1{2,}$/.test(t)) return; // reST underline
    if (!t) {
      flush();
      return;
    }
    // Each list item / table row starts a new paragraph.
    if (/^(?:[-*+]|\d+[.)]|\|)\s/.test(t)) flush();
    buf.push({ text: rawLine, line });
  });
  flush();
  return out;
}

function quote(src: PolicySource, s: Segment): PolicyQuote {
  let text = cleanQuote(s.text);
  if (text.length > 280) text = text.slice(0, 277).trimEnd() + '…';
  return { text, url: `${src.url}#L${s.line}`, file: src.path, line: s.line };
}

const isAiFile = (path: string) => /ai[_-]?(usage[_-]?)?policy/i.test(path);
const isTemplate = (path: string) => /pull_request_template/i.test(path);
const mentionsAi = (s: string) => AI_WORD.test(s) || AI_NAMES.test(s) || AI_TERMS.test(s);
const CHECKBOX = /^\s*(?:[-*+]\s+)?\[[ xX]\]/;
/** A table-of-contents entry such as "- [AI-Assisted Development](#ai-assisted-development)". */
const TOC_ENTRY = /^\s*(?:[-*+]|\d+[.)])?\s*\[[^\]]+\]\(#[^)]*\)\s*$/;

interface Ranked {
  q: PolicyQuote;
  score: number;
}

export function analysePolicies(sources: PolicySource[], agentFiles: PolicyReport['agentFiles'] = []): PolicyReport {
  const ban: Ranked[] = [];
  const limit: Ranked[] = [];
  const disclose: Ranked[] = [];
  const welcome: Ranked[] = [];
  const mention: Ranked[] = [];
  const cla: PolicyQuote[] = [];
  const issueFirst: PolicyQuote[] = [];
  const seen = new Set<string>();

  for (const src of sources) {
    const wholeFileIsAi = isAiFile(src.path);
    const template = isTemplate(src.path);
    for (const seg of segment(src.text)) {
      if (TOC_ENTRY.test(seg.text)) continue;
      const plain = cleanQuote(seg.text);
      if (plain.length < 12 || plain.length > 1200 || plain.split(/\s+/).length < 4) continue;
      const key = plain.toLowerCase();
      if (seen.has(key)) continue;

      const aiHere = mentionsAi(plain);
      // A CLA or sign-off sentence under an AI heading is about the CLA, not about AI.
      const aiContext = (wholeFileIsAi || mentionsAi(seg.heading)) && !CLA.test(plain);
      if (aiHere || aiContext) {
        // Policy files outrank passing remarks; a sentence that names AI outranks one that
        // only sits under an AI heading ("If you cannot, do not open the PR yet.").
        const score = (wholeFileIsAi ? 4 : 0) + (aiHere ? 3 : 0) + (template ? 1 : 0);
        const r = { q: quote(src, seg), score };
        // "No disclosure is required" is the opposite of a disclosure rule.
        if (NO_DISCLOSE.test(plain)) {
          welcome.push(r);
          seen.add(key);
          continue;
        }
        // A sentence that asks for disclosure is a disclosure rule, even when it also
        // threatens to close PRs ("PRs will be rejected if there is undisclosed AI usage").
        // An "I used AI" / "I did not use AI" checkbox in a PR template is one too.
        const checkbox = template && aiHere && CHECKBOX.test(seg.text);
        // Naming the models that reviewed a diff (an "AI cross-review" section) is not
        // disclosing the AI that wrote it.
        const asksAboutUse = DISCLOSE_ASK.test(plain) && (aiHere || ABOUT_USE.test(plain)) && !/review/i.test(seg.heading);
        if (
          (!OPTIONAL_STEP.test(plain) && (DISCLOSE.test(plain) || asksAboutUse)) ||
          (checkbox && USE_STATEMENT.test(plain) && !LIMIT.test(plain))
        ) {
          disclose.push(r);
          seen.add(key);
          continue;
        }
        // Only a refusal that names AI and isn't narrowed to some use of it is a ban.
        const notBanned = NOT_BANNED.test(plain);
        if (aiHere && !notBanned && BAN.test(plain) && BAN_OBJECT.test(plain) && !NARROWED.test(plain)) {
          ban.push(r);
          seen.add(key);
          continue;
        }
        // Any other AI checkbox is an attestation ("I am not an LLM agent submitting a bulk PR").
        const clearLimit = notBanned || checkbox || (OPTIONAL_STEP.test(plain) && DISCLOSE.test(plain)) || PROHIBIT.test(plain) || LIMIT.test(plain);
        if (clearLimit || (MODAL.test(plain) && (aiContext || ABOUT_WORK.test(plain)))) {
          // Quote clear limits before sentences that only say "do not" or "must".
          if (clearLimit) r.score += 1;
          limit.push(r);
          seen.add(key);
          continue;
        }
        if (aiHere && WELCOME.test(plain)) {
          welcome.push(r);
          seen.add(key);
          continue;
        }
        if (aiHere && CONTRIBUTING.test(plain)) {
          mention.push(r);
          seen.add(key);
          continue;
        }
      }
      if (/\s\|\s|\|$/.test(plain)) continue; // table rows read badly out of context
      if (CLA.test(plain) && cla.length < 2) {
        cla.push(quote(src, seg));
        seen.add(key);
      } else if (ISSUE_FIRST.test(plain) && issueFirst.length < 3) {
        issueFirst.push(quote(src, seg));
        seen.add(key);
      }
    }
  }

  const stance: AiStance = ban.length
    ? 'prohibited'
    : disclose.length
      ? 'disclosure'
      : limit.length
        ? 'restricted'
        : welcome.length
          ? 'welcome'
          : mention.length
            ? 'mentioned'
            : 'none';
  const top = (xs: Ranked[], n: number) =>
    [...xs].sort((a, b) => b.score - a.score).slice(0, n).map((r) => r.q);
  // Passing mentions only matter when the repo states no actual rule.
  const quotes =
    stance === 'mentioned'
      ? top(mention, 3)
      : stance === 'welcome'
        ? top(welcome, 3)
        : [...top(ban, 3), ...top(disclose, 3), ...top(limit, 3)].slice(0, 5);
  return {
    ai: { stance, disclosure: disclose.length > 0, quotes },
    cla,
    issueFirst,
    agentFiles,
    sources: sources.map((s) => ({ path: s.path, url: s.url })),
  };
}
