import { ChromeRuntimeAdapter } from "./chrome-runtime.adapter.js";
export class ChromeBrowsingDataAdapter{
static instance=null;
runtime=ChromeRuntimeAdapter.getInstance();
constructor(){}
static getInstance=()=>{
if(!ChromeBrowsingDataAdapter.instance){
ChromeBrowsingDataAdapter.instance=new ChromeBrowsingDataAdapter();
}
return ChromeBrowsingDataAdapter.instance;
};
hasApi=()=>typeof chrome!=="undefined"&&Boolean(chrome.browsingData?.remove);
remove=async(options,categories)=>{
if(!this.hasApi()||!chrome.browsingData){
return;
}
const removeFn=chrome.browsingData.remove;
await this.runtime.callApi(()=>removeFn(options,categories));
};
}
