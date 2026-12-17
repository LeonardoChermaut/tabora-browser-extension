import { TABORA_STORAGE_KEYS } from "../../../shared/constants/storage-keys.constant.js";
import { ChromeStorageService } from "../../../shared/infrastructure/storage/chrome-storage.service.js";
export class TabMetadataRepository{
static instance=null;
storage;
constructor(storage){
this.storage=storage;
}
static getInstance=(storage=ChromeStorageService.getInstance())=>{
if(!TabMetadataRepository.instance){
TabMetadataRepository.instance=new TabMetadataRepository(storage);
}
return TabMetadataRepository.instance;
};
getAll=async()=>{
const storedMap=await this.storage.get(TABORA_STORAGE_KEYS.tabMetadata,{});
return storedMap&&typeof storedMap==="object"?storedMap:{};
};
saveForUrl=async(targetUrl,partial)=>{
if(!targetUrl){
return;
}
const metadataMap=await this.getAll();
const existing=metadataMap[targetUrl]??{
tags:[],
note:"",
group:"",
favorite:false,
};
metadataMap[targetUrl]={...existing,...partial};
await this.storage.set(TABORA_STORAGE_KEYS.tabMetadata,metadataMap);
};
}
