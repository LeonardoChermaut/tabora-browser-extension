import { ChromeMessenger } from "./chrome-messenger.adapter.js";
import { ChromeScriptingAdapter } from "./chrome-scripting.adapter.js";
import { ChromeTabsAdapter } from "./chrome-tabs.adapter.js";
const CONTENT_INJECT_RETRY_DELAY_MS=60;
export class ContentDeliveryService{
static instance=null;
messenger=ChromeMessenger.getInstance();
scripting=ChromeScriptingAdapter.getInstance();
tabs=ChromeTabsAdapter.getInstance();
constructor(){}
static getInstance=()=>{
if(!ContentDeliveryService.instance){
ContentDeliveryService.instance=new ContentDeliveryService();
}
return ContentDeliveryService.instance;
};
deliverApply=async(tabId,apply)=>{
const payload=apply;
const firstAttempt=await this.messenger.sendContentCommand(tabId,"CONTENT_APPLY",payload);
if(firstAttempt.ok){
return;
}
const injected=await this.scripting.injectFiles(tabId,["content.js"]);
if(!injected){
return;
}
await new Promise((resolve)=>setTimeout(resolve,CONTENT_INJECT_RETRY_DELAY_MS));
await this.messenger.sendContentCommand(tabId,"CONTENT_APPLY",payload);
};
deliverApplyToMatchingTabs=async(primaryTabId,targetUrl,apply)=>{
await this.deliverApply(primaryTabId,apply);
if(!this.tabs.hasApi()||!targetUrl){
return;
}
const openTabs=await this.tabs.query({});
const siblingTabs=openTabs.filter((browserTab)=>typeof browserTab.id==="number"&&
browserTab.id!==primaryTabId&&
browserTab.url===targetUrl);
await Promise.all(siblingTabs.map((siblingTab)=>this.deliverApply(siblingTab.id,apply)));
};
}
