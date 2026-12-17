const resolveChromeArea=(area)=>{
if(typeof chrome==="undefined"||!chrome.storage){
return null;
}
if(area==="session"){
return chrome.storage.session??null;
}
if(area==="sync"){
return chrome.storage.sync??null;
}
return chrome.storage.local??null;
};
export class ChromeStorageDriver{
driverName="chrome";
isSupported=(area)=>resolveChromeArea(area)!==null;
read=async(area,keys)=>{
const storageArea=resolveChromeArea(area);
if(!storageArea){
return{};
}
try{
const storedMap=await storageArea.get(keys);
return storedMap&&typeof storedMap==="object"?storedMap:{};
}
catch{
return{};
}
};
write=async(area,entries)=>{
const storageArea=resolveChromeArea(area);
if(!storageArea){
return false;
}
try{
await storageArea.set(entries);
return true;
}
catch{
return false;
}
};
remove=async(area,keys)=>{
const storageArea=resolveChromeArea(area);
if(!storageArea?.remove){
return false;
}
try{
await storageArea.remove(keys);
return true;
}
catch{
return false;
}
};
subscribe=(onChange)=>{
if(typeof chrome==="undefined"||!chrome.storage?.onChanged){
return()=>{};
}
const listener=(changes,areaName)=>{
const resolvedArea=areaName==="session"||areaName==="sync"?areaName:"local";
const rawValues={};
for(const changedKey of Object.keys(changes)){
rawValues[changedKey]=changes[changedKey]?.newValue;
}
onChange(resolvedArea,Object.keys(changes),rawValues);
};
chrome.storage.onChanged.addListener(listener);
return()=>{
chrome.storage.onChanged?.removeListener(listener);
};
};
}
