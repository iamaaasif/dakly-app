import { describe, expect, it } from 'vitest';

import { defaultShopRules, refuseToolCall, shopRulesFrom } from './shop-rules';

describe('shopRulesFrom', () => {
  it('gives a shop that never saved the defaults', () => {
    expect(shopRulesFrom({ abilities: {}, handoverRules: {} })).toEqual(defaultShopRules);
  });

  it('keeps what the owner saved and fills the switches added since', () => {
    const rules = shopRulesFrom({
      abilities: { showProducts: false, confirmOrders: false },
      handoverRules: { refundsAndExchanges: false },
      replyLanguage: 'bn',
      extraRules: '  Call every customer apu.  ',
    });
    expect(rules).toEqual({
      replyLanguage: 'bn',
      extraRules: 'Call every customer apu.',
      handover: { ...defaultShopRules.handover, refundsAndExchanges: false },
      showProducts: false,
      takeOrders: true,
      confirmOrders: false,
      suggestAddOns: false,
      followUp: 'hot',
    });
  });

  it('keeps add-on suggestions off until the owner turns them on', () => {
    expect(shopRulesFrom({ abilities: {}, handoverRules: {} }).suggestAddOns).toBe(false);
    expect(
      shopRulesFrom({ abilities: { suggestAddOns: true }, handoverRules: {} }).suggestAddOns,
    ).toBe(true);
  });

  it('ignores a hand-over key an older save holds', () => {
    expect(shopRulesFrom({ abilities: {}, handoverRules: { refund: true } })).toEqual(
      defaultShopRules,
    );
  });

  it('treats blank extra rules as none', () => {
    expect(
      shopRulesFrom({ abilities: {}, handoverRules: {}, extraRules: '  ' }).extraRules,
    ).toBeNull();
  });
});

describe('refuseToolCall', () => {
  const call = (name: string, args: object = {}) => ({ name, argumentsJson: JSON.stringify(args) });

  it('never refuses a discount or an angry customer hand-over, which no switch lets the AI take', () => {
    const allOff = {
      ...defaultShopRules,
      handover: {
        damagedOrWrong: false,
        refundsAndExchanges: false,
        specialRequests: false,
        discounts: false,
      },
    };
    for (const reason of ['angry', 'asked_for_person', 'other', 'out_of_scope'])
      expect(refuseToolCall(allOff, call('hand_over', { reason })), reason).toBeUndefined();
  });

  it('asks the model to check once before it hands over a first discount ask or a ready_to_buy while orders are on, then lets it through', () => {
    const first = refuseToolCall(defaultShopRules, call('hand_over', { reason: 'discount' }));
    expect(first?.kind).toBe('error');
    const again = refuseToolCall(defaultShopRules, call('hand_over', { reason: 'discount' }), [
      first && 'result' in first ? first.result : undefined,
    ]);
    expect(again).toBeUndefined();
    expect(
      refuseToolCall(defaultShopRules, call('hand_over', { reason: 'ready_to_buy' }))?.kind,
    ).toBe('error');
    expect(
      refuseToolCall(
        { ...defaultShopRules, takeOrders: false },
        call('hand_over', { reason: 'ready_to_buy' }),
      ),
    ).toBeUndefined();
  });

  it('refuses a refund or complaint hand-over only while its switch is off', () => {
    const noComplaints = {
      ...defaultShopRules,
      handover: { ...defaultShopRules.handover, damagedOrWrong: false },
    };
    expect(refuseToolCall(noComplaints, call('hand_over', { reason: 'complaint' }))?.kind).toBe(
      'error',
    );
    expect(refuseToolCall(noComplaints, call('hand_over', { reason: 'refund' }))).toBeUndefined();
    expect(
      refuseToolCall(defaultShopRules, call('hand_over', { reason: 'complaint' })),
    ).toBeUndefined();
  });

  it('survives a hand-over call with unreadable arguments', () => {
    expect(
      refuseToolCall(defaultShopRules, { name: 'hand_over', argumentsJson: '{' }),
    ).toBeUndefined();
  });

  it('hands over a buyer when taking orders is off, and confirming is off with it', () => {
    const noOrders = { ...defaultShopRules, takeOrders: false };
    expect(refuseToolCall(noOrders, call('draft_order'))).toEqual({
      kind: 'handover',
      reason: 'ready_to_buy',
    });
    expect(refuseToolCall(noOrders, call('confirm_order'))?.kind).toBe('handover');
    expect(refuseToolCall(defaultShopRules, call('draft_order'))).toBeUndefined();
  });

  it('lets a generic product-type search through when the browse listed one product of that type', () => {
    const browsed = [
      {
        tool: 'browse_products',
        result: { categories: ['Cloth'], products: [{ name: 'Red Panjabi' }] },
      },
    ];
    expect(
      refuseToolCall(defaultShopRules, call('search_products', { query: 'panjabi' }), browsed),
    ).toBeUndefined();
    expect(
      refuseToolCall(
        defaultShopRules,
        call('search_products', { query: ' red panjabi ' }),
        browsed,
      ),
    ).toMatchObject({ result: { error: 'ALREADY_BROWSED' } });
  });

  it('refuses a search for a product browse_products just listed, and lets a new product through', () => {
    const browsed = [
      { tool: 'browse_products', result: { categories: ['Cloth'], products: [{ name: 'কুর্তি' }] } },
    ];
    expect(
      refuseToolCall(defaultShopRules, call('search_products', { query: 'কুর্তি' }), browsed),
    ).toMatchObject({ kind: 'error', result: { error: 'ALREADY_BROWSED' } });
    expect(
      refuseToolCall(defaultShopRules, call('search_products', { query: 'শাড়ি' }), browsed),
    ).toBeUndefined();
    expect(
      refuseToolCall(defaultShopRules, call('search_products', { query: 'কুর্তি' })),
    ).toBeUndefined();
  });
});
