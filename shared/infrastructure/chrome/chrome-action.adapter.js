import { ChromeRuntimeAdapter } from "./chrome-runtime.adapter.js";
export class ChromeActionAdapter{
static instance=null;
runtime=ChromeRuntimeAdapter.getInstance();
constructor(){}
static getInstance=()=>{
if(!ChromeActionAdapter.instance){
ChromeActionAdapter.instance=new ChromeActionAdapter();
}
return ChromeActionAdapter.instance;
};
hasActionApi=()=>typeof chrome!=="undefined"&&Boolean(chrome.action);
hasCommandsApi=()=>typeof chrome!=="undefined"&&Boolean(chrome.commands);
setPopup=async(tabId,popupPath)=>{
if(!this.hasActionApi()||!chrome.action?.setPopup){
return;
}
const setPopupFn=chrome.action.setPopup;
const popupDetails=typeof tabId==="number"?{tabId,popup:popupPath}:{popup:popupPath};
await this.runtime.callApi(()=>setPopupFn(popupDetails),undefined);
};
openPopup=async(windowId)=>{
if(!this.hasActionApi()||!chrome.action?.openPopup){
return false;
}
const openPopupFn=chrome.action.openPopup;
try{
await this.runtime.callApi(()=>openPopupFn(typeof windowId==="number"?{windowId}:undefined));
return true;
}
catch{
return false;
}
};
subscribeActionClicked=(listener)=>{
if(!this.hasActionApi()||!chrome.action?.onClicked){
return()=>{};
}
const actionApi=chrome.action;
actionApi.onClicked.addListener(listener);
return()=>{
actionApi.onClicked.removeListener?.(listener);
};
};
subscribeCommand=(listener)=>{
if(!this.hasCommandsApi()||!chrome.commands?.onCommand){
return()=>{};
}
const commandsApi=chrome.commands;
commandsApi.onCommand.addListener(listener);
return()=>{
commandsApi.onCommand.removeListener?.(listener);
};
};
}
