import type { ReactNode } from 'react';

import type { AdminPricing } from '@dakly/contracts/admin-pricing';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dakly/ui/table';

import type { PricingEdit } from './pricing-edit-dialog';

type OnEdit = (edit: PricingEdit) => void;

const creditUnitNames: Record<string, string> = {
  ai_conversation: 'Chat reply',
  ai_ask: 'Ask Dakly answer',
  ai_content: 'Content draft',
  ai_scan: 'Khata page',
};

export function PricingTables({ pricing, onEdit }: { pricing: AdminPricing; onEdit?: OnEdit }) {
  return (
    <>
      <PlanTable plans={pricing.plans} onEdit={onEdit} />
      <CycleTable cycles={pricing.cycles} />
      <WeightTable weights={pricing.creditWeights} />
      <TopUpTables aiTopUp={pricing.aiTopUp} onEdit={onEdit} />
    </>
  );
}

function PlanTable({ plans, onEdit }: { plans: AdminPricing['plans']; onEdit?: OnEdit }) {
  return (
    <Section title="Plan AI credits and prices">
      {plans.length === 0 ? (
        <p>No plans in the catalogue.</p>
      ) : (
        <Table className="min-w-2xl">
          <TableHeader>
            <TableRow>
              <TableHead>Plan</TableHead>
              <TableHead>AI credits per period</TableHead>
              <TableHead>Monthly</TableHead>
              <TableHead>Quarterly</TableHead>
              <TableHead>Yearly</TableHead>
              <TableHead>Trial days</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {plans.map((plan) => (
              <TableRow key={plan.code}>
                <TableCell>
                  <div className="font-medium">{plan.name}</div>
                  {plan.retiredAt && <span className="text-text-muted">Retired</span>}
                </TableCell>
                <TableCell>
                  <div>{formatCount(plan.aiCredits)}</div>
                  {onEdit && !plan.retiredAt && (
                    <Button
                      size="sm"
                      variant="link"
                      className="whitespace-nowrap"
                      aria-label={`Edit AI credits for ${plan.name}`}
                      onClick={() =>
                        onEdit({
                          kind: 'plan',
                          id: plan.code,
                          name: plan.name,
                          value: plan.aiCredits,
                        })
                      }
                    >
                      Edit AI credits
                    </Button>
                  )}
                </TableCell>
                <TableCell>{formatMoney(plan.monthlyPricePoisha)}</TableCell>
                <TableCell>{formatMoney(plan.quarterlyPricePoisha)}</TableCell>
                <TableCell>{formatMoney(plan.yearlyPricePoisha)}</TableCell>
                <TableCell>{plan.trialDays}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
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

function TopUpTables({ aiTopUp, onEdit }: { aiTopUp: AdminPricing['aiTopUp']; onEdit?: OnEdit }) {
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
              <TableCell>
                <div>{formatMoney(pack.pricePoisha)}</div>
                {onEdit && (
                  <Button
                    size="sm"
                    variant="link"
                    aria-label={`Edit price for ${pack.name}`}
                    onClick={() =>
                      onEdit({
                        kind: 'pack',
                        id: pack.id,
                        name: pack.name,
                        value: pack.pricePoisha,
                      })
                    }
                  >
                    Edit price
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <dl className="grid grid-cols-2 gap-1 sm:grid-cols-[max-content_1fr] sm:gap-x-6">
        <dt className="text-text-muted">Custom amount</dt>
        <dd>
          {formatMoney(aiTopUp.custom.minPoisha)} to {formatMoney(aiTopUp.custom.maxPoisha)}, in
          steps of {formatMoney(aiTopUp.custom.stepPoisha)}
        </dd>
        <dt className="text-text-muted">Custom rate</dt>
        <dd>
          {formatMoney(aiTopUp.custom.stepPoisha)} gives {aiTopUp.custom.creditsPerStep} credits
        </dd>
        <dt className="text-text-muted">VAT on top-ups</dt>
        <dd>{aiTopUp.vatRateBasisPoints / 100}%</dd>
        <dt className="text-text-muted">Quote valid for</dt>
        <dd>{aiTopUp.quoteValidMinutes} minutes</dd>
        <dt className="text-text-muted">Payment methods</dt>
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
