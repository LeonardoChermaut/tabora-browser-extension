import { ChromeRuntimeAdapter } from "./chrome-runtime.adapter.js";
export class ChromeDownloadsAdapter{
static instance=null;
runtime=ChromeRuntimeAdapter.getInstance();
constructor(){}
static getInstance=()=>{
if(!ChromeDownloadsAdapter.instance){
ChromeDownloadsAdapter.instance=new ChromeDownloadsAdapter();
}
return ChromeDownloadsAdapter.instance;
};
search=async(queryOptions)=>{
if(typeof chrome==="undefined"||!chrome.downloads?.search){
return[];
}
const searchFn=chrome.downloads.search;
return this.runtime.callApi(()=>searchFn(queryOptions),[]);
};
open=(downloadId)=>{
try{
chrome.downloads?.open?.(downloadId);
}
catch{}
};
show=(downloadId)=>{
try{
chrome.downloads?.show?.(downloadId);
}
catch{}
};
startDownload=async(options)=>{
if(typeof chrome==="undefined"||!chrome.downloads?.download){
return null;
}
const downloadFn=chrome.downloads.download;
return this.runtime.callApi(()=>downloadFn(options));
};
}
