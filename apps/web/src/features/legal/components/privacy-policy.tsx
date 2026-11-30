import { LegalPage, type LegalSection } from './legal-page';

const privacySections: LegalSection[] = [
  {
    heading: 'Who is who',
    body: (
      <p>
        A shop that uses Dakly decides why its customer data is used. Dakly processes that data for
        the shop to run the service. Dakly is also the controller of the shop owner&apos;s and staff
        members&apos; own account data.
      </p>
    ),
  },
  {
    heading: 'Data we receive from Facebook and Instagram',
    body: (
      <>
        <p>
          When a shop owner connects a Facebook Page, we receive the Page name, Page id and a Page
          access token. If an Instagram professional account is linked, we also receive its name,
          username, follower count and id.
        </p>
        <p>
          When a customer messages the Page or Instagram account, or comments on a post, we receive
          the message or comment text, photos they send, their name and profile picture where Meta
          provides them, and a Meta-scoped id. We do not receive the customer&apos;s email, phone
          number or friends list from Meta.
        </p>
        <p>
          For publishing, we send the posts a shop writes to its own Page or Instagram account. We
          read like counts, comment counts and reach for those posts to show the shop how they did.
        </p>
      </>
    ),
  },
  {
    heading: 'What we use it for',
    body: (
      <ul className="list-disc space-y-1 pl-5">
        <li>Showing messages and comments to the shop&apos;s staff and sending their replies.</li>
        <li>
          Letting the shop&apos;s AI sales agent draft or send replies from the shop&apos;s own
          products and rules. Message text goes to an AI model provider for this and is not used to
          train models.
        </li>
        <li>Creating orders, tracking deliveries and keeping a customer history for the shop.</li>
        <li>Publishing the shop&apos;s posts and showing how they performed.</li>
      </ul>
    ),
  },
  {
    heading: 'Who can see it',
    body: (
      <p>
        Only the shop&apos;s own owner and staff, within the roles the owner gives them. Data of one
        shop is never shown to another shop. Dakly support staff can open a shop only when the owner
        gives access, and each access is recorded. We do not sell data and we do not share it for
        advertising. Service providers that host data or send messages for us process it under our
        instructions.
      </p>
    ),
  },
  {
    heading: 'How long we keep it',
    body: (
      <p>
        We keep a shop&apos;s data while the shop has an account. When a shop deletes a customer,
        the customer&apos;s chats, messages and comments are erased after 30 days, or at once if the
        owner erases them. When a shop closes, we delete its data as described on the{' '}
        <a href="/data-deletion" className="text-action underline">
          data deletion page
        </a>
        . Disconnecting a Page or Instagram account deletes its access token and stops new messages
        from arriving.
      </p>
    ),
  },
  {
    heading: 'Your choices',
    body: (
      <p>
        You can ask to see or delete your data at any time. If you messaged a shop, ask the shop or
        contact us and we will pass it to the shop or handle it. Steps are on the{' '}
        <a href="/data-deletion" className="text-action underline">
          data deletion page
        </a>
        . Shop owners can also remove Dakly in Facebook settings under Business Integrations.
      </p>
    ),
  },
  {
    heading: 'Security',
    body: (
      <p>
        Data is encrypted in transit. Access tokens are stored encrypted. Each shop&apos;s rows are
        separated in the database so one shop cannot read another&apos;s.
      </p>
    ),
  },
];

export function PrivacyPolicy() {
  return (
    <LegalPage
      title="Privacy policy"
      updated="30 November 2026"
      intro="Dakly gives online shops in Bangladesh one inbox for Messenger, Instagram and WhatsApp, with orders, products and AI replies. This policy says what data Dakly handles for shops and for the people who message them."
      sections={privacySections}
    />
  );
}
