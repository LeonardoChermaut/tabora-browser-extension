import { ChromeRuntimeAdapter } from "./chrome-runtime.adapter.js";
export class ChromeTabsAdapter{
static instance=null;
runtime=ChromeRuntimeAdapter.getInstance();
constructor(){}
static getInstance=()=>{
if(!ChromeTabsAdapter.instance){
ChromeTabsAdapter.instance=new ChromeTabsAdapter();
}
return ChromeTabsAdapter.instance;
};
hasApi=()=>typeof chrome!=="undefined"&&Boolean(chrome.tabs);
query=async(queryProperties={})=>{
if(!this.hasApi()){
return[];
}
return this.runtime.callApi(()=>chrome.tabs.query(queryProperties),[]);
};
getById=async(tabId)=>{
if(!this.hasApi()){
return null;
}
return this.runtime.callApi(()=>chrome.tabs.get(tabId),null);
};
getActive=async()=>{
if(!this.hasApi()){
return null;
}
const focusedTabs=await this.query({active:true,lastFocusedWindow:true});
if(focusedTabs[0]){
return focusedTabs[0];
}
const activeTabs=await this.query({active:true});
return activeTabs[0]??null;
};
create=async(createProperties)=>{
if(!this.hasApi()){
return null;
}
return this.runtime.callApi(()=>chrome.tabs.create(createProperties),null);
};
update=async(tabId,updateProperties)=>{
if(!this.hasApi()){
return null;
}
return this.runtime.callApi(()=>chrome.tabs.update(tabId,updateProperties),null);
};
remove=async(tabIds)=>{
if(!this.hasApi()){
return;
}
await this.runtime.callApi(()=>chrome.tabs.remove(tabIds),undefined);
};
duplicate=async(tabId)=>{
if(!this.hasApi()){
return null;
}
return this.runtime.callApi(()=>chrome.tabs.duplicate(tabId),null);
};
moveToWindow=async(tabId,windowId,indexPosition=-1)=>{
if(!this.hasApi()){
return false;
}
try{
await chrome.tabs.move(tabId,{windowId,index:indexPosition});
return true;
}
catch{
return false;
}
};
captureVisibleTab=async(windowId,options={format:"png"})=>{
if(!this.hasApi()||!chrome.tabs.captureVisibleTab){
return null;
}
const captureFn=chrome.tabs.captureVisibleTab;
return this.runtime.callApi(()=>captureFn(windowId,options));
};
sendMessage=(tabId,messagePayload,options={})=>{
if(!this.hasApi()||!chrome.tabs.sendMessage){
return Promise.resolve({
ok:false,
error:{code:"CHROME_UNAVAILABLE",message:"Chrome tabs API unavailable"},
});
}
return new Promise((resolve)=>{
chrome.tabs.sendMessage(tabId,messagePayload,options,(rawResponse)=>{
const lastErrorMessage=this.runtime.getLastErrorMessage();
if(lastErrorMessage){
resolve({
ok:false,
error:{
code:"CONTENT_UNAVAILABLE",
message:lastErrorMessage,
},
});
return;
}
resolve(rawResponse??{ok:true});
});
});
};
subscribeEvents=(callbacks)=>{
if(!this.hasApi()){
return()=>{};
}
const tabsApi=chrome.tabs;
const handleCreated=(tabRecord)=>callbacks.onCreated?.(tabRecord);
const handleRemoved=(tabId)=>callbacks.onRemoved?.(tabId);
const handleMoved=(tabId,moveDetails)=>callbacks.onMoved?.(tabId,moveDetails);
const handleAttached=(tabId,attachDetails)=>callbacks.onAttached?.(tabId,attachDetails);
const handleDetached=(tabId,detachDetails)=>callbacks.onDetached?.(tabId,detachDetails);
const handleUpdated=(tabId,changeDetails,tabRecord)=>callbacks.onUpdated?.(tabId,changeDetails,tabRecord);
const handleActivated=(activeDetails)=>callbacks.onActivated?.(activeDetails);
tabsApi.onCreated.addListener(handleCreated);
tabsApi.onRemoved.addListener(handleRemoved);
tabsApi.onMoved.addListener(handleMoved);
tabsApi.onAttached.addListener(handleAttached);
tabsApi.onDetached.addListener(handleDetached);
tabsApi.onUpdated.addListener(handleUpdated);
tabsApi.onActivated?.addListener(handleActivated);
return()=>{
tabsApi.onCreated.removeListener?.(handleCreated);
tabsApi.onRemoved.removeListener?.(handleRemoved);
tabsApi.onMoved.removeListener?.(handleMoved);
tabsApi.onAttached.removeListener?.(handleAttached);
tabsApi.onDetached.removeListener?.(handleDetached);
tabsApi.onUpdated.removeListener?.(handleUpdated);
tabsApi.onActivated?.removeListener?.(handleActivated);
};
};
}
