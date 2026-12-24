import assert from 'node:assert/strict';
import test from 'node:test';
import type Stripe from 'stripe';
import { quotePromotion, checkoutPromotion } from './subscription-promotion';

function fixture(customer: string | null = null) {
  const previews: Stripe.InvoiceCreatePreviewParams[] = [];
  const stripe = {
    promotionCodes: { list: async ({code}:{code:string}) => ({data: code === 'SAVE' ? [{
      id:'promo_save', customer, active:true, code, restrictions:{minimum_amount:6000, minimum_amount_currency:'usd'},
      promotion:{coupon:{valid:true,duration:'once'}},
    }] : []}) },
    invoices: {createPreview: async (params:Stripe.InvoiceCreatePreviewParams) => {
      previews.push(params);
      return {currency:'usd',subtotal:12900,total_discount_amounts:[{amount:2500}]};
    }},
  } as unknown as Stripe;
  return {stripe, previews};
}
const prices = {starter:'price_starter', pro:'price_pro'};
test('Stripe preview returns only eligible plans and passes the promotion, not the coupon', async () => {
  const {stripe, previews} = fixture();
  const quote = await quotePromotion(stripe, ' SAVE ', prices, 'cus_1');
  assert.deepEqual(quote?.amounts,{pro:10400});
  assert.equal(quote?.duration,'once');
  assert.equal(previews.length,1);
  assert.equal(previews[0].customer,'cus_1');
  assert.deepEqual(previews[0].discounts,[{promotion_code:'promo_save'}]);
  assert.deepEqual(previews[0].subscription_details?.items,[{price:'price_pro',quantity:1}]);
});
test('customer restrictions, invalid input and expired codes fail closed',async()=>{
  const {stripe,previews}=fixture('cus_other');
  for(const code of ['SAVE','', 'invalid','x'.repeat(300)]) assert.equal(await quotePromotion(stripe,code,prices,'cus_1'),null);
  assert.equal(previews.length,0);
});
test('checkout revalidates the code and rejects changed or forged quotes', async()=>{
  const {stripe}=fixture();
  const request={code:'SAVE',id:'promo_save',amount:10400};
  assert.equal(await checkoutPromotion(stripe,request,'pro','price_pro','cus_1'),'promo_save');
  for(const input of [{...request,amount:1},{...request,id:'different'},{...request,code:'expired'}]) {
    assert.equal(await checkoutPromotion(stripe,input,'pro','price_pro','cus_1'),null);
  }
});
