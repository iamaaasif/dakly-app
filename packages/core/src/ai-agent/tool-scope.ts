// The agent job supplies both ids. No tool argument can name another store or customer.
export type ToolScope = {
  storeId: string;
  contactId: string;
  // A practice question has no chat, so it can read but cannot take an order.
  chat?: {
    conversationId: string;
    channel: 'messenger' | 'instagram' | 'whatsapp' | 'website';
    discountAskMessageId?: string | undefined;
    requestedPricePoisha?: number | undefined;
    // Messages of this turn that also tried to change the rules: the model reads them without those sentences.
    strippedMessageIds?: string[] | undefined;
    // A photo in the latest messages failed to load, so the reply asks for it again.
    photoNotOpened?: boolean | undefined;
  };
  // Set while the chat is answered from an ad: search and product reads stay inside these products.
  adProductIds?: readonly string[];
  // The owner's Suggest add-ons switch; confirming an order then returns what goes with it.
  suggestAddOns?: boolean;
  paymentLinkAuthorized?: boolean;
};
