import { EMPTY_CUSTOMIZATION_APPLY } from "../domain/customization-defaults.constant.js";
import { TABORA_STORAGE_KEYS } from "../../../shared/constants/storage-keys.constant.js";
import { ChromeStorageService } from "../../../shared/infrastructure/storage/chrome-storage.service.js";
const DATA_FAVICON_PREFIX="data:image/";
const MAX_ORIGINAL_TITLE_LENGTH=300;
const MAX_ORIGINAL_FAVICON_LENGTH=4096;
export class CustomizationRepository{
static instance=null;
storage;
constructor(storage){
this.storage=storage;
}
static getInstance=(storage=ChromeStorageService.getInstance())=>{
if(!CustomizationRepository.instance){
CustomizationRepository.instance=new CustomizationRepository(storage);
}
return CustomizationRepository.instance;
};
getAll=async()=>{
const storedMap=await this.storage.get(TABORA_STORAGE_KEYS.customizations,{});
return storedMap&&typeof storedMap==="object"?storedMap:{};
};
getByUrl=async(targetUrl)=>{
const customizationsMap=await this.getAll();
return customizationsMap[targetUrl]?.apply??null;
};
save=async(targetUrl,apply)=>{
const record={
url:targetUrl,
apply,
updatedAt:Date.now(),
};
if(!targetUrl){
return record;
}
const customizationsMap=await this.getAll();
customizationsMap[targetUrl]=record;
await this.storage.set(TABORA_STORAGE_KEYS.customizations,customizationsMap);
return record;
};
remove=async(targetUrl)=>{
if(!targetUrl){
return;
}
const customizationsMap=await this.getAll();
delete customizationsMap[targetUrl];
await this.storage.set(TABORA_STORAGE_KEYS.customizations,customizationsMap);
};
reportOriginalMeta=async(targetUrl,patch)=>{
if(!targetUrl){
return;
}
const metaMap=await this.storage.get(TABORA_STORAGE_KEYS.originalMeta,{});
const currentEntry=metaMap[targetUrl]??{};
const nextEntry={...currentEntry,updatedAt:Date.now()};
if(typeof patch.originalTitle==="string"){
nextEntry.originalTitle=patch.originalTitle.slice(0,MAX_ORIGINAL_TITLE_LENGTH);
}
if(typeof patch.originalFaviconUrl==="string"){
nextEntry.originalFaviconUrl=patch.originalFaviconUrl.slice(0,MAX_ORIGINAL_FAVICON_LENGTH);
}
metaMap[targetUrl]=nextEntry;
await this.storage.set(TABORA_STORAGE_KEYS.originalMeta,metaMap);
};
prepareRestore=async(targetUrl)=>{
if(!targetUrl){
return EMPTY_CUSTOMIZATION_APPLY;
}
const existing=await this.getByUrl(targetUrl);
const metaMap=await this.storage.get(TABORA_STORAGE_KEYS.originalMeta,{});
const metaEntry=metaMap?.[targetUrl];
const metaTitle=typeof metaEntry?.originalTitle==="string"&&metaEntry.originalTitle.trim()
?metaEntry.originalTitle
:null;
const metaFaviconUrl=typeof metaEntry?.originalFaviconUrl==="string"&&
metaEntry.originalFaviconUrl.trim()&&
!metaEntry.originalFaviconUrl.startsWith(DATA_FAVICON_PREFIX)
?metaEntry.originalFaviconUrl
:null;
await this.remove(targetUrl);
const safeExistingFavicon=existing?.originalFaviconUrl&&!existing.originalFaviconUrl.startsWith(DATA_FAVICON_PREFIX)
?existing.originalFaviconUrl
:null;
return{
title:null,
faviconDataUri:null,
originalTitle:existing?.originalTitle??metaTitle,
originalFaviconUrl:safeExistingFavicon??metaFaviconUrl,
enforceOnPageChange:true,
};
};
}
