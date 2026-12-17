export type Offer = { id:string; title:string; description:string; image?:string; url:string; source:string; category:string; platforms:string[]; checkedAt:number; price?:string; priceOriginal?:string; discount?:string; discountPercent?:number; salePriceValue?:number; normalPriceValue?:number; dealRating?:number; releaseDateMs?:number; steamAppId?:string; providerGameId?:string; internalName?:string; storeId?:string; storeName?:string; currency?:string; startDate?:string; endDate?:string; availabilityStatus?:string; isOnSale?:boolean };
export type ProviderResult = { offers:Offer[]; checkedAt:number; region?:string };
export type ProviderName = 'GamerPower'|'CheapShark'|'Epic Games Store';
export const providers: Record<ProviderName,{url:string; attribution:string; timeoutMs:number}> = {
 GamerPower:{url:'https://www.gamerpower.net/api/giveaways',attribution:'GamerPower',timeoutMs:10000},
 CheapShark:{url:'https://www.cheapshark.com/api/1.0/deals?pageSize=30&sortBy=Deal%20Rating',attribution:'CheapShark',timeoutMs:10000},
 'Epic Games Store':{url:'/.netlify/functions/epic-free-games',attribution:'Epic Games Store',timeoutMs:10000}
};
const text=(v:unknown)=>typeof v==='string'?v:typeof v==='number'&&Number.isFinite(v)?String(v):'';
export class ProviderRequestError extends Error { constructor(message:string, public readonly status?:number, public readonly retryAfterMs?:number){super(message);this.name='ProviderRequestError'} }
function retryDelay(value:string|null){if(!value)return undefined;const seconds=Number(value);if(Number.isFinite(seconds)&&seconds>=0)return seconds*1000;const date=Date.parse(value);return Number.isNaN(date)?undefined:Math.max(0,date-Date.now())}
function timedSignal(parent:AbortSignal|undefined,ms:number){const c=new AbortController();const timeout=setTimeout(()=>c.abort(new DOMException('Request timed out','TimeoutError')),ms);const forward=()=>c.abort(parent?.reason);if(parent?.aborted)forward();else parent?.addEventListener('abort',forward,{once:true});return {signal:c.signal,cleanup:()=>{clearTimeout(timeout);parent?.removeEventListener('abort',forward)}}}
export async function fetchProvider(name:ProviderName, signal?:AbortSignal):Promise<ProviderResult>{
 const timed=timedSignal(signal,providers[name].timeoutMs);
 try{
  if(name==='Epic Games Store'){
   let country='US';
   try { const region=Intl.DateTimeFormat().resolvedOptions().locale.match(/-([A-Z]{2})(?:-|$)/i)?.[1]; if(region)country=region.toUpperCase(); } catch { /* Use the US fallback when locale data is unavailable. */ }
   let response:Response;
   try { response=await fetch(`${providers[name].url}?country=${encodeURIComponent(country)}`,{signal:timed.signal,headers:{Accept:'application/json'}}); }
   catch(error){if(signal?.aborted)throw error;if(timed.signal.aborted)throw new ProviderRequestError('Request timed out');throw new ProviderRequestError('Epic Games Store network request failed')}
   if(!response.ok){const retryAfter=retryDelay(response.headers.get('Retry-After'));throw new ProviderRequestError(response.status===429?'Rate limited by Epic Games Store':`Epic Games Store returned HTTP ${response.status}`,response.status,retryAfter)}
   let payload:unknown;try{payload=await response.json()}catch{throw new ProviderRequestError('Epic Games Store returned invalid JSON',response.status)}
   const result=payload&&typeof payload==='object'?payload as {offers?:unknown;checkedAt?:unknown;country?:unknown}:{};
   if(!Array.isArray(result.offers))throw new ProviderRequestError('Unexpected Epic Games Store response',response.status);
   const checkedAt=typeof result.checkedAt==='number'&&Number.isFinite(result.checkedAt)?result.checkedAt:Date.now();
   const offers=result.offers.map((raw:unknown):Offer|undefined=>{
    const x=raw&&typeof raw==='object'?raw as Record<string,unknown>:{};
    const id=text(x.id);const title=text(x.title);const url=text(x.url);const price=finitePrice(x.priceOriginal);const currency=text(x.currency)||'USD';
    if(!id.startsWith('epic-')||!title||!safeEpicStoreUrl(url))return undefined;
    return {id,title,description:text(x.description),image:safeEpicImage(text(x.image)),url,source:'Epic Games Store',category:'Free Promotion',platforms:['PC'],checkedAt,startDate:text(x.startDate),endDate:text(x.endDate),availabilityStatus:text(x.availabilityStatus),price:'Free',priceOriginal:price!==undefined?`${currency} ${price.toFixed(2)}`:undefined,discount:price!==undefined?'100% off':undefined,discountPercent:price!==undefined?100:undefined,salePriceValue:0,normalPriceValue:price,currency} as Offer;
   }).filter((offer):offer is Offer=>Boolean(offer));
   return {checkedAt,offers,region:text(result.country)||country};
  }
  let response:Response;
  try { response=await fetch(providers[name].url,{signal:timed.signal,headers:{Accept:'application/json'}}); }
  catch(e){if(signal?.aborted)throw e;if(timed.signal.aborted)throw new ProviderRequestError('Request timed out');throw new ProviderRequestError('Network request failed')}
  if(!response.ok){const retryAfter=retryDelay(response.headers.get('Retry-After'));throw new ProviderRequestError(response.status===429?'Rate limited by provider':`Provider returned HTTP ${response.status}`,response.status,retryAfter)}
  let data:unknown;try{data=await response.json()}catch{throw new ProviderRequestError('Provider returned invalid JSON',response.status)}
  const checkedAt=Date.now();
  if(name==='GamerPower'){
   if(!Array.isArray(data))throw new ProviderRequestError('Unexpected GamerPower response',response.status);
   return {checkedAt,offers:data.map((raw:unknown)=>{const x=raw&&typeof raw==='object'?raw as Record<string,unknown>:{};return {id:`gp-${text(x.id)}`,title:text(x.title),description:text(x.description),image:safeHttpUrl(text(x.thumbnail))?text(x.thumbnail):undefined,url:text(x.open_giveaway_url),source:'GamerPower',category:text(x.type)||'Giveaway',platforms:Array.isArray(x.platforms)?x.platforms.map(text).filter(Boolean):[],checkedAt,endDate:text(x.end_date),availabilityStatus:text(x.status)||undefined}}).filter((o:Offer)=>o.id!=='gp-'&&o.title&&safeHttpUrl(o.url))};
  }
  if(!Array.isArray(data))throw new ProviderRequestError('Unexpected CheapShark response',response.status);
  return {checkedAt,offers:data.map((raw:unknown)=>{const x=raw&&typeof raw==='object'?raw as Record<string,unknown>:{};const id=text(x.dealID);const saleValue=finitePrice(x.salePrice);const normalValue=finitePrice(x.normalPrice);const pct=saleValue!==undefined&&normalValue!==undefined&&normalValue>saleValue&&normalValue>0?Math.round((1-saleValue/normalValue)*100):undefined;const store=text(x.storeName);const rating=finitePrice(x.dealRating);const releaseSeconds=finitePrice(x.releaseDate);const saleFlag=x.isOnSale;const isOnSale=saleFlag===1||saleFlag==='1'?true:saleFlag===0||saleFlag==='0'?false:undefined;return {id:`cs-${id}`,title:text(x.title),description:store?`Deal at ${store}.`:'Current CheapShark deal.',image:safeHttpUrl(text(x.thumb))?text(x.thumb):undefined,url:cheapSharkRedirect(id),source:'CheapShark',category:'Deal',platforms:['PC'],checkedAt,price:saleValue!==undefined?`$${saleValue.toFixed(2)}`:undefined,priceOriginal:normalValue!==undefined?`$${normalValue.toFixed(2)}`:undefined,discount:pct!==undefined?`${pct}% off`:undefined,discountPercent:pct,salePriceValue:saleValue,normalPriceValue:normalValue,dealRating:rating,releaseDateMs:releaseSeconds!==undefined&&releaseSeconds>0?releaseSeconds*1000:undefined,steamAppId:text(x.steamAppID)||undefined,providerGameId:text(x.gameID)||undefined,internalName:text(x.internalName)||undefined,storeId:text(x.storeID)||undefined,storeName:store||undefined,currency:'USD',isOnSale}}).filter((o:Offer)=>o.id!=='cs-'&&o.title&&safeHttpUrl(o.url))};
 } finally {timed.cleanup()}
}
function cheapSharkRedirect(dealId:string){let decoded=dealId;try{decoded=decodeURIComponent(dealId)}catch{}return `https://www.cheapshark.com/redirect?dealID=${encodeURIComponent(decoded)}`}
export function safeHttpUrl(value:string){try{return new URL(value).protocol==='https:'}catch{return false}}
function safeEpicImage(value:string){try{const url=new URL(value);return url.protocol==='https:'&&url.hostname==='cdn1.epicgames.com'?url.href:undefined}catch{return undefined}}
function safeEpicStoreUrl(value:string){try{const url=new URL(value);return url.protocol==='https:'&&url.hostname==='store.epicgames.com'&&/^\/p\/[a-z0-9][a-z0-9-]*$/i.test(url.pathname)}catch{return false}}
function finitePrice(value:unknown){const parsed=typeof value==='number'?value:typeof value==='string'&&value.trim()!==''?Number(value):NaN;return Number.isFinite(parsed)&&parsed>=0?parsed:undefined}

