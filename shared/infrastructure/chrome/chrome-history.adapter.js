import { ChromeApiError } from "./chrome-api-error.js";
import { ChromeRuntimeAdapter } from "./chrome-runtime.adapter.js";
export class ChromeHistoryAdapter{
static instance=null;
runtime=ChromeRuntimeAdapter.getInstance();
constructor(){}
static getInstance=()=>{
if(!ChromeHistoryAdapter.instance){
ChromeHistoryAdapter.instance=new ChromeHistoryAdapter();
}
return ChromeHistoryAdapter.instance;
};
hasApi=()=>typeof chrome!=="undefined"&&Boolean(chrome.history?.search);
search=async(queryOptions)=>{
if(!this.hasApi()){
return[];
}
return this.runtime.callApi(()=>chrome.history.search(queryOptions),[]);
};
deleteUrl=async(targetUrl)=>{
if(!targetUrl.trim()){
throw new ChromeApiError("INVALID_URL","History URL is required");
}
if(!this.hasApi()||!chrome.history.deleteUrl){
throw new ChromeApiError("CHROME_UNAVAILABLE","Chrome history API is not available");
}
await this.runtime.callApi(()=>chrome.history.deleteUrl({url:targetUrl}));
};
deleteAll=async()=>{
if(!this.hasApi()||!chrome.history.deleteAll){
throw new ChromeApiError("CHROME_UNAVAILABLE","Chrome history API is not available");
}
await this.runtime.callApi(()=>chrome.history.deleteAll());
};
subscribeRemoved=(listener)=>{
if(typeof chrome==="undefined"||!chrome.history?.onVisitRemoved){
return()=>{};
}
chrome.history.onVisitRemoved.addListener(listener);
return()=>{
chrome.history?.onVisitRemoved?.removeListener?.(listener);
};
};
}
