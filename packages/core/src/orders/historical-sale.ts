export type HistoricalSale = {
  id: string;
  number: number;
  contactId: string | null;
  name: string;
  amountPoisha: number;
  soldAt: Date;
  userId: string | null;
};

// A counter sale is already paid and delivered. It has no new stock or delivery work.
export function historicalSaleOrder(storeId: string, sale: HistoricalSale) {
  return {
    id: sale.id,
    storeId,
    number: sale.number,
    buyerContactId: sale.contactId,
    buyerName: sale.name,
    recipientName: sale.name,
    createdByType: sale.userId ? ('user' as const) : ('sync' as const),
    createdByUserId: sale.userId,
    stage: 'delivered' as const,
    paymentStatus: 'paid' as const,
    itemsSubtotalPoisha: sale.amountPoisha,
    deliveredItemsSubtotalPoisha: sale.amountPoisha,
    deliveredOrderDiscountPoisha: 0,
    codAmountPoisha: 0,
    deliveredAt: sale.soldAt,
    createdAt: sale.soldAt,
    updatedAt: sale.soldAt,
  };
}
