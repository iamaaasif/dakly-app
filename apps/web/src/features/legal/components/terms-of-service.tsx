import { LegalPage, type LegalSection } from './legal-page';

const termsSections: LegalSection[] = [
  {
    heading: 'Your account',
    body: (
      <p>
        You must give true details and keep your password private. The person who creates the shop
        is its owner and is responsible for what the shop&apos;s staff do in Dakly.
      </p>
    ),
  },
  {
    heading: 'Your shop and your customers',
    body: (
      <p>
        You own your shop&apos;s data. You promise that you have the right to message your
        customers, that you follow the rules of Meta and WhatsApp, and that you follow Bangladeshi
        law. Do not use Dakly to send spam, to sell banned goods, or to mislead customers about
        prices or stock.
      </p>
    ),
  },
  {
    heading: 'AI replies',
    body: (
      <p>
        The AI agent answers from the products and rules you set. You can turn it off, and you can
        take over any chat. You are responsible for the replies your shop sends, including those the
        AI sends on your behalf.
      </p>
    ),
  },
  {
    heading: 'Connected services',
    body: (
      <p>
        Dakly connects to Facebook, Instagram, WhatsApp, payment providers and couriers with your
        permission. Those services have their own terms. If one of them stops working or limits your
        account, Dakly cannot control it.
      </p>
    ),
  },
  {
    heading: 'Plans and payment',
    body: (
      <p>
        Paid plans and AI credits are charged as shown on the Billing screen. You can cancel at any
        time. Charges already made are not refunded unless the law or a Dakly refund says so.
      </p>
    ),
  },
  {
    heading: 'Ending use',
    body: (
      <p>
        You can export your data and close your shop. We can suspend an account that breaks these
        terms, after telling you why when we can. How data is deleted is on the{' '}
        <a href="/data-deletion" className="text-action underline">
          data deletion page
        </a>
        .
      </p>
    ),
  },
  {
    heading: 'Changes',
    body: (
      <p>
        If we change these terms in a way that matters, we will ask you to accept the new version in
        the app.
      </p>
    ),
  },
];

export function TermsOfService() {
  return (
    <LegalPage
      title="Terms of service"
      updated="30 November 2026"
      intro="These terms apply when you create a Dakly account or use Dakly for your shop."
      sections={termsSections}
    />
  );
}
