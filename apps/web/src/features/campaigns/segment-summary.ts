import { formatCount, formatMoney } from '@dakly/contracts/money';
import type { SegmentCondition, SegmentRules } from '@dakly/contracts/segments';

// One line under a segment's name, from the rules the owner set. A group inside the rules is too
// long for a line, so it is named as custom rules.
export function summarizeSegmentRules(rules: SegmentRules): string {
  return rules.conditions
    .map((item) => ('match' in item ? 'Custom rules' : describeCondition(item)))
    .join(', ');
}

function describeCondition(condition: SegmentCondition): string {
  switch (condition.field) {
    case 'order_count':
      return condition.operator === 'at_least'
        ? `${formatCount(condition.count)}+ orders`
        : `At most ${formatCount(condition.count)} orders`;
    case 'total_spent':
      return condition.operator === 'at_least'
        ? `Spent ${formatMoney(condition.amountPoisha)} or more`
        : `Spent up to ${formatMoney(condition.amountPoisha)}`;
    case 'contact':
      return 'Picked by hand';
    case 'consent':
      return `${condition.granted ? 'Agreed' : 'Did not agree'} to ${condition.channel}`;
    default:
      return `${fieldNames[condition.field]} ${condition.operator === 'is_none_of' ? 'not ' : ''}${condition.values.join(' or ')}`;
  }
}

const fieldNames = {
  tag: 'Tag',
  district: 'District',
  source: 'Source',
  kind: 'Type',
} as const;
