import { TABORA_STORAGE_KEYS } from "../../shared/constants/storage-keys.constant.js";
import { ChromeStorageService } from "../../shared/infrastructure/storage/chrome-storage.service.js";
const MAX_SESSION_NAME_LENGTH=120;
const MAX_SESSION_DESCRIPTION_LENGTH=400;
export const mapSessionRecord=(rawRecord)=>{
const candidate=(rawRecord??{});
return{
id:Number(candidate.id??Date.now()),
name:String(candidate.name??"Sessão"),
tabs:Number(candidate.tabs??0),
windows:Number(candidate.windows??1),
date:String(candidate.date??"Agora"),
description:String(candidate.description??""),
tags:Array.isArray(candidate.tags)
?candidate.tags.filter((tagEntry)=>typeof tagEntry==="string")
:[],
tabUrls:Array.isArray(candidate.tabUrls)
?candidate.tabUrls.filter((urlEntry)=>typeof urlEntry==="string")
:[],
};
};
export class SessionsRepository{
static instance=null;
storage;
constructor(storage){
this.storage=storage;
}
static getInstance=(storage=ChromeStorageService.getInstance())=>{
if(!SessionsRepository.instance){
SessionsRepository.instance=new SessionsRepository(storage);
}
return SessionsRepository.instance;
};
getAll=async()=>{
const storedList=await this.storage.get(TABORA_STORAGE_KEYS.sessions,[]);
if(!Array.isArray(storedList)){
return[];
}
return storedList
.filter((entry)=>Boolean(entry&&typeof entry==="object"))
.map(mapSessionRecord);
};
saveAll=async(sessions)=>{
await this.storage.set(TABORA_STORAGE_KEYS.sessions,sessions);
};
create=async(session)=>{
const sessions=await this.getAll();
const updated=[session,...sessions];
await this.saveAll(updated);
return updated;
};
update=async(sessionId,patch)=>{
const sessions=await this.getAll();
const updated=sessions.map((sessionEntry)=>{
if(sessionEntry.id!==sessionId){
return sessionEntry;
}
return{
...sessionEntry,
name:typeof patch.name==="string"
?patch.name.slice(0,MAX_SESSION_NAME_LENGTH)
:sessionEntry.name,
description:typeof patch.description==="string"
?patch.description.slice(0,MAX_SESSION_DESCRIPTION_LENGTH)
:sessionEntry.description,
};
});
await this.saveAll(updated);
return updated;
};
remove=async(sessionId)=>{
const sessions=await this.getAll();
const updated=sessions.filter((sessionEntry)=>sessionEntry.id!==sessionId);
await this.saveAll(updated);
return updated;
};
}
