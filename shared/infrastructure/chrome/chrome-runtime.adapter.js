import { ChromeApiError } from "./chrome-api-error.js";
export class ChromeRuntimeAdapter{
static instance=null;
constructor(){}
static getInstance=()=>{
if(!ChromeRuntimeAdapter.instance){
ChromeRuntimeAdapter.instance=new ChromeRuntimeAdapter();
}
return ChromeRuntimeAdapter.instance;
};
isChromeAvailable=()=>typeof chrome!=="undefined"&&Boolean(chrome.tabs);
isExtensionRuntime=()=>typeof chrome!=="undefined"&&Boolean(chrome.runtime?.id);
getRuntimeId=()=>{
if(typeof chrome==="undefined"||!chrome.runtime){
return undefined;
}
return chrome.runtime.id;
};
getLastErrorMessage=()=>{
if(typeof chrome==="undefined"||!chrome.runtime?.lastError){
return null;
}
return chrome.runtime.lastError.message??"Chrome runtime error";
};
getExtensionUrl=(resourcePath)=>{
if(typeof chrome==="undefined"||!chrome.runtime?.getURL){
return resourcePath;
}
return chrome.runtime.getURL(resourcePath);
};
callApi=async(executor,fallbackValue)=>{
if(typeof chrome==="undefined"){
if(fallbackValue!==undefined){
return fallbackValue;
}
throw new ChromeApiError("CHROME_UNAVAILABLE","Chrome APIs are not available");
}
try{
const responsePayload=await executor();
const lastErrorMessage=this.getLastErrorMessage();
if(lastErrorMessage){
throw new ChromeApiError("CHROME_RUNTIME_ERROR",lastErrorMessage);
}
return responsePayload;
}
catch(caughtError){
if(fallbackValue!==undefined){
return fallbackValue;
}
if(caughtError instanceof ChromeApiError){
throw caughtError;
}
throw new ChromeApiError("CHROME_API_FAILED",caughtError instanceof Error?caughtError.message:String(caughtError));
}
};
sendMessage=(messagePayload)=>{
if(typeof chrome==="undefined"||!chrome.runtime?.sendMessage){
return Promise.resolve({
ok:false,
error:{code:"CHROME_UNAVAILABLE",message:"Chrome APIs are not available"},
});
}
return new Promise((resolve)=>{
chrome.runtime.sendMessage(messagePayload,(rawResponse)=>{
const lastErrorMessage=this.getLastErrorMessage();
if(lastErrorMessage){
resolve({
ok:false,
error:{
code:"CHROME_API_FAILED",
message:lastErrorMessage,
},
});
return;
}
resolve(rawResponse);
});
});
};
connectPort=(portName)=>{
if(typeof chrome==="undefined"||!chrome.runtime?.connect){
return null;
}
try{
return chrome.runtime.connect({name:portName});
}
catch{
return null;
}
};
subscribeMessages=(listener)=>{
if(typeof chrome==="undefined"||!chrome.runtime?.onMessage){
return()=>{};
}
chrome.runtime.onMessage.addListener(listener);
return()=>{
chrome.runtime.onMessage.removeListener(listener);
};
};
subscribeConnections=(listener)=>{
if(typeof chrome==="undefined"||!chrome.runtime?.onConnect){
return()=>{};
}
chrome.runtime.onConnect.addListener(listener);
return()=>{};
};
}
