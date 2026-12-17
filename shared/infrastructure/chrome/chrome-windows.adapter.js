import { ChromeRuntimeAdapter } from "./chrome-runtime.adapter.js";
export class ChromeWindowsAdapter{
static instance=null;
runtime=ChromeRuntimeAdapter.getInstance();
constructor(){}
static getInstance=()=>{
if(!ChromeWindowsAdapter.instance){
ChromeWindowsAdapter.instance=new ChromeWindowsAdapter();
}
return ChromeWindowsAdapter.instance;
};
hasApi=()=>typeof chrome!=="undefined"&&Boolean(chrome.windows);
getAll=async(queryOptions={})=>{
if(!this.hasApi()){
return[];
}
return this.runtime.callApi(()=>chrome.windows.getAll(queryOptions),[]);
};
update=async(windowId,updateProperties)=>{
if(!this.hasApi()){
return;
}
await this.runtime.callApi(()=>chrome.windows.update(windowId,updateProperties),undefined);
};
}
