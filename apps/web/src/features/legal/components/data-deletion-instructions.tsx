import { LegalPage, type LegalSection } from './legal-page';

const deletionSections: LegalSection[] = [
  {
    heading: 'If you messaged a shop on Messenger, Instagram or WhatsApp',
    body: (
      <ol className="list-decimal space-y-1 pl-5">
        <li>Send a message to Dakly support on WhatsApp (see Contact below).</li>
        <li>
          Say which shop you messaged and the name or Instagram username you used, so we can find
          your chats.
        </li>
        <li>
          We confirm it is you, then erase your chats, messages, comments and saved details for that
          shop. We tell you when it is done.
        </li>
      </ol>
    ),
  },
  {
    heading: 'If you connected a Page or Instagram account to Dakly',
    body: (
      <ol className="list-decimal space-y-1 pl-5">
        <li>
          In Facebook, open Settings, then Business Integrations, find Dakly and choose Remove.
          Dakly stops receiving messages and its access token is no longer valid.
        </li>
        <li>
          To delete the data Dakly already holds, sign in as the shop owner and disconnect the Page
          in Integrations, then ask support to close the shop and delete its data.
        </li>
      </ol>
    ),
  },
  {
    heading: 'What is deleted',
    body: (
      <p>
        Customers, chats, messages, comments, orders&apos; contact links, products, files and access
        tokens of the shop. Records we must keep by law, such as payment records for Dakly&apos;s
        own charges, are kept without the shop&apos;s customer data.
      </p>
    ),
  },
  {
    heading: 'How long it takes',
    body: <p>We act on a request within 30 days.</p>,
  },
];

export function DataDeletionInstructions() {
  return (
    <LegalPage
      title="Delete your data"
      updated="30 November 2026"
      intro="This page tells you how to have your data removed from Dakly. It covers people who messaged a shop and shop owners who connected Facebook or Instagram."
      sections={deletionSections}
    />
  );
}
