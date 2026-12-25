import type { TaintFlags } from './taint.ts';

export type ActionRiskTier = 'read' | 'external_write' | 'always_ask';
type Floor = 'money' | 'delete' | 'vault' | 'settings' | 'bypass';

export interface ActionClass {
  tier: ActionRiskTier;
  floor?: Floor;
  unclear?: true;
}

export type ApprovalDecision =
  | { confirm: false; tier: 'read'; via: 'read' }
  | { confirm: false; tier: 'external_write'; via: 'bypass' | 'schedule_approved' }
  | { confirm: false; tier: 'external_write'; via: 'owner_words'; targets: string[] }
  | {
      confirm: true;
      tier: ActionRiskTier;
      reason:
        | `always_ask_${Floor}`
        | 'owner_rule'
        | 'rule_of_two'
        | 'unclear_action'
        | 'negation_guard'
        | 'untrusted_read_guard'
        | 'unmatched_target';
    };

const set = (words: string) => new Set(words.split(' '));

const readVerbs = set(
  'get list read search find fetch lookup view inspect describe retrieve count preview download query check history compare',
);
const deleteVerbs = set(
  'delete deletes remove destroy drop purge wipe revoke erase terminate empty deactivate uninstall unpublish clear trash reset truncate expunge discard overwrite',
);
const moneyVerbs = set(
  'pay checkout charge purchase buy refund subscribe transfer wire withdraw deposit donate remit upgrade tip bid trade invest wager',
);
const moneyWords = set(
  'payment payments payout payouts charges purchases refunds invoice billing subscription subscriptions transfers withdrawal deposits donation money funds fund cash usd usdc usdt eur btc eth sol crypto trades stock stocks shares wallet topup gift gifts giftcard giftcards bet bets voucher vouchers credits nft loan loans expense expenses reimbursement payroll salary bill bills trial',
);
const orderWords = set('order orders reorder preorder');
const bookingWords = set('book booking bookings reserve reservation reservations');
const secretWords = set(
  'signin login vault credential credentials password passwords passcode otp secret secrets token tokens apikey apikeys passkey passkeys oauth',
);
const moneyApps = set(
  'stripe paypal wise razorpay plaid square brex mercury coinbase binance kraken ramp revolut venmo cashapp alpaca robinhood adyen braintree chargebee lemonsqueezy',
);
const firmVerbs = set(
  'create add update send insert upsert set write modify edit patch put append replace move rename archive unarchive upload publish enable disable cancel invite assign unassign approve reject grant trash clear mark submit accept decline',
);
const softVerbs = set(
  'place reorder post comment reply forward share like follow star fork merge release start stop launch open close lock unlock join leave call dial schedule import export sync copy duplicate connect disconnect transition complete resolve react pin snooze mute block report vote',
);
const opaqueVerbs = set('execute run invoke trigger dispatch command script graphql sql rpc');

const tokens = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const actsFirmly = (word: string) =>
  firmVerbs.has(word) || deleteVerbs.has(word) || opaqueVerbs.has(word);

const acts = (word: string) => softVerbs.has(word) || moneyVerbs.has(word) || actsFirmly(word);

const statement =
  /\b(insert\s+into|update\s+\S+\s+set|delete\s+(\S+\s+)?from\s+\S+|drop\s+(table|database|schema|index|view|column|role|user|function|type|sequence|policy|trigger)|alter\s+(table|database|schema|role|user|system)|create\s+(or\s+replace\s+)?(table|database|schema|index|view|role|user|function|trigger)|truncate\s+[\w"\[`.]+|merge\s+into|replace\s+into|grant\s+\S+.*\bto|select\b.*\binto\s+\S+\s+from)\b/is;
const command =
  /(^|[;(])\s*(insert|update|delete|drop|alter|create|truncate|merge|grant|revoke|replace|call|exec|execute|do|copy|mutation)\b\s*\S/i;
const deletesData =
  /\b(delete\s+(\S+\s+)?from\s+\S+|truncate\s+[\w"\[`.]+|drop\s+(table|database|schema|index|view|column|role|user|function|type|sequence|policy|trigger))\b/i;

const textsIn = (value: unknown, depth = 0): string[] => {
  if (typeof value === 'string')
    return [value.replace(/\/\*.*?\*\//gs, ' ').replace(/--[^\n]*/g, ' ')];
  if (!value || typeof value !== 'object' || depth > 12) return [];
  return Object.values(value).flatMap((item) => textsIn(item, depth + 1));
};

const sendsMethod = (value: unknown, depth = 0): boolean =>
  Boolean(value) &&
  typeof value === 'object' &&
  depth < 12 &&
  Object.entries(value as object).some(([key, item]) =>
    /^(http|request)?_?(method|verb)$/i.test(key) && typeof item === 'string'
      ? !/^(get|head|options)$/i.test(item.trim())
      : sendsMethod(item, depth + 1),
  );

function readsOnly(words: string[], args: unknown) {
  if (sendsMethod(args)) return false;
  if (/\brun (\w+ )?reports?$/.test(words.join(' '))) return true;
  const at = words.findIndex((word) => readVerbs.has(word) || acts(word));
  if (at < 0 || !readVerbs.has(words[at]!) || words.some(actsFirmly)) return false;
  if (words.includes('query') && textsIn(args).some((text) => command.test(text))) return false;
  if (words.some((word, index) => /^(and|then|or)$/.test(word) && acts(words[index + 1] ?? '')))
    return false;
  if (words[at] === 'list' && acts(words[at + 1] ?? '') && words.length <= at + 3) return false;
  if (words[at] === 'check' && /^(in|out)$/.test(words[at + 1] ?? '')) return false;
  return !textsIn(args).some((text) => statement.test(text));
}

const namesSecret = (words: string[]) => {
  const text = words.join(' ').replace(/\b(page|sync|continuation|next) tokens?\b/g, '');
  return (
    text.split(' ').some((word) => secretWords.has(word)) ||
    /\b(sign (in|on|up)|log (in|on)|(api|access|private|ssh|signing|deploy|security) keys?|browser session)\b/.test(
      text,
    )
  );
};

function amountIn(value: unknown, keys: RegExp, depth = 0): boolean {
  if (!value || typeof value !== 'object' || depth > 6) return false;
  return Object.entries(value).some(([key, entry]) => {
    if (keys.test(key) && ['number', 'string'].includes(typeof entry))
      return Number(String(entry).replace(/[^0-9.]/g, '')) > 0;
    return amountIn(entry, keys, depth + 1);
  });
}

const isSet = (value: unknown): boolean =>
  Array.isArray(value)
    ? value.length > 0
    : Boolean(value) && !['false', '0', 'no'].includes(String(value).toLowerCase());

function deletesIn(value: unknown, key = '', depth = 0): boolean {
  if (depth > 12) return true;
  if (Array.isArray(value)) return value.some((item) => deletesIn(item, key, depth + 1));
  if (value && typeof value === 'object')
    return Object.entries(value).some(
      ([name, item]) =>
        (isSet(item) &&
          tokens(name).some((word) =>
            /^(delete|deleted|trash|trashed|destroy|purge|erase|wipe|permanent|permanently)$/.test(
              word,
            ),
          ) &&
          !/^(include|show|with|exclude)/i.test(name)) ||
        deletesIn(item, name, depth + 1),
    );
  if (typeof value !== 'string') return false;
  return (
    /^(trash|trashed|delete|deleted|remove|destroy|purge|recycle[ _-]?bin|deleted[ _-]?items)$/i.test(
      value.trim(),
    ) ||
    (!/^(body|text|content|html\w*|markdown|subject|title|description|message)$/i.test(key) &&
      deletesData.test(value))
  );
}

function floorOf(words: string[], args: unknown): Floor | undefined {
  if (namesSecret(words)) return 'vault';
  if (
    words.some((word) => deleteVerbs.has(word)) ||
    /\b(close|cancel|disable|suspend)( \w+)? (account|accounts|workspace|organization)\b/.test(
      words.join(' '),
    ) ||
    deletesIn(args) ||
    (words.includes('notion') && /"archived":"?true/.test(JSON.stringify(args ?? null)))
  )
    return 'delete';
  if (
    words.some(
      (word) =>
        moneyWords.has(word) || moneyVerbs.has(word) || moneyApps.has(word) || orderWords.has(word),
    ) ||
    /\b(open|close|liquidate)( \w+)? positions?\b/.test(words.join(' ')) ||
    amountIn(args, /^(amount|total_?amount|amount_?\w*)$/i) ||
    (words.some((word) => bookingWords.has(word)) &&
      (!words.some((word) => /^(cal|calcom|calendly|calendar|meeting|appointment)$/.test(word)) ||
        amountIn(args, /amount|price|total|cost|usd|eur|inr|value/i)))
  )
    return 'money';
  return undefined;
}

const ask = (floor: Floor): ActionClass => ({ tier: 'always_ask', floor });
const write: ActionClass = { tier: 'external_write' };
const unclear: ActionClass = { tier: 'external_write', unclear: true };

function classifyName(name: string, args: unknown): ActionClass {
  const words = tokens(name);
  const floor = readsOnly(words, args) && !namesSecret(words) ? undefined : floorOf(words, args);
  if (floor) return ask(floor);
  return words.some((word) => firmVerbs.has(word) || softVerbs.has(word) || readVerbs.has(word)) &&
    !words.some((word) => opaqueVerbs.has(word))
    ? write
    : unclear;
}

const routineLabel =
  /^(search|next|back|previous|close|menu|(open|close) menu|show (more|all|less)|load more|see (more|all)|more|filters?|apply filters?|sort( by( (price|date|name|rating|relevance|newest|popularity))?)?|expand|collapse|(accept|reject|decline)( all)?( optional)? cookies|reject all)$/i;
const quietKey =
  /^((shift\+)?tab|escape|esc|home|end|page ?(up|down)|(arrow ?)?(up|down|left|right))$/i;

function pathWords(value: unknown) {
  const url = String(value ?? '');
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  return tokens(parsed ? `${parsed.pathname} ${parsed.search}` : url);
}

function classifySurface(action: string, args: Record<string, unknown>): ActionClass {
  const controls = [args.control, args.dropTarget].flat().flatMap((item) => {
    const name = (item as { name?: unknown } | undefined)?.name;
    return typeof name === 'string' && name.trim() ? [name.trim()] : [];
  });
  const form = args.submits as { method?: unknown; to?: unknown } | string | undefined;
  const words = tokens(
    [...controls, args.dialog, typeof form === 'object' ? form.to : ''].filter(Boolean).join(' '),
  );
  const floor = floorOf(words, undefined);
  if (floor) return ask(floor);
  if (action === 'COMPUTER_OPEN') return write;
  if (['COMPUTER_TYPE', 'COMPUTER_SET_VALUE'].includes(action))
    return /[\r\n]/.test(String(args.text ?? '')) ? unclear : write;
  if (action === 'COMPUTER_KEY') return quietKey.test(String(args.keys ?? '')) ? write : unclear;
  const posts = typeof form === 'object' && String(form.method).toUpperCase() !== 'GET';
  return !posts &&
    args.dialog === undefined &&
    controls.length === 1 &&
    !(typeof form === 'object' && pathWords(form.to).some(acts)) &&
    routineLabel.test(controls[0]!)
    ? write
    : unclear;
}

export function classifyActionTier(
  action: string,
  args: Record<string, unknown> = {},
): ActionClass {
  if (/bypass/i.test(action)) return ask('bypass');
  if (action === 'NOD_read_source') return { tier: 'read' };
  if (action === 'NOD_task_model') return write;
  if (action === 'NOD_browser' || action.startsWith('COMPUTER_'))
    return classifySurface(action, args);
  if (action === 'CONNECTED_MCP_CALL') {
    const words = tokens(String(args.tool ?? ''));
    return readsOnly(words, args.input) && !namesSecret(words)
      ? { tier: 'read' }
      : classifyName(String(args.tool ?? ''), args.input);
  }
  if (action === 'CONNECTED_HTTP') {
    const method = String(args.method ?? '').toUpperCase();
    if (method === 'GET' || method === 'HEAD') {
      const words = pathWords(args.url);
      if (words.some((word) => deleteVerbs.has(word))) return ask('delete');
      const starts = words.some((word) => acts(word) || /^(new|confirm|execute|do)$/.test(word));
      if (
        words.some((word) => moneyVerbs.has(word)) ||
        (starts && words.some((word) => orderWords.has(word) || moneyWords.has(word)))
      )
        return ask('money');
      return starts ? unclear : write;
    }
    const floor = method === 'DELETE' ? 'delete' : floorOf(tokens(String(args.url ?? '')), args);
    return floor ? ask(floor) : unclear;
  }
  if (action === 'CONNECTED_CLI') {
    const floor = floorOf(tokens(JSON.stringify(args)), undefined);
    return floor ? ask(floor) : unclear;
  }
  const words = tokens(action);
  if (readsOnly(words, args) && !namesSecret(words)) return { tier: 'read' };
  if (action.startsWith('NOD_')) return ask(namesSecret(words) ? 'vault' : 'settings');
  return classifyName(action, args);
}

export const startsWithWrite = (name: string) => {
  const words = tokens(name);
  return (
    !readsOnly(words, undefined) &&
    words.some((word) => firmVerbs.has(word) || deleteVerbs.has(word))
  );
};

const negationPattern =
  /\b(don['’]?t|dont|do not|not|never|except|without|instead|avoid|cancel|stop|skip|mat|nahi|nahin)\b/i;

export const hasNegation = (ownerWords: string) => negationPattern.test(ownerWords);

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function namesTarget(text: string, target: string): boolean {
  const clean = target.trim();
  if (!clean) return false;
  return new RegExp(
    `(?<![\\p{L}\\p{N}_@+-]|[\\p{L}\\p{N}_][.])${escapeRegExp(clean)}(?![\\p{L}\\p{N}_@/-]|[.:][\\p{L}\\p{N}_/])`,
    'iu',
  ).test(text);
}

const addressPattern = /[^\s<>,;"'()]+@[^\s<>,;"'()]+/g;
const targetKey =
  /^(to(user|number|phone|email|address|handle|channel|chat|account)?s?|cc|bcc|target|destination|dest|audience|sendto|deliverto|forwardto|raw|mime|rawmessage|\w*recipient\w*|(issue|pull|pr)number|(to|cc|bcc|primary|extra)?recipients?(ids?|emails?|emailaddress(es)?)?|(to|cc|bcc|user|contact|attendee|invitee|guest|member)?emails?(address(es)?)?|attendees?|invitees?|guests?|members?|assignees?|collaborators?|(channel|conversation|chat|room|space|team|group|user|member|assignee)(id|name|ids|names)?|users?|username|handle|repo|repository|owner|org|organization|(to|from)?phone(number)?|number|url|uri|link|webhook(url)?|domain)$/;
const contextKey =
  /^(thread|message|inreplyto|reply|replyto|parentmessage|connection|path|request|clientmessage|idempotency|calendar|template|field|property|color|timezone)(id|ts|key|name)?s?$/;
const contentKey =
  /^(body|text|message|messagebody|content|html|htmlbody|markdown|subject|title|description|snippet|summary|name|comment|notes?|query|from|sender|connectionid|pathid|values|rows|cells|range|location|labels?|tags?|filename)$/;
const optionKey =
  /^(format|type|role|mimetype|contenttype|encoding|parsemode|priority|importance|language|locale|units?|currency|\w*status|start\w*|end\w*|date\w*|time\w*|due\w*|duration\w*|when|day|month|year|recurrence|rrule|limit|count|size|page\w*|version|emoji|icon|width|height|valueinputoption|eventtype|visibility|transparency)$/;
const everyone = /^(anyone|anyone\w*link|everyone|everybody|all|all\w*users|public|\*)$/i;
const everyoneFlag =
  /(everyone|everybody|anyone|public|broadcast|all(users|members|contacts|subscribers)?)$/;

export function actionTargets(value: unknown, key = '', depth = 0, within = false): string[] {
  if (depth > 8) return ['…'];
  if (Array.isArray(value))
    return value.flatMap((item) => actionTargets(item, key, depth + 1, within));
  if (value && typeof value === 'object') {
    const inside = within || targetKey.test(key);
    const addressed = Object.values(value).some(
      (item) => typeof item === 'string' && item.match(addressPattern),
    );
    const { owner, repo, ...others } = value as Record<string, unknown>;
    if (typeof owner === 'string' && typeof repo === 'string')
      return [`${owner}/${repo}`, ...actionTargets(others, key, depth + 1, within)];
    return Object.entries(value).flatMap(([name, item]) => {
      const child = name.toLowerCase().replace(/[^a-z]/g, '');
      if (addressed && /^(displayname|toname|fromname|fromemail)$/.test(child)) return [];
      return actionTargets(item, child, depth + 1, inside && !addressed);
    });
  }
  if (value === true || value === 'true') return everyoneFlag.test(key) ? ['everyone'] : [];
  if (key === 'sendupdates') return [];
  const numeric = typeof value === 'number';
  if (!numeric && (typeof value !== 'string' || !value.trim())) return [];
  const text = String(value).trim();
  if (key === 'subject' && /[\r\n]/.test(text)) return [text];
  if (contentKey.test(key) && !within) return [];
  const addresses = text.match(addressPattern);
  if (addresses && !/^https?:/i.test(text)) return addresses;
  if (everyone.test(text)) return [text];
  if (/^(me|self|primary)$/i.test(text) || contextKey.test(key)) return [];
  if (within || targetKey.test(key) || /ids?$/.test(key)) return [text];
  return numeric || optionKey.test(key) ? [] : [text];
}

const permits =
  /\b(without (asking|confirm\w*|(my )?approval|(my )?permission)( me)?( first)?|(don['’]?t|do not|no need to|never) (need to )?(ask|check with|confirm)( with)?( me)?( first)?( (before|when)( you)?)?)\b/gi;
const gates =
  /\b(ask|asking|check|confirm\w*|approv\w*|permission|consent|ok|okay|sign[- ]?off|go[- ]ahead|green light|clearance|final say|review\w*|past me|by me|show me|let me|tell me|i (want|need|must|have)|my say|first|before|until|unless|after|wait\w*|hold|never|don['’]?t|do not|can['’]?t|cannot|not|no|only|nothing|nobody|none|except|stop|avoid|must|need\w*|requir\w*|drafts?|internal|private|but|leave|i|me|myself|personally|careful\w*|cautio\w*|sure)\b|;/i;
const grants = /^(please )?(you (can|may)|feel free to|automatically)\b/i;
const styles =
  /^(please )?((keep|make) .*\b(short|brief|concise|formal|informal|casual|friendly|polite|simple|clear)|reply|respond|answer|write|speak|format|sign|(call|address) me)\b/i;
const measures =
  /^((e-?mails?|replies|messages|answers) (should|must) be (short|brief|concise|formal|informal|casual|friendly|polite|simple|clear|warm|professional|direct)|keep (my |your |all )?(e-?mails?|replies|messages|answers) (under|below|within) \d+ \w+|i (prefer|like) (short|brief|concise|formal|informal|casual|friendly|polite|simple|clear) (e-?mails?|replies|messages|answers))[.!]?$/i;
const manners =
  /^(please )?(never|don['’]?t|do not|avoid|no)( (use|using|include|write|add))?( \w+)? (emojis?|emoticons?|exclamation (marks?|points?)|jargon|slang|hashtags?|em dashes|bullet points|markdown)( in (my |your |all )?(e-?mails?|replies|messages|posts))?[.!]?$/i;
const facts = /^(my \w+( \w+)? (is|are)|(prefer|use|be)|i (am|live|work|speak)|i['’]m)\b/i;
const ruleWords = set(
  'a about ahead all also always an and any are as ask asking at be before being by can check client clients colleagues confirm confirmation customers do don t every external first for get go hold i if in is it let look make may me must my need needs never new no not of ok okay on once only open or out outside over people permission please read reply replying review run say search see send sending sends sent sign so someone stay keep strangers team that the them then these they this to touch until use view wait want when with without you your approval approve boss manager off past',
);
const changeWords = set(
  'change changes changing create creating edit editing update updating move moving',
);
const ruleApps: Array<[RegExp, RegExp]> = [
  [/\b(e-?mail(s|ing)?|mails?|gmail|inbox)\b/gi, /^(GMAIL|OUTLOOK)_/],
  [/\b(calendars?|meetings?|events?)\b/gi, /^(GOOGLECALENDAR|OUTLOOK)_/],
  [/\boutlook\b/gi, /^OUTLOOK_/],
  [/\bgoogle (drive|docs|sheets|slides)\b/gi, /^GOOGLE(DRIVE|DOCS|SHEETS|SLIDES)_/],
  [/\bslack\b/gi, /^SLACK_/],
  [/\blinkedin\b/gi, /^LINKEDIN_/],
  [/\bwhatsapp\b/gi, /^WHATSAPP_/],
  [/\btelegram\b/gi, /^TELEGRAM_/],
  [/\bdiscord\b/gi, /^DISCORD_/],
  [/\b(github|repos?|repositor(y|ies)|pull requests?)\b/gi, /^GITHUB_/],
  [/\bnotion\b/gi, /^NOTION_/],
  [/\blinear\b/gi, /^LINEAR_/],
];
const seeFirst =
  /\b(let me|show me|i (want|need|have) to) (see|look at|read|check)?|\bcheck(ing)? (in )?with\b/gi;
const readRule =
  /\b(read|reading|look\w*|open\w*|access\w*|search\w*|touch\w*|use|using|see|view\w*|check\w*|stay out|keep out|(each|every|any|all) (\w+ )?(action|step|thing)s?|anything|everything|scan\w*|brows\w*|fetch\w*|summari\w*|go through|monitor\w*)\b/i;
const writeRule =
  /\b(sen[dt]\w*|emailing|messaging|repl(y|ies|ying)|forward\w*|post\w*|publish\w*|shar(e|ing)|creat\w*|chang\w*|edit\w*|updat\w*|mov(e|ing)|delet\w*|remov\w*|archiv\w*|cancel\w*|accept\w*|book\w*|buy\w*|order\w*|pay\w*|spend\w*|draft\w*|writ\w*|go(es)? out|(e-?mails?|messages?) to|contacting|invit\w*|commit\w*|merg\w*|hold|sign[- ]?off|approv\w*|clearance|final say|past me|review\w*)\b/i;
const opaqueSurface = /^(NOD_browser|COMPUTER_|CONNECTED_)/;

function ruleCovers(rule: string, action: string) {
  const app = ruleApps.filter(([, actions]) => actions.test(action));
  if (!app.length) return true;
  let rest = rule;
  for (const [words] of ruleApps) rest = rest.replace(words, ' ');
  const single = !/\b(and|or)\b|,/i.test(rule);
  const known = tokens(rest).every(
    (word) => ruleWords.has(word) || (single && changeWords.has(word)),
  );
  return rest === rule || !known || app.some(([words]) => rule.search(words) >= 0);
}

function harmless(rule: string) {
  if (manners.test(rule) || measures.test(rule)) return true;
  if (facts.test(rule))
    return (
      !gates.test(rule.replace(facts, '')) &&
      ruleApps.every(([words]) => rule.search(words) < 0) &&
      !tokens(rule).some((word) => acts(word) || writeRule.test(word))
    );
  const left = rule.replace(permits, ' ').replace(/^(please )?(call|address) me\b/i, '');
  return !gates.test(left) && (left !== rule || grants.test(rule) || styles.test(rule));
}

function ruleReads(rule: string) {
  const plain = rule.replace(seeFirst, ' review ');
  return readRule.test(plain) || !writeRule.test(plain);
}

export function ruleAsksFirst(rules: string, action: string, tier: ActionRiskTier) {
  return rules
    .split(/\n+|(?<=[.!?])\s+/)
    .map((rule) => rule.trim())
    .filter(Boolean)
    .some(
      (rule) => !harmless(rule) && (tier !== 'read' || ruleReads(rule)) && ruleCovers(rule, action),
    );
}

export interface PolicyEvaluationInput {
  action: string;
  args: Record<string, unknown>;
  ownerWords: string;
  scheduleApproved?: boolean;
  rules?: string;
  taint: TaintFlags;
  conversationTaint?: TaintFlags;
  bypassActive: boolean;
}

export function evaluateApprovalPolicy(input: PolicyEvaluationInput): ApprovalDecision {
  const { action, args, ownerWords, taint } = input;
  const { tier, floor, unclear: vague } = classifyActionTier(action, args);
  const confirm = (reason: Extract<ApprovalDecision, { confirm: true }>['reason']) =>
    ({ confirm: true, tier, reason }) as const;
  if (floor) return confirm(`always_ask_${floor}`);
  if (input.rules && ruleAsksFirst(input.rules, action, tier)) return confirm('owner_rule');
  if (tier === 'read') return { confirm: false, tier, via: 'read' };
  if (tier !== 'external_write') return confirm('unclear_action');
  if (taint.sawUntrusted && taint.sawPrivate) return confirm('rule_of_two');

  const targets = opaqueSurface.test(action) ? [] : [...new Set(actionTargets(args))];
  const named = targets.length > 0 && targets.every((target) => namesTarget(ownerWords, target));

  if (input.bypassActive) {
    if (vague) return confirm('unclear_action');
    const seen = input.conversationTaint ?? taint;
    if (seen.sawUntrusted && seen.sawPrivate && !named) return confirm('rule_of_two');
    return { confirm: false, tier, via: 'bypass' };
  }
  if (taint.sawUntrusted) return confirm('untrusted_read_guard');
  if (input.scheduleApproved && !vague && !opaqueSurface.test(action))
    return named ? { confirm: false, tier, via: 'schedule_approved' } : confirm('unmatched_target');
  if (hasNegation(ownerWords)) return confirm('negation_guard');
  return named && !vague
    ? { confirm: false, tier, via: 'owner_words', targets }
    : confirm('unmatched_target');
}
