const resolveWebStorage=(area)=>{
if(typeof window==="undefined"){
return null;
}
try{
if(area==="session"){
return window.sessionStorage??null;
}
if(area==="sync"){
return null;
}
return window.localStorage??null;
}
catch{
return null;
}
};
export class WebStorageDriver{
driverName="web";
isSupported=(area)=>resolveWebStorage(area)!==null;
read=async(area,keys)=>{
const webStorage=resolveWebStorage(area);
if(!webStorage){
return{};
}
const outputMap={};
for(const storageKey of keys){
try{
const rawJson=webStorage.getItem(storageKey);
if(rawJson!==null){
outputMap[storageKey]=JSON.parse(rawJson);
}
}
catch{
continue;
}
}
return outputMap;
};
write=async(area,entries)=>{
const webStorage=resolveWebStorage(area);
if(!webStorage){
return false;
}
let wroteAny=false;
for(const[storageKey,serializedPayload]of Object.entries(entries)){
try{
webStorage.setItem(storageKey,JSON.stringify(serializedPayload));
wroteAny=true;
}
catch{
continue;
}
}
return wroteAny;
};
remove=async(area,keys)=>{
const webStorage=resolveWebStorage(area);
if(!webStorage){
return false;
}
for(const storageKey of keys){
try{
webStorage.removeItem(storageKey);
}
catch{
continue;
}
}
return true;
};
subscribe=(onChange)=>{
if(typeof window==="undefined"){
return()=>{};
}
const handleStorageEvent=(event)=>{
if(!event.key){
return;
}
let nextValue;
if(event.newValue!==null){
try{
nextValue=JSON.parse(event.newValue);
}
catch{
nextValue=undefined;
}
}
onChange("local",[event.key],{[event.key]:nextValue});
};
window.addEventListener("storage",handleStorageEvent);
return()=>window.removeEventListener("storage",handleStorageEvent);
};
}
