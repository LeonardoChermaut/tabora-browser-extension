import { ChromeStorageDriver } from "./chrome-storage.driver.js";
import { areStorageValuesEqual, unwrapStoredValue, wrapValueForStorage, } from "./storage-envelope.util.js";
import { WebStorageDriver } from "./web-storage.driver.js";
const buildCompoundKey = (area, storageKey) => `${area}:${storageKey}`;
export class StorageService{
static instance=null;
drivers;
listenersByKey=new Map();
cachedSerializedByKey=new Map();
pendingWritesByKey=new Map();
hasRegisteredGlobalListeners=false;
constructor(drivers){
this.drivers=drivers;
}
static getInstance=()=>{
if(!StorageService.instance){
StorageService.instance=new StorageService([
new ChromeStorageDriver(),
new WebStorageDriver(),
]);
}
return StorageService.instance;
};
getActiveDrivers=(area)=>this.drivers.filter((driver)=>driver.isSupported(area));
notifyKeyListeners=(area,storageKey)=>{
const compoundKey=buildCompoundKey(area,storageKey);
const keyListeners=this.listenersByKey.get(compoundKey);
if(!keyListeners){
return;
}
keyListeners.forEach((listener)=>listener());
};
ensureGlobalListeners=()=>{
if(this.hasRegisteredGlobalListeners){
return;
}
this.hasRegisteredGlobalListeners=true;
for(const driver of this.drivers){
driver.subscribe?.((area,changedKeys,rawChanges)=>{
for(const changedKey of changedKeys){
const compoundKey=buildCompoundKey(area,changedKey);
const nextRaw=rawChanges[changedKey];
if(nextRaw===undefined){
this.cachedSerializedByKey.delete(compoundKey);
}
else{
this.cachedSerializedByKey.set(compoundKey,nextRaw);
}
this.notifyKeyListeners(area,changedKey);
}
});
}
if(typeof window!=="undefined"){
window.addEventListener("pagehide",()=>{
void this.flushAllPendingWrites();
});
}
};
persistSerializedNow=async(area,storageKey,serializedPayload)=>{
const compoundKey=buildCompoundKey(area,storageKey);
this.cachedSerializedByKey.set(compoundKey,serializedPayload);
for(const driver of this.getActiveDrivers(area)){
await driver.write(area,{[storageKey]:serializedPayload});
}
this.notifyKeyListeners(area,storageKey);
};
flushAllPendingWrites=async()=>{
const entries=Array.from(this.pendingWritesByKey.values());
this.pendingWritesByKey.clear();
for(const pendingEntry of entries){
clearTimeout(pendingEntry.timerId);
await this.persistSerializedNow(pendingEntry.area,pendingEntry.key,pendingEntry.serializedPayload);
}
};
get=async(storageKey,fallbackPayload,options)=>{
const area=options?.area??"local";
const compoundKey=buildCompoundKey(area,storageKey);
for(const driver of this.getActiveDrivers(area)){
const storedMap=await driver.read(area,[storageKey]);
if(storageKey in storedMap&&storedMap[storageKey]!==undefined){
this.cachedSerializedByKey.set(compoundKey,storedMap[storageKey]);
return unwrapStoredValue(storedMap[storageKey],fallbackPayload,options);
}
}
return fallbackPayload;
};
set=async(storageKey,nextPayload,options)=>{
const area=options?.area??"local";
const compoundKey=buildCompoundKey(area,storageKey);
const wrappedPayload=wrapValueForStorage(nextPayload,options);
if(this.cachedSerializedByKey.has(compoundKey)){
const cachedRaw=this.cachedSerializedByKey.get(compoundKey);
const isSame=options?.equals
?options.equals(unwrapStoredValue(cachedRaw,nextPayload,options),nextPayload)
:areStorageValuesEqual(cachedRaw,wrappedPayload);
if(isSame){
return false;
}
}
const existingPending=this.pendingWritesByKey.get(compoundKey);
if(existingPending){
clearTimeout(existingPending.timerId);
this.pendingWritesByKey.delete(compoundKey);
}
const debounceMs=options?.debounceMs??0;
if(debounceMs>0){
this.cachedSerializedByKey.set(compoundKey,wrappedPayload);
const timerId=setTimeout(()=>{
this.pendingWritesByKey.delete(compoundKey);
void this.persistSerializedNow(area,storageKey,wrappedPayload);
},debounceMs);
this.pendingWritesByKey.set(compoundKey,{
area,
key:storageKey,
serializedPayload:wrappedPayload,
timerId,
});
return true;
}
await this.persistSerializedNow(area,storageKey,wrappedPayload);
return true;
};
remove=async(storageKey,options)=>{
const area=options?.area??"local";
const compoundKey=buildCompoundKey(area,storageKey);
const existingPending=this.pendingWritesByKey.get(compoundKey);
if(existingPending){
clearTimeout(existingPending.timerId);
this.pendingWritesByKey.delete(compoundKey);
}
this.cachedSerializedByKey.delete(compoundKey);
for(const driver of this.getActiveDrivers(area)){
await driver.remove(area,[storageKey]);
}
this.notifyKeyListeners(area,storageKey);
};
flushKey=async(storageKey,area="local")=>{
const compoundKey=buildCompoundKey(area,storageKey);
const pendingEntry=this.pendingWritesByKey.get(compoundKey);
if(!pendingEntry){
return;
}
clearTimeout(pendingEntry.timerId);
this.pendingWritesByKey.delete(compoundKey);
await this.persistSerializedNow(area,storageKey,pendingEntry.serializedPayload);
};
subscribe=(storageKeys,onChange,area="local")=>{
this.ensureGlobalListeners();
const disposers=[];
for(const storageKey of storageKeys){
const compoundKey=buildCompoundKey(area,storageKey);
let listenerSet=this.listenersByKey.get(compoundKey);
if(!listenerSet){
listenerSet=new Set();
this.listenersByKey.set(compoundKey,listenerSet);
}
const handleKeyChange=()=>onChange([storageKey]);
listenerSet.add(handleKeyChange);
disposers.push(()=>{
const currentSet=this.listenersByKey.get(compoundKey);
currentSet?.delete(handleKeyChange);
if(currentSet&&currentSet.size===0){
this.listenersByKey.delete(compoundKey);
}
});
}
return()=>{
disposers.forEach((dispose)=>dispose());
};
};
}
