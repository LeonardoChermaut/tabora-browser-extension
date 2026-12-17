import { ChromeRuntimeAdapter } from "./chrome-runtime.adapter.js";
import { ChromeTabsAdapter } from "./chrome-tabs.adapter.js";
const TOP_FRAME_ID=0;
export class ChromeMessenger{
static instance=null;
runtime=ChromeRuntimeAdapter.getInstance();
tabs=ChromeTabsAdapter.getInstance();
constructor(){}
static getInstance=()=>{
if(!ChromeMessenger.instance){
ChromeMessenger.instance=new ChromeMessenger();
}
return ChromeMessenger.instance;
};
sendRequest=(requestType,payload={})=>this.runtime.sendMessage({type:requestType,payload});
sendContentCommand=(tabId,commandType,payload={})=>this.tabs.sendMessage(tabId,{type:commandType,payload},{frameId:TOP_FRAME_ID});
openEventPort=(onPushEvent)=>{
const port=this.runtime.connectPort("POPUP_EVENTS");
if(!port?.onMessage){
return{close:()=>{}};
}
port.onMessage.addListener((message)=>{
if(message&&typeof message==="object"&&"type" in message&&"payload" in message){
onPushEvent(message);
}
});
return{close:()=>port.disconnect?.()};
};
sendContentRequest=async(requestType,payload={})=>{
if(!this.runtime.isExtensionRuntime()){
return null;
}
try{
const response=await this.runtime.sendMessage({
type:requestType,
payload,
});
if(response?.ok&&response.payload){
return response.payload;
}
return null;
}
catch{
return null;
}
};
}
