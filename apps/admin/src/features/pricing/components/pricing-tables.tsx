import type { ReactNode } from 'react';

import type { AdminPricing } from '@dakly/contracts/admin-pricing';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dakly/ui/table';

const creditUnitNames: Record<string, string> = {
  ai_conversation: 'Chat reply',
  ai_ask: 'Ask Dakly answer',
  ai_content: 'Content draft',
  ai_scan: 'Khata page',
};

export function PricingTables({ pricing }: { pricing: AdminPricing }) {
  return (
    <>
      <PlanTable plans={pricing.plans} />
      <CycleTable cycles={pricing.cycles} />
      <WeightTable weights={pricing.creditWeights} />
      <TopUpTables aiTopUp={pricing.aiTopUp} />
    </>
  );
}

function PlanTable({ plans }: { plans: AdminPricing['plans'] }) {
  return (
    <Section title="Plan AI credits and prices">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Plan</TableHead>
            <TableHead>Monthly</TableHead>
            <TableHead>Quarterly</TableHead>
            <TableHead>Yearly</TableHead>
            <TableHead>AI credits a month</TableHead>
            <TableHead>Trial days</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {plans.map((plan) => (
            <TableRow key={plan.code}>
              <TableCell>{plan.name}</TableCell>
              <TableCell>{formatMoney(plan.monthlyPricePoisha)}</TableCell>
              <TableCell>{formatMoney(plan.quarterlyPricePoisha)}</TableCell>
              <TableCell>{formatMoney(plan.yearlyPricePoisha)}</TableCell>
              <TableCell>{formatCount(plan.aiCredits)}</TableCell>
              <TableCell>{plan.trialDays}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}

function CycleTable({ cycles }: { cycles: AdminPricing['cycles'] }) {
  return (
    <Section title="Billing cycles">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Cycle</TableHead>
            <TableHead>Months billed</TableHead>
            <TableHead>Discount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {cycles.map((cycle) => (
            <TableRow key={cycle.cycle}>
              <TableCell className="capitalize">{cycle.cycle}</TableCell>
              <TableCell>{cycle.months}</TableCell>
              <TableCell>{cycle.discountPercent}%</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}

function WeightTable({ weights }: { weights: AdminPricing['creditWeights'] }) {
  return (
    <Section title="Credits one use takes">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Use</TableHead>
            <TableHead>Credits</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {weights.map(({ unit, credits }) => (
            <TableRow key={unit}>
              <TableCell>{creditUnitNames[unit] ?? unit}</TableCell>
              <TableCell>{credits}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}

function TopUpTables({ aiTopUp }: { aiTopUp: AdminPricing['aiTopUp'] }) {
  return (
    <Section title="AI credit packs">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Pack</TableHead>
            <TableHead>Credits</TableHead>
            <TableHead>Price</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {aiTopUp.packs.map((pack) => (
            <TableRow key={pack.id}>
              <TableCell>{pack.name}</TableCell>
              <TableCell>{formatCount(pack.credits)}</TableCell>
              <TableCell>{formatMoney(pack.pricePoisha)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <dl className="grid grid-cols-2 gap-1 sm:grid-cols-[max-content_1fr] sm:gap-x-6">
        <dt className="text-muted">Custom amount</dt>
        <dd>
          {formatMoney(aiTopUp.custom.minPoisha)} to {formatMoney(aiTopUp.custom.maxPoisha)}, in
          steps of {formatMoney(aiTopUp.custom.stepPoisha)}
        </dd>
        <dt className="text-muted">Custom rate</dt>
        <dd>
          {formatMoney(aiTopUp.custom.stepPoisha)} gives {aiTopUp.custom.creditsPerStep} credits
        </dd>
        <dt className="text-muted">VAT on top-ups</dt>
        <dd>{aiTopUp.vatRateBasisPoints / 100}%</dd>
        <dt className="text-muted">Quote valid for</dt>
        <dd>{aiTopUp.quoteValidMinutes} minutes</dd>
        <dt className="text-muted">Payment methods</dt>
        <dd className="capitalize">{aiTopUp.enabledGateways.join(', ')}</dd>
      </dl>
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}
