import { isRuleOfTwoTainted, type TaintFlags } from './taint.ts';

export type ActionRiskTier = 'read' | 'local_write' | 'external_write' | 'always_ask';

export type ApprovalDecision =
  | {
      confirm: false;
      tier: ActionRiskTier;
      via: 'read_or_local' | 'bypass' | 'schedule_approved' | 'owner_words_match';
    }
  | {
      confirm: true;
      tier: ActionRiskTier;
      reason:
        | 'always_ask_money'
        | 'always_ask_delete'
        | 'always_ask_vault_or_signin'
        | 'always_ask_bypass_change'
        | 'rule_of_two'
        | 'negation_guard'
        | 'untrusted_read_guard'
        | 'ambiguous_target'
        | 'unmatched_target';
    };

const negationPattern =
  /\b(don['’]?t|dont|do not|not|never|except|without|instead|avoid|cancel|stop|skip|mat|nahi|nahin)\b/i;

const moneyActionPattern =
  /(^|_)(pay|payment|checkout|charge|purchase|buy|transfer_money|send_money|refund|invoice_pay|order_submit|subscribe|billing)(_|$)/i;
const deleteActionPattern =
  /(^|_)(delete|remove|destroy|drop|purge|wipe|revoke|erase|terminate|cancel_account)(_|$)/i;
const vaultActionPattern =
  /(^|_)(sign_in|signin|login|vault|credential|password|otp|card|browser_session|bypass)(_|$)/i;
const readActionPattern =
  /(^|_)(get|list|read|search|find|fetch|lookup|status|view|inspect|snapshot|check|count|describe|preview)(_|$)/i;
const localActionPattern = /^(WORKSPACE_|SANDBOX_|LOCAL_FILE_WRITE|MEMORY_FIND|MEMORY_READ)/i;

function hasNonZeroAmount(args: Record<string, unknown>): boolean {
  for (const key of ['amount', 'price', 'total', 'cost', 'usd', 'inr', 'value']) {
    const raw = args[key];
    if (typeof raw === 'number' && raw > 0) return true;
    if (typeof raw === 'string') {
      const cleaned = raw.replace(/[^0-9.]/g, '');
      if (cleaned && Number(cleaned) > 0) return true;
    }
  }
  return false;
}

export function classifyActionTier(
  action: string,
  args: Record<string, unknown> = {},
): { tier: ActionRiskTier; alwaysAskReason?: 'money' | 'delete' | 'vault' | 'bypass' } {
  if (/bypass/i.test(action)) return { tier: 'always_ask', alwaysAskReason: 'bypass' };
  if (vaultActionPattern.test(action)) return { tier: 'always_ask', alwaysAskReason: 'vault' };
  if (deleteActionPattern.test(action)) return { tier: 'always_ask', alwaysAskReason: 'delete' };
  if (
    moneyActionPattern.test(action) ||
    (/book|order|reserve/i.test(action) && hasNonZeroAmount(args))
  ) {
    return { tier: 'always_ask', alwaysAskReason: 'money' };
  }
  if (localActionPattern.test(action)) return { tier: 'local_write' };
  if (readActionPattern.test(action)) return { tier: 'read' };
  return { tier: 'external_write' };
}

export function hasNegation(ownerWords: string): boolean {
  return negationPattern.test(ownerWords);
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function exactTokenInText(text: string, token: string): boolean {
  const clean = token.trim();
  if (!clean) return false;
  if (/[@/.:]/.test(clean)) {
    const pattern = new RegExp(`(^|[\\s(<"'])${escapeRegExp(clean)}($|[\\s)>,"'.!?])`, 'i');
    return pattern.test(text);
  }
  const pattern = new RegExp(`\\b${escapeRegExp(clean)}\\b`, 'i');
  return pattern.test(text);
}

function extractTargets(args: Record<string, unknown>): string[] {
  const keys = [
    'to',
    'recipient',
    'recipients',
    'email',
    'target',
    'channel',
    'repo',
    'repository',
    'phone',
    'number',
    'url',
    'domain',
    'user',
    'username',
    'handle',
  ];
  const targets: string[] = [];
  for (const key of keys) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) targets.push(value.trim());
    else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string' && item.trim()) targets.push(item.trim());
      }
    }
  }
  return targets;
}

export interface PolicyEvaluationInput {
  action: string;
  args: Record<string, unknown>;
  ownerWords: string;
  source: 'user' | 'schedule' | 'event' | 'resume' | 'task';
  scheduleApproved?: boolean;
  taint: TaintFlags;
  bypassActive: boolean;
  ambiguousTargets?: string[];
  resolvedTargetAliases?: Record<string, string[]>;
}

export function evaluateApprovalPolicy(input: PolicyEvaluationInput): ApprovalDecision {
  const { tier, alwaysAskReason } = classifyActionTier(input.action, input.args);

  if (tier === 'always_ask') {
    const reasonMap = {
      money: 'always_ask_money',
      delete: 'always_ask_delete',
      vault: 'always_ask_vault_or_signin',
      bypass: 'always_ask_bypass_change',
    } as const;
    return {
      confirm: true,
      tier,
      reason: reasonMap[alwaysAskReason ?? 'vault'],
    };
  }

  if (tier === 'read' || tier === 'local_write') {
    return { confirm: false, tier, via: 'read_or_local' };
  }

  if (isRuleOfTwoTainted(input.taint)) {
    return { confirm: true, tier, reason: 'rule_of_two' };
  }

  if (input.bypassActive) {
    return { confirm: false, tier, via: 'bypass' };
  }

  if (input.source === 'schedule' && input.scheduleApproved) {
    return { confirm: false, tier, via: 'schedule_approved' };
  }

  if (input.taint.sawUntrusted) {
    return { confirm: true, tier, reason: 'untrusted_read_guard' };
  }

  if (hasNegation(input.ownerWords)) {
    return { confirm: true, tier, reason: 'negation_guard' };
  }

  if (input.ambiguousTargets && input.ambiguousTargets.length > 0) {
    return { confirm: true, tier, reason: 'ambiguous_target' };
  }

  const targets = extractTargets(input.args);
  if (!targets.length) {
    return { confirm: true, tier, reason: 'unmatched_target' };
  }

  for (const target of targets) {
    const candidates = [target, ...(input.resolvedTargetAliases?.[target] ?? [])];
    const matched = candidates.some((candidate) => exactTokenInText(input.ownerWords, candidate));
    if (!matched) {
      return { confirm: true, tier, reason: 'unmatched_target' };
    }
  }

  return { confirm: false, tier, via: 'owner_words_match' };
}
