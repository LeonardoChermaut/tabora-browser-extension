import { mergeClipboardCaptureBatch, normalizeStoredClipboardEntry, } from "./clipboard-entry-normalizer.util.js";
import { BROWSER_ADAPTER_LIMITS } from "../../../shared/constants/browser-adapter-limits.constant.js";
import { PREFERENCES_STORAGE_KEY, TABORA_STORAGE_KEYS, } from "../../../shared/constants/storage-keys.constant.js";
import { ChromeStorageService } from "../../../shared/infrastructure/storage/chrome-storage.service.js";
const CLIPBOARD_BATCH_FLUSH_DELAY_MS=150;
export class SessionClipboardWriter{
static instance=null;
storage;
mutationChain=Promise.resolve();
pendingCaptureInputs=[];
batchFlushTimer=null;
constructor(storage){
this.storage=storage;
}
static getInstance=(storage=ChromeStorageService.getInstance())=>{
if(!SessionClipboardWriter.instance){
SessionClipboardWriter.instance=new SessionClipboardWriter(storage);
}
return SessionClipboardWriter.instance;
};
enqueueSerializedTask=(task)=>{
const nextTask=this.mutationChain.then(task,task);
this.mutationChain=nextTask.then(()=>undefined,()=>undefined);
return nextTask;
};
readEntries=async()=>{
const rawList=await this.storage.get(TABORA_STORAGE_KEYS.clipboardSession,[],{
area:"session",
});
if(!Array.isArray(rawList)){
return[];
}
return rawList
.map(normalizeStoredClipboardEntry)
.filter((entry)=>entry!==null)
.slice(0,BROWSER_ADAPTER_LIMITS.maxClipboardItems);
};
writeEntries=async(entries,onAfterWrite)=>{
const bounded=entries.slice(0,BROWSER_ADAPTER_LIMITS.maxClipboardItems);
await this.storage.set(TABORA_STORAGE_KEYS.clipboardSession,bounded,{area:"session"});
onAfterWrite?.();
};
isCaptureEnabled=async()=>{
const preferences=await this.storage.get(PREFERENCES_STORAGE_KEY,null,{area:"local"});
if(preferences&&typeof preferences.clipboardCaptureEnabled==="boolean"){
return preferences.clipboardCaptureEnabled;
}
return true;
};
clearPendingBatch=()=>{
this.pendingCaptureInputs=[];
if(this.batchFlushTimer!==null){
clearTimeout(this.batchFlushTimer);
this.batchFlushTimer=null;
}
};
flushPendingCaptures=async()=>{
if(this.pendingCaptureInputs.length===0){
return;
}
const batchToWrite=this.pendingCaptureInputs.slice();
this.pendingCaptureInputs=[];
await this.enqueueSerializedTask(async()=>{
const captureAllowed=await this.isCaptureEnabled();
if(!captureAllowed){
return;
}
const currentEntries=await this.readEntries();
const updatedEntries=mergeClipboardCaptureBatch(currentEntries,batchToWrite);
await this.writeEntries(updatedEntries);
});
};
enqueueCapture=(captureInput)=>{
if(!captureInput.text||!captureInput.text.trim()){
return;
}
this.pendingCaptureInputs.push(captureInput);
if(this.batchFlushTimer!==null){
clearTimeout(this.batchFlushTimer);
}
this.batchFlushTimer=setTimeout(()=>{
this.batchFlushTimer=null;
void this.flushPendingCaptures();
},CLIPBOARD_BATCH_FLUSH_DELAY_MS);
};
removeTabEntries=async(tabId)=>{
if(typeof tabId!=="number"||tabId<=0){
return;
}
await this.enqueueSerializedTask(async()=>{
const currentEntries=await this.readEntries();
const remainingEntries=currentEntries.filter((entry)=>entry.tabId!==tabId);
if(remainingEntries.length!==currentEntries.length){
await this.writeEntries(remainingEntries);
}
});
};
}
