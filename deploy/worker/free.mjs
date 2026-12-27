// Адаптер выпуска без магазина. Реквизиты окружения не могут включить оплату.
export const promotionMode=()=>'free';
export const paymentShop=()=>undefined;
export const withPromotions=(_env,items)=>items;
export const reconcilePromotions=()=>{};
export function promotionRequest(){
  return new Response(null,{status:404});
}
