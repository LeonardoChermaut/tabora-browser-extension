import { ChromeStorageDriver } from "./chrome-storage.driver.js";
const isEnvelopeRecord=(candidate)=>typeof candidate==="object"&&
candidate!==null&&
typeof candidate.__version==="number"&&
"payload" in candidate;
export class ChromeStorageService{
static instance=null;
driver=new ChromeStorageDriver();
constructor(){}
static getInstance=()=>{
if(!ChromeStorageService.instance){
ChromeStorageService.instance=new ChromeStorageService();
}
return ChromeStorageService.instance;
};
get=async(storageKey,fallbackPayload,options)=>{
const area=options?.area??"local";
const storedMap=await this.driver.read(area,[storageKey]);
const rawStored=storedMap[storageKey];
if(rawStored===undefined){
return fallbackPayload;
}
if(isEnvelopeRecord(rawStored)){
return rawStored.payload;
}
return rawStored;
};
set=async(storageKey,nextPayload,options)=>{
const area=options?.area??"local";
const wrapped=options?.version!==undefined
?{__version:options.version,payload:nextPayload}
:nextPayload;
return this.driver.write(area,{[storageKey]:wrapped});
};
remove=async(storageKey,options)=>{
const area=options?.area??"local";
await this.driver.remove(area,[storageKey]);
};
flushKey=async()=>{};
subscribe=(storageKeys,onChange,area="local")=>{
const watched=new Set(storageKeys);
return this.driver.subscribe((changedArea,changedKeys)=>{
if(changedArea!==area){
return;
}
const matched=changedKeys.filter((changedKey)=>watched.has(changedKey));
if(matched.length>0){
onChange(matched);
}
});
};
}
